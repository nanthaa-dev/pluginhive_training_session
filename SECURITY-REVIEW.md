# ShipHub Security Review — Day 16

Review scope: API routes, authentication, persistence access, environment-file
handling, and the Road Runner outbound HTTP boundary. `.env` files were not
opened. Findings describe the checked-in application and configuration; where
impact depends on deployment policy, that uncertainty is stated.

## Findings

| # | Affected area and evidence | Asset at risk | OWASP category | Status | Severity |
|---|---|---|---|---|---|
| 1 | Login accepts `sellerId`/`username` from the request and signs it as the seller identity: [server.js:68-110](shiphub-api/server.js). | Other sellers' orders and customer data. A person with the shared seller password can request a token for another seller ID. | A01: Broken Access Control | Confirmed; not fixed in this assignment | High |
| 2 | Idempotency replay queries solely by key and returns the found order without checking owner: [order-store.js:11-20](shiphub-api/order-store.js), [order-store.js:35-43](shiphub-api/order-store.js). | Order and customer details if a key is known or reused across sellers. | A01: Broken Access Control | Confirmed; not fixed in this assignment | Medium |
| 3 | Before the fix, `POST /orders` accepted arbitrarily long/control-character idempotency keys: [server.js:208-218](shiphub-api/server.js). A 129-character key produced `201`. | Database/index capacity and request processing resources. | A04: Insecure Design (untrusted input handling) | Confirmed; fixed | Low |
| 4 | Before the fix, outbound fetch followed redirects while attaching `X-Token`: [carrier-boundary.js:20-30](shiphub-api/rates/carrier-boundary.js). A local cross-origin redirect test confirmed the second server received the header. | Road Runner API credential and carrier account. | A02: Cryptographic Failures | Confirmed; fixed | Medium |
| 5 | Before the fix, `.gitignore` ignored only `.env`, not `.env.production` or `.env.local`; the new test reproduced that result. | API keys, passwords, JWT secrets, and database credentials accidentally committed. | A02: Cryptographic Failures | Confirmed; fixed | Medium |
| 6 | Production configuration requires a nonempty `JWT_SECRET` but does not reject the documented placeholder or enforce secret strength: [config.js:49-55](shiphub-api/config.js). `scripts/init-env.mjs` copies example values into local `.env` files. Production deployment exposure is unknown. | Authentication integrity and administrative access if examples are deployed unchanged. | A05: Security Misconfiguration | Suspected; deployment-dependent; not fixed | Medium |
| 7 | Non-seller roles receive unscoped order lists: [server.js:153-185](shiphub-api/server.js). Whether carrier accounts should see all orders is not specified. | Customer and order data if carrier scope is intended to be narrower than admin scope. | A01: Broken Access Control | Suspected; policy-dependent; not fixed | Medium |
| 8 | `/login` has no rate-limit middleware: [server.js:68-115](shiphub-api/server.js). Repeated guesses can be attempted; no production traffic or throttling layer was available to assess. | Seller, carrier, and admin accounts; API availability. | A07: Identification and Authentication Failures | Confirmed; not fixed | Medium |
| 9 | No direct NoSQL operator injection was found in the reviewed order routes: query fields are constructed server-side, status/priority are allowlisted, and updates use a fixed field allowlist ([server.js:136-285](shiphub-api/server.js)). | No direct injection impact identified in these code paths. | A03: Injection | Not present in reviewed paths | Informational |

## Selected fixes and test evidence

Each selected protection was tested before implementation (red), repaired, and
retested (green). Commits are local; no push was performed.

| Finding | Test name | Commit | Red result | Green result |
|---|---|---|---|---|
| #1 Caller-selected seller identity | Not added; deferred pending a seller credential store | — | Not run | Not fixed; confirmed high-severity issue remains. |
| #2 Cross-seller idempotency replay | Not added; deferred from selected fixes | — | Not run | Not fixed; confirmed issue remains. |
| #3 Input validation — reject oversized idempotency keys | `rejects idempotency keys longer than 128 characters` | `47f1d5b669600a06381951a6a143dee94e86a652` | Failed: actual HTTP `201`, expected `400`. | Passed: HTTP `400`; full API suite passed. |
| #5 Secrets/config — ignore env-specific secret files while tracking template | `ignores environment-specific secret files but tracks the example template` | `0ca0b9bf220250ae0d0658d57b2a32060fe0291a` | Failed: `.env.production` was not ignored. | Passed: `.env.production` ignored; `.env.example` remains trackable. |
| #4 Outbound URL — prevent credential forwarding on redirect | `does not forward the carrier token across an HTTP redirect` | `642f05e8b9c0012ca92827c7550f6be477709d5d` | Failed: redirected request completed instead of rejecting. | Passed: request rejects; destination did not receive `X-Token`. |
| #6 Production placeholder credentials | Not added; deployment-dependent finding not selected | — | Not run | Not fixed; suspected issue remains. |
| #7 Carrier order-list scope | Not added; authorization policy needs confirmation | — | Not run | Not fixed; suspected issue remains. |
| #8 Login rate limiting | Not added; broader throttling policy not selected | — | Not run | Not fixed; confirmed issue remains. |
| #9 Direct NoSQL injection in reviewed routes | Existing allowlist/field validation; no injection test added | — | Not applicable | Not present in reviewed paths. |

### Protection-removal checks

| Temporarily removed protection | Test that failed | Observed failure | Restoration |
|---|---|---|---|
| Idempotency-key length/control-character validation | `rejects idempotency keys longer than 128 characters` | HTTP `201` received instead of `400`. | Restored the committed `shiphub-api/server.js` with `git checkout -- shiphub-api/server.js`. |
| `redirect: 'error'` in the carrier boundary | `does not forward the carrier token across an HTTP redirect` | The second origin received `X-Token` (`true`, expected `false`). | Restored the committed `shiphub-api/rates/carrier-boundary.js` with `git checkout -- shiphub-api/rates/carrier-boundary.js`. |

## Verification

`npm run check` passed after each selected fix. Final verification results and
the secret-scanner result are recorded in [Day 16 evidence](Day%2016/evidence.md).

## Reflection (199 words)

I chose not to repair the seller-identity flaw in this assignment. The current login accepts a seller ID from the caller and validates only a shared seller password. A real repair requires an authoritative seller identity source—such as persisted seller accounts with individually verified credentials—not another allowlist or a request-field check that would create a false sense of security. That account store and migration are outside the three selected hardening areas, so I documented the issue as confirmed and high severity rather than pretending it was solved. It should be prioritized before production use.

For input validation, I capped idempotency keys at 128 printable characters. This adds a compatibility limit for callers using unusually long keys, but prevents unbounded values from entering the database's unique index and gives clients a clear `400` response. The limit is intentionally narrow and leaves normal idempotency behavior unchanged. The other changes are similarly focused: ignore environment-specific secret files while keeping examples tracked, and reject carrier redirects rather than attempting to decide which redirect destinations can safely receive credentials. The redirect choice is stricter and may require a configured URL update if the carrier intentionally redirects; fail-closed behavior is safer for an API token.
