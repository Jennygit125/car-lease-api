# Car Lease API

A TypeScript and Express backend for a vehicle-leasing service. It currently contains user authentication, vehicle listings, bookings, wallet and transaction endpoints, reviews, image uploads, and administrative reporting.

> **Project status:** This repository is a development-stage API, not a production-ready payments or vehicle marketplace. Several endpoint behaviors and deployment settings need work before handling real users or money. Read [`fix.md`](fix.md) for the security and code-review findings, and [`frontend-proposal.md`](frontend-proposal.md) for a proposed customer-facing application and future vehicle-sales direction.

## Contents

- [Capabilities](#capabilities)
- [Technology](#technology)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Running locally](#running-locally)
- [Running with Docker Compose](#running-with-docker-compose)
- [API reference](#api-reference)
- [Authentication and roles](#authentication-and-roles)
- [Data model](#data-model)
- [Integrations](#integrations)
- [Migrations and database](#migrations-and-database)
- [Testing and quality checks](#testing-and-quality-checks)
- [Deployment notes](#deployment-notes)
- [Security and known limitations](#security-and-known-limitations)
- [Roadmap](#roadmap)

## Capabilities

- Account registration, login, profile editing, and account deactivation.
- Public vehicle browsing and authenticated vehicle create/update/delete endpoints.
- Date-based bookings, cancellation, and booking extension endpoints.
- Wallet, bank-linking, deposit, withdrawal, and transaction-history endpoints.
- Vehicle reviews.
- Profile and vehicle image-upload endpoints using Cloudinary.
- Administrative user, audit-log, metrics, and revenue-report endpoints.
- Booking status scheduler that periodically changes paid bookings to active or completed.
- Optional Swagger UI at `/api-docs` when `swagger.json` is available.
- A runtime endpoint directory at `/routes`.

The presence of an endpoint does not imply that its associated financial or business workflow is fully integrated. In particular, payment-provider callbacks and transaction reconciliation need implementation before deposits or withdrawals can be treated as reliable.

## Technology

- Node.js and TypeScript
- Express 5
- PostgreSQL
- TypeORM
- JWT authentication and bcrypt password hashing
- Multer memory uploads and Cloudinary
- Axios for payment-provider HTTP requests
- Docker Compose for local container orchestration

## Repository layout

```text
.
├── src/
│   ├── controllers/
│   │   ├── src-control/       # Request handlers and business logic
│   │   └── src-entity/        # TypeORM entities
│   ├── db/                    # TypeORM data source and migrations
│   ├── jobs/                  # Background booking-status scheduler
│   ├── routes/                # Express route registration
│   ├── services/              # External services, including image uploads
│   ├── validators/            # Authentication and wallet middleware
│   └── server.ts              # Express application and startup
├── .github/workflows/         # Docker build/deployment workflow
├── docker-compose.yml
├── Dockerfile
├── frontend-proposal.md       # Proposed frontend and future sales integration
├── fix.md                     # Detailed security and code-review findings
├── package.json
└── swagger.json
```

## Getting started

### Prerequisites

- Node.js 22 (the Docker image uses Node 22)
- npm, or pnpm if following the current Dockerfile
- PostgreSQL 16, locally or through Docker Compose
- Cloudinary account credentials for image upload functionality
- Paystack credentials only if exercising payment-related routes

### Install dependencies

```bash
npm install
```

The Dockerfile uses pnpm, but the repository currently does not track a pnpm lockfile. For reproducible deployments, choose one package manager and commit its lockfile.

### Configure the environment

Create a local `.env` file and fill in the values described in [Configuration](#configuration). Do not commit `.env` or use development credentials in a deployed environment.

### Start PostgreSQL

You can use a local PostgreSQL instance or Docker Compose. Compose currently publishes PostgreSQL on host port `5432` and uses a hard-coded development password; do not expose this configuration to a network or use it for production.

### Start the API

```bash
npm run dev
```

The development script starts the TypeScript server with `tsx watch`. The current `build` script also starts the application rather than compiling it, while `start` expects compiled output in `dist`. Treat the existing production build/start path as incomplete until those scripts are corrected.

The server currently listens on port `3000` even though it reads a `PORT` environment variable. The database must be reachable and the schema must already exist before API operations can work.

## Configuration

The application reads a PostgreSQL connection URL from `DATABASE_URL`. The provided `.env.example` currently documents separate `DB_*` fields instead, so it must be updated to match the actual runtime configuration.

| Variable | Required | Purpose |
|---|---:|---|
| `PORT` | No | Intended HTTP listening port; runtime currently hard-codes `3000`. |
| `DATABASE_URL` | Yes | PostgreSQL connection string, for example `postgres://user:password@localhost:5432/car_lease_db`. |
| `JWT_SECRET` | Yes | Secret used to sign and verify access tokens. Use a long, unique random value. |
| `JWT_EXPIRES_IN` | No | JWT lifetime; the current code defaults to `1d`. |
| `CLOUDINARY_CLOUD_NAME` | For uploads | Cloudinary cloud name. |
| `CLOUDINARY_API_KEY` | For uploads | Cloudinary API key. |
| `CLOUDINARY_API_SECRET` | For uploads | Cloudinary API secret. |
| `PAYSTACK_SECRET_KEY` | For payment routes | Paystack secret key. Keep it server-side and out of logs. |
| `NODE_ENV` | No | Controls environment-specific logging behavior. |

Example shape (replace every placeholder locally):

```dotenv
PORT=3000
NODE_ENV=development
DATABASE_URL=postgres://postgres:replace-me@localhost:5432/car_lease_db
JWT_SECRET=replace-with-a-long-random-secret
JWT_EXPIRES_IN=1d
CLOUDINARY_CLOUD_NAME=replace-me
CLOUDINARY_API_KEY=replace-me
CLOUDINARY_API_SECRET=replace-me
PAYSTACK_SECRET_KEY=replace-me
```

Generate a local secret with a password manager or a cryptographically secure generator, for example:

```bash
openssl rand -base64 48
```

Never paste real credentials into source files, issue reports, sample requests, or logs. Configure production credentials using the deployment platform's secret manager.

## Running locally

1. Install Node.js 22 and PostgreSQL.
2. Create the database and set `DATABASE_URL` in `.env`.
3. Configure `JWT_SECRET`; add Cloudinary and Paystack settings only if those integrations are used.
4. Ensure the database schema has been applied. **The current data source has `migrations: []`, and the repository does not yet include a complete initial schema migration.** Do not assume a fresh database is initialized automatically.
5. Install dependencies with `npm install`.
6. Run `npm run dev`.
7. Check `GET http://localhost:3000/health`.
8. Use `GET http://localhost:3000/routes` to inspect registered routes, or `/api-docs` if the Swagger document is present.

## Running with Docker Compose

```bash
docker compose up --build
```

The Compose file starts the API and PostgreSQL. At present it:

- Exposes the database on all host interfaces at `5432`.
- Uses the known development credentials `postgres/postgres`.
- Mounts `./src` into the app container.
- Does not run database migrations.
- Depends on `.env`, but does not construct `DATABASE_URL` from the Compose database service.

These are development-only defaults. Before using Compose on a shared or public host, remove the database port mapping or bind it to loopback, use strong secrets, configure the app's database URL to reach the `db` service, and arrange a migration step.

## API reference

All paths below are registered at the root of the server; there is no `/api` prefix in the current router.

### Health and discovery

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/health` | Public | Basic liveness response. It does not currently verify database readiness. |
| `GET` | `/routes` | Public | HTML directory of registered endpoints. |
| `GET` | `/api-docs` | Public, when Swagger file is present | Swagger UI. |

### Authentication and account

| Method | Path | Access | Purpose |
|---|---|---|---|
| `POST` | `/auth/register` | Public | Register an account. |
| `POST` | `/auth/login` | Public | Authenticate and receive a JWT. |
| `POST` | `/auth/forgot-password/get-question` | Public | Retrieve an account recovery question. |
| `POST` | `/auth/forgot-password/verify` | Public | Verify a security answer. |
| `POST` | `/auth/reset-password` | Public | Reset a password using recovery details. |
| `PUT` | `/auth/profile` | Bearer token | Update the current user's profile. |
| `PUT` | `/auth/profile/picture` | Bearer token, multipart | Upload a profile image (`profileImage`). |
| `DELETE` | `/auth/profile` | Bearer token | Deactivate the current account. |

### Vehicles

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/vehicles` | Public | List vehicles; supports `brand` and `availableOnly=true` query parameters. |
| `GET` | `/vehicles/:id` | Public | Retrieve a vehicle by ID. |
| `POST` | `/vehicles` | Bearer token, multipart | Create a vehicle; optional `images` files. |
| `PUT` | `/vehicles/:id` | Bearer token, multipart | Update an owned vehicle; optional `images` files. |
| `DELETE` | `/vehicles/:id` | Bearer token | Soft-delete an owned vehicle. |

### Reviews

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/reviews/vehicle/:vehicleId` | Public | List reviews for a vehicle. |
| `POST` | `/reviews` | Bearer token | Add a review. |
| `DELETE` | `/reviews/:id` | Bearer token | Delete an authored review or a review with an authorized admin role. |

### Wallet and transactions

| Method | Path | Access | Purpose |
|---|---|---|---|
| `GET` | `/wallet` | Bearer token | Retrieve the current user's wallet. |
| `POST` | `/wallet/deposit` | Bearer token | Initiate a payment-provider deposit request. |
| `POST` | `/wallet/link-bank` | Bearer token | Link bank details and initiate simulated verification. |
| `POST` | `/wallet/verify-bank` | Bearer token | Verify the simulated micro-deposit amounts. |
| `POST` | `/wallet/withdraw` | Bearer token | Request a withdrawal. |
| `GET` | `/wallet/transactions` | Bearer token | List wallet transaction history. |
| `GET` | `/transactions` | Bearer token | List the current user's transactions. |
| `GET` | `/transactions/:identifier` | Bearer token | Retrieve an owned transaction by ID or reference. |

### Bookings

| Method | Path | Access | Purpose |
|---|---|---|---|
| `POST` | `/bookings` | Bearer token | Create and pay for a booking from the wallet. |
| `GET` | `/bookings/my-bookings` | Bearer token | List the current user's bookings. |
| `PUT` | `/bookings/:id` | Bearer token | Extend a booking. |
| `POST` | `/bookings/:id/cancel` | Bearer token | Cancel a booking and request a refund. |

### Administration

All paths are under `/admin`. The router applies authentication and role middleware to the entire group.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/admin/metrics` | System and financial metrics. |
| `GET` | `/admin/users` | Paginated user report. |
| `POST` | `/admin/users/:id/suspend` | Suspend a user. |
| `POST` | `/admin/users/:id/activate` | Activate a user. |
| `DELETE` | `/admin/users/:id` | Permanently delete a user. |
| `GET` | `/admin/audit-logs` | Paginated audit logs. |
| `GET` | `/admin/revenue-report` | Revenue grouped by month; intended for CEO access. |

### Request conventions

- Send JSON requests with `Content-Type: application/json`.
- Send protected requests with `Authorization: Bearer <token>`.
- Image endpoints use multipart form data. Vehicle uploads use the `images` field; profile image upload uses `profileImage`.
- Pagination endpoints may accept `page` and `limit`; validation and default behavior currently vary by handler.
- Error response shapes are not yet standardized across routes.

The endpoint list is descriptive, not a substitute for validating request schemas, authorization, status transitions, or payment behavior. Confirm each operation's current implementation before building a client around assumptions.

## Authentication and roles

Successful registration and login return a JWT. Pass it as a bearer token on protected routes. The authentication middleware reloads the user record for each request and attaches the database user's ID, email, and role to the request.

Defined roles are:

- `CUSTOMER`
- `CAR_OWNER`
- `ADMIN`
- `CEO`

Role checks are case-sensitive. The admin router currently asks for lowercase `admin`/`ceo` roles while the entity enum stores uppercase values, so administrative access needs verification and correction before use.

Account suspension and deactivation are intended to block access, but the current authentication middleware does not enforce `isActive`. See [`fix.md`](fix.md) for this and other access-control issues.

## Data model

| Entity | Purpose | Important relationships |
|---|---|---|
| `User` | Identity, authentication, role, activation status, recovery information, and profile image. | Has one wallet; may own vehicles. |
| `Vehicle` | Vehicle catalog data, owner, rental price, images, availability, and rental limits. | Belongs to a user; referenced by bookings and reviews. |
| `Booking` | Customer's vehicle lease period, total price, and lifecycle status. | Belongs to a customer and vehicle. |
| `Wallet` | User balance, linked-bank fields, and verification state. | One-to-one with user; has transactions. |
| `Transaction` | Wallet ledger entry, amount, type, status, and provider/reference identifier. | Belongs to a wallet. |
| `Review` | Rating and comment for a vehicle. | Belongs to a user and vehicle. |
| `AuditLog` | Administrative action, actor, target, metadata, and timestamp. | References the admin user. |
| `LogActivity` | Authorization/activity logging. | Used by role-authorization middleware. |

Booking statuses include `PENDING`, `AWAITING_PAYMENT`, `PAID`, `ACTIVE`, `COMPLETED`, and `CANCELLED`. Transaction statuses include `PENDING`, `SUCCESS`, and `FAILED`.

The model is rental-oriented. Future vehicle sales should use separate sale listing, order, and payment entities rather than interpreting `dailyPrice` or a booking as a sale price or purchase.

## Integrations

### Cloudinary

Image uploads use in-memory Multer buffers and Cloudinary's image uploader. The current middleware accepts `image/jpeg`, `image/png`, `image/gif`, `image/webp`, and `application/octet-stream`, and limits each file to 5 MB. Do not rely solely on the client-supplied MIME type for file validation. Cloudinary credentials are read from environment variables.

### Paystack

Wallet handlers make server-side requests to Paystack and expect `PAYSTACK_SECRET_KEY`. The repository includes signature-verification middleware, but it is not currently mounted on a webhook route. Deposits, transfers, and wallet reconciliation are therefore incomplete; do not treat a client response or pending transaction as proof of payment.

## Migrations and database

TypeORM is configured with `synchronize: false`, which is appropriate for managed schemas, but the data source currently supplies an empty migrations list. The checked-in migration is not a complete initial schema migration. Consequently:

- A new database is not initialized by starting the app or running Compose.
- Existing entity changes are not automatically reflected in a deployed database.
- Migration commands should not be assumed to work until migration discovery and full schema creation are configured.

Before deploying, add and verify an initial migration, register migrations in the data source, and run migrations as a controlled deployment step. Do not enable TypeORM `synchronize` in production as a shortcut.

## Testing and quality checks

The repository does not currently define a test script or include a focused automated test suite. A local TypeScript check can be run after dependencies are installed:

```bash
npx tsc --noEmit
```

This checks types; it does not validate database migrations, API behavior, access control, financial invariants, or integration callbacks. Those require unit and integration tests. At minimum, add tests for authentication and authorization, overlap and concurrent booking behavior, wallet atomicity, webhook replay, account suspension, and uploaded-file validation.

## Deployment notes

The repository includes a Docker image workflow triggered by pushes to `main`. Before relying on it:

- Correct the build script and produce the `dist` artifact expected by `start`.
- Make Docker image builds deterministic with a committed lockfile.
- Do not suppress dependency-install errors in the Dockerfile.
- Configure and validate runtime secrets.
- Run complete database migrations before serving traffic.
- Fix the deployment port mapping: the app listens on `3000`, while the workflow currently maps host `80` to container `80`.
- Add HTTPS termination, health/readiness checks, graceful shutdown, and secret/log redaction.
- Restrict database exposure and use non-default credentials.

## Security and known limitations

The application has security and correctness issues that must be resolved before production use. High-priority examples include:

- Booking and extension inputs can produce invalid or negative totals.
- Booking-overlap detection misses intervals that contain an existing booking.
- Concurrent cancellation can create duplicate refunds.
- Wallet deposit/withdrawal handling lacks a complete verified and idempotent provider lifecycle.
- Suspended users can continue to authenticate.
- Admin audit-log responses may include sensitive user fields.
- Password recovery is vulnerable to enumeration and brute-force attempts.
- The database is published on all interfaces with default credentials in Compose.
- The dependency audit reported vulnerable packages in the current dependency tree.

See [`fix.md`](fix.md) for detailed evidence, impact, and remediation recommendations. Treat all wallet and payment functionality as a prototype until the financial workflow is reworked and independently tested.

## Roadmap

1. Address the critical booking and money-handling findings.
2. Fix account activation checks, sensitive data projections, and password recovery.
3. Complete schema migrations, runtime configuration, and deployment wiring.
4. Add API validation, integration tests, CI security checks, and operational readiness.
5. Build the customer and owner frontend described in [`frontend-proposal.md`](frontend-proposal.md).
6. Add vehicle sales as a separate marketplace domain after rental flows and payment accounting are reliable.
