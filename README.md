# ShipHub – Order Tracking Application

ShipHub is a full-stack order tracking application with an Express.js backend and React frontend. It allows users to view, filter, and manage orders.

# 1. Requirements

- Node.js >= 22
- npm
- Git

# 2. Project Structure

```text
Shiphub-capstone/
├── shiphub-api/       # Express backend
├── shiphub-web/       # React frontend
├── scripts/           # Setup scripts
├── package.json       # Root scripts
├── .gitignore
└── README.md
```

# 3. Installation and Setup

Clone the repository:

```bash
git clone <repository-url>
cd Shiphub-capstone
```

Run the setup command:

```bash
npm run setup
```

This command creates missing `.env` files from `.env.example` files without overwriting existing environment files and installs dependencies.

# 4. Run the Application

Start both frontend and backend:

```bash
npm run dev
```

Build the frontend:

```bash
npm run build
```

Start the backend:

```bash
npm start
```

# 5. Environment Configuration

# Backend – shiphub-api/.env

```env
PORT=3000
LOG_LEVEL=info
```

- PORT: Backend server port.
- LOG_LEVEL: Logging level (`debug`, `info`, `warn`, or `error`).

# Frontend – shiphub-web/.env

```env
API_URL=http://localhost:3000
```

- API_URL: Backend URL used by the Vite development proxy.

If the backend port changes, update API_URL to match it and restart the Vite development server.

# 6. API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | /orders | Get all orders |
| GET | /orders/:id | Get an order by ID |
| POST | /orders | Create an order |
| PATCH | /orders/:id | Update an order |

# 7. Error Handling and Logging

The backend uses centralized error handling with:

- HttpError for application errors.
- notFound middleware for unknown routes.
- errorHandler for consistent error responses.
- A leveled logger supporting debug, info, warn, and error.

Unexpected server errors return a generic response to the client. Detailed error information is logged on the server.

# 8. Troubleshooting

# Backend is not starting

- Check whether the configured PORT is already in use.
- Verify that PORT is a valid number between 1 and 65535.

# Frontend cannot load orders

- Make sure the backend is running.
- Check that API_URL points to the correct backend URL.
- Restart the Vite development server after changing API_URL.

# Missing environment files

Run:

```bash
npm run setup
```

Existing `.env` files will not be overwritten.

# Invalid log level

Use one of:

```text
debug
info
warn
error
```

# 9. Build

Run the following command to verify the frontend build:

```bash
npm run build
```

# 10. Pickup-address database assignment

The normalized PostgreSQL design, rerunnable schema/seed/query script, invalid
insert evidence, and storage decision are available here:

- [`pickups.sql`](<./Day 07/pickups.sql>) — create the schema, seed sample data, and run
  the four assignment queries. Query comments include predicted and verified
  row counts.
- [`pickup-addresses-erd.md`](<./Day 07/pickup-addresses-erd.md>) — flat-table anomalies
  and the normalized ER diagram.
- [`pickup-addresses-errors.md`](<./Day 07/pickup-addresses-errors.md>) — constraint
  errors from the invalid insert tests, including the default-address stretch
  check.
- [`pickup-addresses-decision.md`](<./Day 07/pickup-addresses-decision.md>) — database
  decision record.

Run locally from the project root using a temporary PostgreSQL container. The
existing `compose.yaml` starts MongoDB, not PostgreSQL:

```bash
docker run --name shiphub-pickups-db --rm -d \
  -e POSTGRES_PASSWORD=shiphub-local \
  -e POSTGRES_DB=shiphub \
  -p 127.0.0.1:55432:5432 \
  postgres:16-alpine
```

Wait until PostgreSQL is ready:

```bash
docker exec shiphub-pickups-db pg_isready -U postgres -d shiphub
```

Set the connection string, then run the assignment SQL:

```bash
export DATABASE_URL='postgresql://postgres:shiphub-local@127.0.0.1:55432/shiphub'
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "Day 07/pickups.sql"
```

You should see query result counts of **4, 1, 1, and 4**. When finished, stop
the temporary database:

```bash
docker stop shiphub-pickups-db
```

# 11. Day 08 — Dockerise ShipHub

The Dockerfile, `.dockerignore`, Compose configuration, build/run commands,
connectivity checks, persistence verification, and troubleshooting notes are
in [`Day 08/`](<./Day 08/>). Start with its [assignment README](<./Day 08/README.md>).

# 12. Day 09 — Repair, prove, and document the ShipHub stack

The repaired root Compose stack and setup instructions are documented in
[`Day 09/`](<./Day 09/>), with fault analysis in [`NOTES.md`](./NOTES.md) and
terminal validation in [`Day 09/evidence.md`](<./Day 09/evidence.md>).

# 13. Day 12 — Add the Road Runner carrier

The adapter design, environment settings, mock modes, test command, response
examples, and reflection are documented in [`Day 12/README.md`](<./Day 12/README.md>),
with observed `/rates` outputs in [`Day 12/evidence.md`](<./Day 12/evidence.md>).

# 14. Day 13 — Return to sender

The shipment return state machine, API commands, tests, and design reflection
are documented in [`Day 13/README.md`](<./Day 13/README.md>), with request and
response examples in [`Day 13/evidence.md`](<./Day 13/evidence.md>).

# 15. Day 14 — Mock Express webhooks

The `POST /webhooks/carrier/mock-express` receiver authenticates the
`x-carrier-secret` header, deduplicates events by carrier and event ID, rejects
stale timestamps, and records shipment history and notification handoffs once.
Configure `MOCK_EXPRESS_SECRET` in `shiphub-api/.env`.

Run the complete backend and frontend checks with `npm run check`. The
deterministic sender demo and its retry behavior are available with:

```bash
node shiphub-api/run-mock-express-sender.mjs
```

See [`CONTRACT.md`](./CONTRACT.md) for all response/retry scenarios and the
Day 14 addition to [`NOTES.md`](./NOTES.md) for the removed-guard proof and
reflection.
# pluginhive_training_session
# pluginhive_training_session
