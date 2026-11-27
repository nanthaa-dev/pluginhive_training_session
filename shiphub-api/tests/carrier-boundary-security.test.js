import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { requestCarrierJson } from '../rates/carrier-boundary.js';

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  });
}

test('does not forward the carrier token across an HTTP redirect', async () => {
  let tokenReceived = false;
  const destination = createServer((req, res) => {
    tokenReceived = req.headers['x-token'] !== undefined;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  const origin = createServer((_req, res) => {
    const target = `http://127.0.0.1:${destination.address().port}/capture`;
    res.writeHead(302, { Location: target });
    res.end();
  });

  await listen(destination);
  await listen(origin);
  try {
    let requestError;
    try {
      await requestCarrierJson({
        url: `http://127.0.0.1:${origin.address().port}/estimate`,
        token: 'test-secret-token',
        body: {},
        timeoutMs: 1000
      });
    } catch (error) {
      requestError = error;
    }

    assert.equal(tokenReceived, false);
    assert.equal(requestError?.reason, 'connection');
  } finally {
    await close(origin);
    await close(destination);
  }
});
