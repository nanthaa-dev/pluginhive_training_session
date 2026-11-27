import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  authenticateJwt,
  ownedOrder,
  signJwt,
  verifyJwt
} from '../auth.js';
import { HttpError } from '../HttpError.js';

const SECRET = 'test-jwt-secret-only';
let server;
let baseUrl;

before(async () => {
  const app = express();
  app.use(express.json());
  const authenticate = authenticateJwt({ secret: SECRET });

  app.get('/orders/:id', authenticate, (req, res) => {
    const order = req.params.id === 'ORD-1'
      ? { id: 'ORD-1', sellerId: '1' }
      : req.params.id === 'ORD-2'
        ? { id: 'ORD-2', sellerId: '2' }
        : null;
    res.json(ownedOrder(order, req.auth));
  });

  app.post('/orders', authenticate, (req, res) => {
    res.status(201).json({
      customer: req.body.customer,
      product: req.body.product,
      sellerId: req.auth.sellerId
    });
  });

  app.use((error, _req, res, _next) => {
    res.status(error instanceof HttpError ? error.statusCode : 500).json({
      success: false,
      error: error.message
    });
  });

  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
});

test('GET /orders/:id rejects requests without a token', async () => {
  const response = await fetch(`${baseUrl}/orders/ORD-1`);
  assert.equal(response.status, 401);
});

test('GET /orders/:id rejects expired tokens', async () => {
  const token = signJwt({ sub: '1', sellerId: '1', role: 'seller' }, SECRET, -1);
  const response = await fetch(`${baseUrl}/orders/ORD-1`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(response.status, 401);
});

test('GET /orders/:id returns 404 for another seller order', async () => {
  const token = signJwt({ sub: '1', sellerId: '1', role: 'seller' }, SECRET);
  const response = await fetch(`${baseUrl}/orders/ORD-2`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(response.status, 404);
});

test('GET /orders/:id returns an owned order', async () => {
  const token = signJwt({ sub: '1', sellerId: '1', role: 'seller' }, SECRET);
  const response = await fetch(`${baseUrl}/orders/ORD-1`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: 'ORD-1', sellerId: '1' });
});

test('POST /orders derives owner from the authenticated token', async () => {
  const token = signJwt({ sub: '2', sellerId: '2', role: 'seller' }, SECRET);
  const response = await fetch(`${baseUrl}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ customer: 'Buyer', product: 'Part', sellerId: 'attacker' })
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).sellerId, '2');
});

test('edited signatures and alg:none tokens are rejected', () => {
  const token = signJwt({ sub: '1', sellerId: '1', role: 'seller' }, SECRET);
  assert.throws(
    () => verifyJwt(`${token.slice(0, -1)}x`, SECRET),
    HttpError
  );

  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: '1',
    sellerId: '1',
    role: 'admin',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600
  })).toString('base64url');
  assert.throws(
    () => verifyJwt(`${header}.${payload}.`, SECRET),
    HttpError
  );
});
