import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createMockExpressWebhookRouter } from '../webhooks/mock-express.js';

const SECRET = 'test-secret';
const BASE_EVENT = Object.freeze({
  event_id: 'evt-1',
  tracking: 'SHP-WEBHOOK-1',
  status: 'COLLECTED',
  occurred_at: '2026-01-01T10:00:00.000Z'
});

function createHarness({
  shipmentStatus = 'label_created',
  failShipmentWriteOnce = false,
  holdShipmentRead = false
} = {}) {
  let releaseShipmentRead;
  let signalShipmentRead;
  const shipmentReadStarted = new Promise(resolve => {
    signalShipmentRead = resolve;
  });
  const shipmentReadGate = new Promise(resolve => {
    releaseShipmentRead = resolve;
  });
  const state = {
    shipment: {
      id: BASE_EVENT.tracking,
      orderId: 'ORD-WEBHOOK-1',
      status: shipmentStatus,
      failedDeliveryAttempts: 0,
      lastCarrierEventAt: null,
      lastCarrierEventId: null
    },
    order: { id: 'ORD-WEBHOOK-1', status: 'Processing' },
    claims: new Set(),
    history: [],
    notifications: [],
    failShipmentWriteOnce,
    shipmentReadStarted,
    releaseShipmentRead
  };

  const ClaimModel = {
    async create(document) {
      const key = `${document.carrier}:${document.eventId}`;
      if (state.claims.has(key)) {
        const error = new Error('duplicate key');
        error.code = 11000;
        throw error;
      }
      state.claims.add(key);
      state.claimDocuments ??= new Map();
      state.claimDocuments.set(key, { ...document });
      return document;
    },
    async deleteOne(filter) {
      state.claims.delete(`${filter.carrier}:${filter.eventId}`);
      state.claimDocuments?.delete(`${filter.carrier}:${filter.eventId}`);
    },
    async findOne(filter) {
      return state.claimDocuments?.get(`${filter.carrier}:${filter.eventId}`) ?? null;
    },
    async updateOne(filter, update) {
      if (update.$set.processed) {
        const key = `${filter.carrier}:${filter.eventId}`;
        state.claimDocuments.get(key).processed = true;
      }
    }
  };
  const ShipmentModel = {
    async findOne(filter) {
      signalShipmentRead();
      if (holdShipmentRead) {
        await shipmentReadGate;
      }
      return filter.id === state.shipment.id ? { ...state.shipment } : null;
    },
    async findOneAndUpdate(filter, update) {
      if (state.failShipmentWriteOnce) {
        state.failShipmentWriteOnce = false;
        throw new Error('temporary write failure');
      }
      if (
        filter.id !== state.shipment.id ||
        filter.status !== state.shipment.status ||
        filter.lastCarrierEventAt !== state.shipment.lastCarrierEventAt
      ) {
        return null;
      }
      Object.assign(state.shipment, update.$set);
      return { ...state.shipment };
    }
  };
  const OrderModel = {
    async findOne({ id }) {
      return id === state.order.id ? { ...state.order } : null;
    },
    async findOneAndUpdate(filter, update) {
      if (filter.id !== state.order.id || filter.status !== state.order.status) {
        return null;
      }
      Object.assign(state.order, update.$set);
      return { ...state.order };
    }
  };
  const HistoryModel = {
    async create(document) {
      if (!state.history.some(row => row.eventId === document.eventId)) {
        state.history.push(document);
      }
      return document;
    }
  };
  const NotificationModel = {
    async create(document) {
      if (!state.notifications.some(row => row.eventId === document.eventId)) {
        state.notifications.push(document);
      }
      return document;
    }
  };

  const app = express();
  app.use(express.json());
  app.use('/webhooks/carrier/mock-express', createMockExpressWebhookRouter({
    secret: SECRET,
    ClaimModel,
    ShipmentModel,
    OrderModel,
    HistoryModel,
    NotificationModel
  }));
  app.use((error, _req, res, _next) => {
    res.status(error.statusCode ?? 500).json({
      success: false,
      error: error.statusCode === 503 ? 'Database temporarily unavailable' : error.message
    });
  });

  const server = app.listen(0);
  return new Promise(resolve => {
    server.once('listening', () => resolve({
      state,
      url: `http://127.0.0.1:${server.address().port}/webhooks/carrier/mock-express`,
      close: () => new Promise(done => server.close(done))
    }));
  });
}

async function post(harness, event = BASE_EVENT, secret = SECRET) {
  return fetch(harness.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-carrier-secret': secret
    },
    body: JSON.stringify(event)
  });
}

async function withHarness(options, run) {
  const harness = await createHarness(options);
  try {
    await run(harness);
  } finally {
    await harness.close();
  }
}

