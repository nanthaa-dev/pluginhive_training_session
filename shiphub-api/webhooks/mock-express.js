import { Router } from 'express';
import { HttpError } from '../HttpError.js';
import Order from '../order-model.js';
import Shipment from '../fulfilment/Shipment.js';
import {
  InvalidTransitionError,
  ORDER_FLOW,
  ORDER_STATUS_FOR,
  SHIPMENT_FLOW,
  move
} from '../fulfilment/flows.js';
import MockExpressEvent from './MockExpressEvent.js';
import ShipmentHistory from './ShipmentHistory.js';
import ShipmentNotification from './ShipmentNotification.js';

const CARRIER = 'mock-express';
const STATUS_MAP = Object.freeze({
  COLLECTED: 'picked_up',
  AT_HUB: 'in_transit',
  ON_VAN: 'out_for_delivery',
  DROPPED_OFF: 'delivered'
});

function isDuplicateKey(error) {
  return error?.code === 11000;
}

function nextState(current, target, flow, context) {
  try {
    return move(current, target, flow, context);
  } catch (error) {
    if (error instanceof InvalidTransitionError) {
      throw new HttpError(409, error.message);
    }
    throw error;
  }
}

function validEvent(body) {
  return body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    typeof body.event_id === 'string' &&
    body.event_id.trim().length > 0 &&
    typeof body.tracking === 'string' &&
    body.tracking.trim().length > 0 &&
    typeof body.status === 'string' &&
    Object.hasOwn(STATUS_MAP, body.status) &&
    typeof body.occurred_at === 'string' &&
    Number.isFinite(Date.parse(body.occurred_at));
}

async function createOnce(Model, document) {
  try {
    await Model.create(document);
  } catch (error) {
    if (!isDuplicateKey(error)) {
      throw error;
    }
  }
}

export function createMockExpressWebhookRouter({
  secret = process.env.MOCK_EXPRESS_SECRET ?? '',
  ClaimModel = MockExpressEvent,
  ShipmentModel = Shipment,
  OrderModel = Order,
  HistoryModel = ShipmentHistory,
  NotificationModel = ShipmentNotification
} = {}) {
  const router = Router();

  router.post('/', async (req, res) => {
    if (!secret || req.get('x-carrier-secret') !== secret) {
      throw new HttpError(401, 'Invalid carrier secret');
    }
    if (!validEvent(req.body)) {
      throw new HttpError(400, 'Invalid Mock Express event');
    }

    const event = {
      eventId: req.body.event_id.trim(),
      tracking: req.body.tracking.trim(),
      targetStatus: STATUS_MAP[req.body.status],
      occurredAt: new Date(req.body.occurred_at)
    };

    try {
      await ClaimModel.create({
        carrier: CARRIER,
        eventId: event.eventId,
        tracking: event.tracking,
        carrierStatus: req.body.status,
        occurredAt: event.occurredAt,
        processed: false
      });
    } catch (error) {
      if (!isDuplicateKey(error)) {
        throw error;
      }
      const existing = await ClaimModel.findOne({
        carrier: CARRIER,
        eventId: event.eventId
      });
      if (
        existing &&
        (
          existing.tracking !== event.tracking ||
          existing.carrierStatus !== req.body.status ||
          new Date(existing.occurredAt).getTime() !== event.occurredAt.getTime()
        )
      ) {
        throw new HttpError(409, 'Event ID was already used for a different payload');
      }
      if (existing?.processed) {
        return res.status(200).json({ success: true, duplicate: true });
      }
      throw new HttpError(503, 'Event is currently being processed; retry later');
    }

    try {
      const shipment = await ShipmentModel.findOne({ id: event.tracking });
      if (!shipment) {
        throw new HttpError(404, 'Unknown tracking number');
      }

      const eventTime = event.occurredAt.getTime();
      const previousTime = shipment.lastCarrierEventAt
        ? new Date(shipment.lastCarrierEventAt).getTime()
        : Number.NEGATIVE_INFINITY;

      if (
        Number.isFinite(previousTime) &&
        eventTime <= previousTime &&
        shipment.lastCarrierEventId !== event.eventId
      ) {
        await ClaimModel.updateOne(
          { carrier: CARRIER, eventId: event.eventId },
          { $set: { processed: true } }
        );
        return res.status(200).json({ success: true, ignored: 'stale_event' });
      }

      let fromStatus = shipment.status;
      let targetStatus = event.targetStatus;
      if (shipment.lastCarrierEventId === event.eventId) {
        fromStatus = shipment.lastCarrierEventPreviousStatus ?? shipment.status;
      } else {
        targetStatus = nextState(
          shipment.status,
          event.targetStatus,
          SHIPMENT_FLOW,
          { failedDeliveryAttempts: shipment.failedDeliveryAttempts }
        );
        const updatedShipment = await ShipmentModel.findOneAndUpdate(
          {
            id: shipment.id,
            status: shipment.status,
            lastCarrierEventAt: shipment.lastCarrierEventAt ?? null
          },
          {
            $set: {
              status: targetStatus,
              lastCarrierEventAt: event.occurredAt,
              lastCarrierEventId: event.eventId,
              lastCarrierEventPreviousStatus: shipment.status
            }
          },
          { returnDocument: 'after', runValidators: true }
        );
        if (!updatedShipment) {
          throw new HttpError(503, 'Shipment changed concurrently; retry the event');
        }
      }

      const order = await OrderModel.findOne({ id: shipment.orderId });
      if (!order) {
        throw new HttpError(404, 'Shipment order not found');
      }
      const nextOrderStatus = nextState(
        order.status,
        ORDER_STATUS_FOR[targetStatus],
        ORDER_FLOW
      );
      if (nextOrderStatus !== order.status) {
        const updatedOrder = await OrderModel.findOneAndUpdate(
          { id: order.id, status: order.status },
          { $set: { status: nextOrderStatus } },
          { returnDocument: 'after', runValidators: true }
        );
        if (!updatedOrder) {
          throw new HttpError(503, 'Order changed concurrently; retry the event');
        }
      }

      await createOnce(HistoryModel, {
        carrier: CARRIER,
        eventId: event.eventId,
        tracking: event.tracking,
        fromStatus,
        toStatus: targetStatus,
        occurredAt: event.occurredAt
      });
      await createOnce(NotificationModel, {
        carrier: CARRIER,
        eventId: event.eventId,
        tracking: event.tracking,
        status: targetStatus,
        occurredAt: event.occurredAt
      });
      await ClaimModel.updateOne(
        { carrier: CARRIER, eventId: event.eventId },
        { $set: { processed: true } }
      );

      return res.status(200).json({ success: true, status: targetStatus });
    } catch (error) {
      await ClaimModel.deleteOne({ carrier: CARRIER, eventId: event.eventId });
      throw error;
    }
  });

  return router;
}
