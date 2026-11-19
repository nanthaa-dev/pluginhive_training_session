import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliver } from '../mock-express-sender.js';

const event = {
  event_id: 'evt-sender',
  tracking: 'SHP-SENDER-1',
  status: 'COLLECTED',
  occurred_at: '2026-01-01T10:00:00.000Z'
};

test('retries 5xx and 429 with capped full-jitter delays and logs each attempt', async () => {
  const statuses = [503, 429, 200];
  const delays = [];
  const logs = [];
  let callCount = 0;
  const result = await deliver('http://carrier.test/hook', event, {
    timeoutMs: 100,
    maxAttempts: 4,
    baseDelayMs: 100,
    maxDelayMs: 150,
    random: () => 0.5,
    sleep: async delay => delays.push(delay),
    log: message => logs.push(message),
    fetchImpl: async () => ({
      status: statuses[callCount++],
      text: async () => 'response'
    })
  });

  assert.deepEqual(result, { status: 200, body: 'response', attempts: 3 });
  assert.deepEqual(delays, [50, 75]);
  assert.equal(logs.length, 3);
  assert.deepEqual(logs, [
    'Mock Express deliver attempt 1/4: http_503',
    'Mock Express deliver attempt 2/4: http_429',
    'Mock Express deliver attempt 3/4: http_200'
  ]);
});

test('does not retry a non-retryable 4xx response', async () => {
  let calls = 0;
  const logs = [];
  const result = await deliver('http://carrier.test/hook', event, {
    fetchImpl: async () => {
      calls += 1;
      return { status: 400, text: async () => 'bad request' };
    },
    log: message => logs.push(message)
  });

  assert.deepEqual(result, { status: 400, body: 'bad request', attempts: 1 });
  assert.equal(calls, 1);
  assert.equal(logs.length, 1);
});

test('retries a timed-out request and stops after the configured attempts', async () => {
  let calls = 0;
  const logs = [];
  await assert.rejects(
    deliver('http://carrier.test/hook', event, {
      timeoutMs: 5,
      maxAttempts: 2,
      baseDelayMs: 0,
      maxDelayMs: 0,
      sleep: async () => {},
      log: message => logs.push(message),
      fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
        calls += 1;
        signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        }, { once: true });
      })
    }),
    error => error.attempts === 2
  );
  assert.equal(calls, 2);
  assert.equal(logs.length, 2);
});
