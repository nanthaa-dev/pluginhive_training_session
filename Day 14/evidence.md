# Day 14 validation evidence

Run from the repository root:

```bash
npm run check
```

Final check output summary:

```text
API node:test: 31 tests, 31 pass, 0 fail
Web type check: tsc -b passed
Web Vitest: 1 test file passed, 8 tests passed
```

Run the reproducible seeded sender demonstration:

```bash
node shiphub-api/run-mock-express-sender.mjs
```

Printed output:

```text
Mock Express deliver attempt 1/3: http_503
Mock Express deliver attempt 2/3: http_200
Seeded Mock Express result: {"status":200,"body":"accepted","attempts":2}
```

The sender example uses a deterministic in-process fetch stub (503 followed by
200), so it verifies retry/log output without depending on an external carrier.
