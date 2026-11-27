import express from 'express';
import cors from 'cors';
import { getAllOrders, getOrderById, createOrder, updateOrder, listOrders } from './order-store.js';
import {
  PORT,
  ROAD_RUNNER_BASE_URL,
  ROAD_RUNNER_API_KEY,
  MOCK_EXPRESS_SECRET,
  ROAD_RUNNER_TIMEOUT_MS,
  ROAD_RUNNER_MOCK_ENABLED,
  ROAD_RUNNER_MOCK_MODE,
  ROAD_RUNNER_MOCK_DELAY_MS,
  JWT_SECRET,
  SELLER_PASSWORD,
  CARRIER_PASSWORD,
  ADMIN_PASSWORD
} from './config.js';
import { logger } from './logger.js';
import { notFound } from './notFound.js';
import { errorHandler } from './errorHandler.js';
import { HttpError } from './HttpError.js';
import { connectDB } from './db.js';
import Order from './order-model.js';
import { createHandler } from 'graphql-http/lib/use/express';
import { schema } from './resolvers.js';
import { fileURLToPath } from 'node:url';
import { createRatesRouter } from './rates/routes.js';
import { createRoadRunnerMockRouter } from './rates/road-runner-mock.js';
import { createRoadRunnerAdapter } from './rates/road-runner-adapter.js';
import { createFulfilmentRouter } from './fulfilment/routes.js';
import { createMockExpressWebhookRouter } from './webhooks/mock-express.js';
import {
  InvalidTransitionError,
  ORDER_FLOW,
  move
} from './fulfilment/flows.js';
import {
  authenticateJwt,
  ownedOrder,
  requireRole,
  signJwt,
  compareSecret
} from './auth.js';
export const app = express();
const authenticate = authenticateJwt({ secret: JWT_SECRET });
app.use((req, res, next) => {
  const startTime = Date.now();

  logger.debug(`${req.method} ${req.path} - Request received`);

  res.on('finish', () => {
    const duration = Date.now() - startTime;

    const message = `${req.method} ${req.path} - Status: ${res.statusCode} - ${duration}ms`;

    if (res.statusCode >= 500) {
      logger.error(message);
    } else if (res.statusCode >= 400) {
      logger.warn(message);
    } else {
      logger.info(message);
    }
  });
  next();
});
app.use(cors());
app.use(express.json());
app.post(['/login', '/auth/login'], (req, res) => {
  const { sellerId, username, password, role: requestedRole } = req.body ?? {};
  if (typeof password !== 'string' || !password) {
    throw new HttpError(400, 'Password is required');
  }
  if (requestedRole !== undefined && !['seller', 'carrier', 'admin'].includes(requestedRole)) {
    throw new HttpError(400, 'Invalid role');
  }
  if (!JWT_SECRET) {
    throw new HttpError(503, 'Authentication is not configured');
  }

  let role = requestedRole;
  let subject = sellerId ?? username;

  if (role === 'admin' || (!role && compareSecret(password, ADMIN_PASSWORD))) {
    if (!compareSecret(password, ADMIN_PASSWORD)) {
      throw new HttpError(401, 'Invalid credentials');
    }
    role = 'admin';
    subject = subject || 'admin';
  } else if (role === 'carrier' || (!role && compareSecret(password, CARRIER_PASSWORD))) {
    if (!compareSecret(password, CARRIER_PASSWORD)) {
      throw new HttpError(401, 'Invalid credentials');
    }
    role = 'carrier';
    subject = subject || 'carrier';
  } else {
    if (
      !compareSecret(password, SELLER_PASSWORD)
      || typeof subject !== 'string'
      || !subject.trim()
    ) {
      throw new HttpError(401, 'Invalid credentials');
    }
    role = 'seller';
    subject = subject.trim();
  }

  const token = signJwt({
    sub: subject,
    sellerId: subject,
    role
  }, JWT_SECRET);

  return res.json({
    token,
    auth: { sellerId: subject, role }
  });
});
app.use('/rates', createRatesRouter([
  createRoadRunnerAdapter({
    baseUrl: ROAD_RUNNER_BASE_URL,
    token: ROAD_RUNNER_API_KEY,
    timeoutMs: ROAD_RUNNER_TIMEOUT_MS
  })
]));
if (ROAD_RUNNER_MOCK_ENABLED) {
  app.use('/road-runner', createRoadRunnerMockRouter({
    apiKey: ROAD_RUNNER_API_KEY,
    mode: ROAD_RUNNER_MOCK_MODE,
    delayMs: ROAD_RUNNER_MOCK_DELAY_MS
  }));
}
app.use('/shipments', authenticate, createFulfilmentRouter());
app.use('/webhooks/carrier/mock-express', createMockExpressWebhookRouter({
  secret: MOCK_EXPRESS_SECRET
}));
app.get('/orders', authenticate, async (req, res) => {
  const { status, priority } = req.query;

  if (status !== undefined) {
    const allowedStatuses = [
      'Pending',
      'Processing',
      'Shipped',
      'Delivered',
      'Cancelled',
      'Returned'
    ];

    if (!allowedStatuses.includes(status)) {
      throw new HttpError(400, 'Invalid order status');
    }

    const orders = await listOrders({
      status,
      ...(req.auth.role === 'seller' ? { sellerId: req.auth.sellerId } : {})
    });

    return res.json({
      success: true,
      data: orders
    });
  }
  if (priority !== undefined) {
    const allowedPriorities = ['low', 'normal', 'high'];

    if (!allowedPriorities.includes(priority)) {
      throw new HttpError(
        400,
        'Invalid priority. Allowed values are low, normal, high'
      );
    }

    const orders = await Order.find({
      priority,
      ...(req.auth.role === 'seller' ? { sellerId: req.auth.sellerId } : {})
    }).select('-_id');

    return res.json({
      success: true,
      data: orders
    });
  }
  const orders = req.auth.role === 'seller'
    ? await listOrders({ sellerId: req.auth.sellerId })
    : await getAllOrders();

  return res.json({
    success: true,
    data: orders
  });
});

