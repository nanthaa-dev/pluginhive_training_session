import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { app } from '../server.js';
import Order from '../order-model.js';

let server;
let baseURL;
let sellerToken;

async function login(role, password, sellerId) {
  const response = await fetch(`${baseURL}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, password, sellerId })
  });
  assert.equal(response.status, 200);
  return (await response.json()).token;
}

before(async () => {
  if (!process.env.MONGODB_URI?.includes('/shiphub_test')) {
    throw new Error('Tests must run against shiphub_test');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  assert.equal(mongoose.connection.name, 'shiphub_test');

  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  baseURL = `http://127.0.0.1:${server.address().port}`;
  sellerToken = await login('seller', 'test-seller-password', '1');
});

after(async () => {
  await Order.deleteMany({
    idempotencyKey: { $in: ['automated-test-key', 'k'.repeat(129)] }
  });
  if (server) {
    await new Promise(resolve => server.close(resolve));
  }
  await mongoose.disconnect();
});

test('rejects an invalid priority', async () => {
  const response = await fetch(`${baseURL}/orders?priority=urgent`, {
    headers: { Authorization: `Bearer ${sellerToken}` }
  });
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.match(body.error, /Invalid priority/);
});

test('creates an order owned by the authenticated seller', async () => {
  const response = await fetch(`${baseURL}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': 'automated-test-key',
      Authorization: `Bearer ${sellerToken}`
    },
    body: JSON.stringify({
      customer: 'Test Customer',
      product: 'Test Product'
    })
  });

  assert.equal(response.status, 201);
  const createdOrder = await response.json();
  const savedOrder = await Order.collection.findOne({
    id: createdOrder.id
  });

  assert.ok(savedOrder);
  assert.equal(savedOrder.customer, 'Test Customer');
  assert.equal(savedOrder.product, 'Test Product');
  assert.equal(savedOrder.sellerId, '1');
});

test('seller cannot delete an order', async () => {
  const response = await fetch(`${baseURL}/orders/ORD-DOES-NOT-MATTER`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${sellerToken}` }
  });
  assert.equal(response.status, 403);
});

test('rejects idempotency keys longer than 128 characters', async () => {
  const response = await fetch(`${baseURL}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': 'k'.repeat(129),
      Authorization: `Bearer ${sellerToken}`
    },
    body: JSON.stringify({
      customer: 'Test Customer',
      product: 'Test Product'
    })
  });
  assert.equal(response.status, 400);
});
