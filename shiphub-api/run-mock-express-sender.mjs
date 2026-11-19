import { deliver } from './mock-express-sender.js';

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (1664525 * value + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

let calls = 0;
const result = await deliver(
  'https://mock-express.invalid/webhooks/carrier/mock-express',
  {
    event_id: 'demo-event-1',
    tracking: 'SHP-DEMO-1',
    status: 'COLLECTED',
    occurred_at: '2026-01-01T10:00:00.000Z'
  },
  {
    secret: 'demo-secret',
    timeoutMs: 1000,
    maxAttempts: 3,
    baseDelayMs: 100,
    maxDelayMs: 500,
    random: seededRandom(42),
    sleep: async () => {},
    fetchImpl: async () => ({
      status: ++calls === 1 ? 503 : 200,
      text: async () => calls === 1 ? 'temporary failure' : 'accepted'
    })
  }
);

console.log(`Seeded Mock Express result: ${JSON.stringify(result)}`);