app.get('/orders/:id', authenticate, async (req, res) => {
  const order = await getOrderById(req.params.id);
  return res.json(ownedOrder(order, req.auth));
});

app.post('/orders', authenticate, requireRole('seller', 'admin'), async (req, res) => {
  const { customer, product } = req.body ?? {};
  if (
    typeof customer !== 'string' ||
    !customer.trim() ||
    typeof product !== 'string' ||
    !product.trim()
  ) {
    throw new HttpError(400, 'Customer and product are both required.');
  }
  const rawKey = req.get('Idempotency-Key');
  const idempotencyKey = rawKey?.trim();
  if (
    rawKey !== undefined
    && (
      !idempotencyKey
      || idempotencyKey.length > 128
      || /[\u0000-\u001f\u007f]/.test(idempotencyKey)
    )
  ) {
    throw new HttpError(400, 'Idempotency-Key must be 1-128 printable characters');
  }
  const result = await createOrder(
    customer.trim(),
    product.trim(),
    idempotencyKey,
    req.auth.sellerId
  );
  return res.status(result.replayed ? 200 : 201).json(result.order);
});

app.delete('/orders/:id', authenticate, requireRole('admin'), async (req, res) => {
  const order = await getOrderById(req.params.id);
  if (!order) {
    throw new HttpError(404, 'Order not found');
  }
  await Order.findOneAndDelete({ id: req.params.id });
  return res.json({ success: true, deleted: req.params.id });
});

app.patch('/orders/:id', authenticate, async (req, res) => {
  const { id } = req.params;
  const updates = req.body;

  const existingOrder = await getOrderById(id);
  ownedOrder(existingOrder, req.auth);

  if (
    !updates ||
    typeof updates !== 'object' ||
    Array.isArray(updates) ||
    Object.keys(updates).length === 0
  ) {
    throw new HttpError(400, 'Updated data is required');
  }

  const allowedFields = ['customer', 'product', 'status'];

  if (Object.keys(updates).some(field => !allowedFields.includes(field))) {
    throw new HttpError(400, 'Unknown fields are not allowed');
  }

  for (const field of ['customer', 'product']) {
    if (
      field in updates &&
      (typeof updates[field] !== 'string' || !updates[field].trim())
    ) {
      throw new HttpError(400, `${field} must not be blank`);
    }
  }

  const allowedStatuses = Object.keys(ORDER_FLOW);

  if (
    'status' in updates &&
    !allowedStatuses.includes(updates.status)
  ) {
    throw new HttpError(400, 'Invalid order status');
  }

  const updatedOrder = { ...updates };

  if (updatedOrder.status !== undefined) {
    if (updatedOrder.status === 'Returned') {
      throw new HttpError(409, 'Returned status is managed by shipment transitions');
    }
    try {
      updatedOrder.status = move(existingOrder.status, updatedOrder.status, ORDER_FLOW);
    } catch (error) {
      if (error instanceof InvalidTransitionError) {
        throw new HttpError(409, error.message);
      }
      throw error;
    }
  }

  if (updatedOrder.customer !== undefined) {
    updatedOrder.customer = updatedOrder.customer.trim();
  }

  if (updatedOrder.product !== undefined) {
    updatedOrder.product = updatedOrder.product.trim();
  }

  const result = await updateOrder(id, updatedOrder);

  return res.json({
    success: true,
    data: result
  });
});
app.all('/graphql', authenticate, createHandler({
  schema,
  context(req) {
    return { auth: req.raw.auth };
  }
}));
app.use(notFound);
app.use(errorHandler);
async function startServer() {
  await connectDB();

  const server = app.listen(PORT, () => {
    logger.info(`ShipHub API running at http://localhost:${PORT}`);
  });

  server.on('error', (err) => {
    logger.error(`Server listen error: ${err.message}`);
    process.exit(1);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer();
}