# Day 15 — Seller API security evidence

## Repaired security behavior

- `POST /login` issues a one-hour HS256 JWT for seller, carrier, or admin identities.
- `GET /orders/:id` and `PATCH /orders/:id` require authentication and enforce seller ownership.
- `POST /orders` derives `sellerId` from the authenticated token; caller `sellerId` is ignored.
- `DELETE /orders/:id` requires `admin`; sellers receive `403`.
- Shipment routes require authentication, seller ownership for seller operations, and carrier/admin role for carrier transitions.
- GraphQL requests require authentication and sellers can only query their own directory entry.
- Remote Road Runner URLs must use HTTPS; loopback HTTP is retained for the local mock.

## Automated test results

Command:

```bash
npm --prefix shiphub-api test
```

Actual result: **38 tests passed, 0 failed**. This includes the security tests for missing, expired, cross-seller, owned, forged, and `alg:none` tokens; seller-owned order creation; and role restrictions.

Command:

```bash
npm run check
```

Actual result: API **38/38 passed** and web checks passed with **1 test file and 8 tests**.

Compose validation after populating the ignored `.env` from safe `.env.example` placeholders:

```bash
docker compose config --quiet
```

Actual result: passed with exit code 0.