test('applies the same event only once', async () => {
  await withHarness({}, async harness => {
    const first = await post(harness);
    const replay = await post(harness);

    assert.equal(first.status, 200);
    assert.equal(replay.status, 200);
    assert.equal(harness.state.shipment.status, 'picked_up');
    assert.equal(harness.state.history.length, 1);
    assert.equal(harness.state.notifications.length, 1);
  });
});

test('replay of an earlier event does not regress shipment or add side effects', async () => {
  await withHarness({}, async harness => {
    await post(harness, BASE_EVENT);
    await post(harness, {
      ...BASE_EVENT,
      event_id: 'evt-at-hub',
      status: 'AT_HUB',
      occurred_at: '2026-01-01T10:01:00.000Z'
    });
    const response = await post(harness, {
      ...BASE_EVENT,
      event_id: 'evt-replay',
      status: 'COLLECTED',
      occurred_at: '2026-01-01T09:00:00.000Z'
    });

    assert.equal(response.status, 200);
    assert.equal(harness.state.shipment.status, 'in_transit');
    assert.equal(harness.state.history.length, 2);
    assert.equal(harness.state.notifications.length, 2);
  });
});

test('a new event ID with an older timestamp is ignored', async () => {
  await withHarness({}, async harness => {
    await post(harness);
    const response = await post(harness, {
      ...BASE_EVENT,
      event_id: 'evt-older',
      status: 'COLLECTED',
      occurred_at: '2026-01-01T09:59:00.000Z'
    });

    assert.equal(response.status, 200);
    assert.equal(harness.state.shipment.status, 'picked_up');
    assert.equal(harness.state.history.length, 1);
    assert.equal(harness.state.notifications.length, 1);
  });
});

test('maps each Mock Express status through the shipment state machine once', async () => {
  await withHarness({}, async harness => {
    const events = [
      ['COLLECTED', 'picked_up'],
      ['AT_HUB', 'in_transit'],
      ['ON_VAN', 'out_for_delivery'],
      ['DROPPED_OFF', 'delivered']
    ];

    for (const [index, [status, expected]] of events.entries()) {
      const response = await post(harness, {
        ...BASE_EVENT,
        event_id: `evt-map-${index}`,
        status,
        occurred_at: `2026-01-01T10:0${index}:00.000Z`
      });
      assert.equal(response.status, 200);
      assert.equal(harness.state.shipment.status, expected);
    }

    assert.equal(harness.state.history.length, 4);
    assert.equal(harness.state.notifications.length, 4);
    assert.equal(harness.state.order.status, 'Delivered');
  });
});

test('simultaneous deliveries of the same event apply one history and notification', async () => {
  await withHarness({ holdShipmentRead: true }, async harness => {
    const firstRequest = post(harness);
    await harness.state.shipmentReadStarted;
    const secondRequest = post(harness);
    const secondResponse = await secondRequest;
    harness.state.releaseShipmentRead();
    const firstResponse = await firstRequest;

    assert.deepEqual([firstResponse.status, secondResponse.status].sort(), [200, 503]);
    assert.equal(harness.state.shipment.status, 'picked_up');
    assert.equal(harness.state.history.length, 1);
    assert.equal(harness.state.notifications.length, 1);
  });
});

test('releases a claim after a failed write so a retry can succeed once', async () => {
  await withHarness({ failShipmentWriteOnce: true }, async harness => {
    const failed = await post(harness);
    assert.equal(failed.status, 500);
    assert.equal(harness.state.history.length, 0);
    assert.equal(harness.state.notifications.length, 0);

    const retried = await post(harness);
    assert.equal(retried.status, 200);
    assert.equal(harness.state.shipment.status, 'picked_up');
    assert.equal(harness.state.history.length, 1);
    assert.equal(harness.state.notifications.length, 1);
  });
});

test('wrong secret returns 401 without changing shipment, history, or notifications', async () => {
  await withHarness({}, async harness => {
    const response = await post(harness, BASE_EVENT, 'wrong-secret');

    assert.equal(response.status, 401);
    assert.equal(harness.state.shipment.status, 'label_created');
    assert.equal(harness.state.history.length, 0);
    assert.equal(harness.state.notifications.length, 0);
  });
});

test('missing event ID returns 400 without changing shipment, history, or notifications', async () => {
  await withHarness({}, async harness => {
    const { event_id: _eventId, ...missingId } = BASE_EVENT;
    const response = await post(harness, missingId);

    assert.equal(response.status, 400);
    assert.equal(harness.state.shipment.status, 'label_created');
    assert.equal(harness.state.history.length, 0);
    assert.equal(harness.state.notifications.length, 0);
  });
});
