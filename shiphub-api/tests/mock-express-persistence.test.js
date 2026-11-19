import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import Order from '../order-model.js';
import Shipment from '../fulfilment/Shipment.js';
import MockExpressEvent from '../webhooks/MockExpressEvent.js';
import ShipmentHistory from '../webhooks/ShipmentHistory.js';
import ShipmentNotification from '../webhooks/ShipmentNotification.js';
import { createMockExpressWebhookRouter } from '../webhooks/mock-express.js';
import { errorHandler } from '../errorHandler.js';

const secret = 'integration-secret';
const suffix = randomUUID();
const orderId = `ORD-MOCK-${suffix}`;
const tracking = `SHP-MOCK-${suffix}`;
const eventId = `evt-mock-${suffix}`;
let server;
let baseUrl;

before(async () => {
  if (!process.env.MONGODB_URI?.includes('/shiphub_test')) {
    throw new Error('Tests must run against shiphub_test');
  }
  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([
    Order.init(),
    Shipment.init(),
    MockExpressEvent.init(),
    ShipmentHistory.init(),
    ShipmentNotification.init()
  ]);
  await Order.create({
    id: orderId,
    customer: 'Webhook Test',
    product: 'Test Package',
    status: 'Processing'
  });
  await Shipment.create({
    id: tracking,
    orderId,
    status: 'label_created',
    failedDeliveryAttempts: 0
  });

  const app = express();
  app.use(express.json());
  app.use('/webhooks/carrier/mock-express', createMockExpressWebhookRouter({ secret }));
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/webhooks/carrier/mock-express`;
});

after(async () => {
  await Promise.all([
    Order.deleteMany({ id: orderId }),
    Shipment.deleteMany({ id: tracking }),
    MockExpressEvent.deleteMany({ eventId }),
    ShipmentHistory.deleteMany({ eventId }),
    ShipmentNotification.deleteMany({ eventId })
  ]);
  if (server) {
    await new Promise(resolve => server.close(resolve));
  }
  await mongoose.disconnect();
});

test('persists the shipment transition, history, notification, and event claim once', async () => {
  const event = {
    event_id: eventId,
    tracking,
    status: 'COLLECTED',
    occurred_at: '2026-01-01T10:00:00.000Z'
  };
  const send = () => fetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-carrier-secret': secret
    },
    body: JSON.stringify(event)
  });

  const first = await send();
  const duplicate = await send();
  assert.equal(first.status, 200);
  assert.equal(duplicate.status, 200);

  const [shipment, order, claim, historyCount, notificationCount] = await Promise.all([
    Shipment.findOne({ id: tracking }).lean(),
    Order.findOne({ id: orderId }).lean(),
    MockExpressEvent.findOne({ carrier: 'mock-express', eventId }).lean(),
    ShipmentHistory.countDocuments({ carrier: 'mock-express', eventId }),
    ShipmentNotification.countDocuments({ carrier: 'mock-express', eventId })
  ]);
  assert.equal(shipment.status, 'picked_up');
  assert.equal(order.status, 'Shipped');
  assert.equal(claim.processed, true);
  assert.equal(historyCount, 1);
  assert.equal(notificationCount, 1);
});
