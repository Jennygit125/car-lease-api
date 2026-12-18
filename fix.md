# Code Review and Security Findings

**Repository:** `Jennygit125/car-lease-api`
**Review scope:** Application source, entities, migrations, Docker configuration, deployment workflow, environment template, and installed dependency graph
**TypeScript check:** Passed (`npx tsc --noEmit`)
**Dependency audit:** 5 findings (1 high, 4 moderate) via `npm audit`

## Executive Summary

The repository has useful domain structure, but it is not production-safe in its present state. The most severe problems are in financial transactions and booking enforcement: user-controlled dates and prices can generate invalid or negative totals, booking extensions can credit money back without a charge, overlapping availability is checked incorrectly, and cancellation can be raced to issue duplicate refunds. Wallet deposits and withdrawals are not connected to a verified, idempotent payment lifecycle. Authentication also does not enforce account activation, and an authenticated admin response leaks password and recovery-answer hashes.

The deployment path is incomplete as well: database migrations are not registered or provisioned for a fresh environment, the application is initialized twice, the deployment workflow publishes the wrong container port, and the Compose database is exposed to every network interface with a published default password.

## Findings

### CRIT-1 — Booking and extension arithmetic can create negative balances and negative charges

**Severity:** 🔴 CRITICAL
**Affected files:**

- `src/controllers/src-control/vehicleControl.ts:21-46`
- `src/controllers/src-control/bookingControl.ts:13-51`
- `src/controllers/src-control/bookingControl.ts:127-146`
- `src/controllers/src-entity/vehicleEntity.ts:62`
- `src/controllers/src-entity/bookingEntity.ts:58`

**Problem**

Vehicle creation accepts every truthy `dailyPrice` and immediately converts it with `Number()`. It does not reject `NaN`, zero, negative prices, strings with trailing garbage, or values outside the database precision. Booking creation independently parses user dates and calculates:

```ts
const totalDays = Math.ceil((end - start) / 86400000);
const totalPrice = Number(vehicle.dailyPrice) * totalDays;
```

No check establishes that both dates are valid, `end > start`, `totalDays >= 1`, or `totalPrice > 0`. The same missing validation occurs for booking extensions. An extension with an earlier `newEndDate` creates a negative `extraDays`, negative `cost`, and then:

```ts
wallet.balance = Number(wallet.balance) - cost;
b.totalPrice = Number(b.totalPrice) + cost;
```

If `cost` is negative, this increases the wallet balance and decreases the booking total. An owner can also seed a negative vehicle price, so normal booking days may reverse the debit and credit the customer's wallet. Database numeric validation is not a substitute for application validation because PostgreSQL accepts finite negative numbers.

**Impact**

Unauthorized wallet credit, altered booking totals, accounting corruption, and potentially unlimited self-generated credit when combined with repeated extension or cancellation requests.

**Required fix**

1. Use a strict monetary parser for decimal input and reject booleans, objects, empty strings, `Infinity`, `NaN`, non-finite values, and zero/negative amounts.
2. Validate vehicle year, VIN, price, minimum/maximum rent days, and any allowed decimal precision.
3. Parse dates as ISO timestamps and reject invalid dates. Require `start >= now` for new bookings, `end > start`, and lease duration within the vehicle's `minRentDays` and `maxRentDays`.
4. Calculate durations consistently and reject `totalDays <= 0` or `totalPrice <= 0`.
5. Recalculate extension rates from the vehicle entity rather than deriving them from an existing stored total, and require `newEnd > b.endDate`.
6. Protect state transitions and availability checks in a database transaction with row locks.
7. Add database `CHECK` constraints for `dailyPrice > 0`, `booking.totalPrice > 0`, `wallet.balance >= 0`, and `endDate > startDate`.

**Regression tests**

- Negative, zero, `NaN`, and `Infinity` daily prices are all rejected.
- End date equal to or earlier than start date is rejected.
- Past start dates are rejected.
- Negative or shortening extensions are rejected.
- Lease durations below minimum or above maximum are rejected.
- A failed booking leaves wallet and transaction tables unchanged.
- Database constraints block direct or bypassed writes.

### CRIT-2 — Booking overlap detection misses valid intervals

**Severity:** 🔴 CRITICAL
**Affected file:** `src/controllers/src-control/bookingControl.ts:19-36`

**Problem**

The overlap predicate is two endpoint checks rather than the standard interval-overlap predicate:

```sql
(b.startDate <= newStart AND b.endDate >= newStart)
OR (b.startDate <= newEnd AND b.endDate >= newEnd)
```

This misses an existing booking that is completely contained inside the requested interval. It also misses some requests that end inside an existing interval under the same logic. For example, existing `[Jan 12, Jan 13]` and requested `[Jan 10, Jan 20]` match neither branch.

**Impact**

The same vehicle can be booked and charged twice for overlapping periods.

**Required fix**

Use `existing.startDate <= :end AND existing.endDate >= :start` and lock the vehicle or a per-vehicle availability row before creating the overlap check and booking. Include transaction isolation or a serializable strategy sufficient to prevent concurrent transactions from both seeing no overlap.

**Regression tests**

- New interval contains an existing interval.
- Existing interval contains the new interval.
- Partial overlap at both ends.
- Adjacent intervals are allowed only if the domain explicitly permits same-day handoff.
- Concurrent identical bookings allow exactly one success.

### CRIT-3 — Concurrent cancellation can refund the same booking twice

**Severity:** 🔴 CRITICAL
**Affected files:** `src/controllers/src-control/bookingControl.ts:88-110`

**Problem**

`cancelBooking` loads the booking without a pessimistic lock, then uses only `b.status !== PAID` as an in-memory guard. Two concurrent requests can both load `PAID`, each lock and update the wallet, and each add the 90% refund plus a successful credit transaction.

**Impact**

Duplicate refunds and wallet balance inflation.

**Required fix**

In the transaction, lock the booking row with `pessimistic_write` and recheck status after the lock. Make refund transactions idempotent using a unique, deterministic reference derived from the booking ID, or add a one-time booking refund constraint. Restore or re-evaluate vehicle availability and prevent cancellation of any status that is not cancellable.

**Regression tests**

- Two simultaneous cancellation requests produce one refund.
- Cancellation after completion or activation is rejected if not permitted.
- Retried refund requests are idempotent.

### CRIT-4 — Wallet deposit and payout flows are not implemented safely

**Severity:** 🔴 CRITICAL
**Affected files:**

- `src/controllers/src-control/walletControl.ts:174-267`
- `src/controllers/src-control/walletControl.ts:316-338`
- `src/validators/wallet.ts:25-43`
- `src/routes/routes.ts:50-58`

**Problem**

Deposits call Paystack initialization but never credit a wallet in any webhook handler and do not validate positive finite values. The corresponding pending transaction is created locally, but no route is wired to `verifyPaystackSignature`, and no reconciliation code updates a pending deposit to success or credits the wallet.

Withdrawals debit the wallet before the network call, treat gateway success ambiguously, use `https://paystack.co` rather than the transfer API, and leave the transaction `PENDING` rather than updating it on confirmation. The response to a gateway timeout or connection failure may refund a balance while an eventual transfer was accepted, or leave a transfer accepted while the balance remains debited. The `gatewayBankToken` is a locally fabricated value rather than a real Paystack recipient token.

**Impact**

Lost funds, duplicate payouts, fake deposits, permanent pending debit, mismatch between the ledger and wallet, and accounting entries that cannot be reconciled.

**Required fix**

1. Remove balance mutation until the payment provider confirms and approves the final state.
2. Implement a signed Paystack webhook route using the raw request body and constant-time signature verification.
3. Replay-protect all provider references and enforce one status transition per transaction.
4. Use Paystack's real recipient and transfer APIs with the correct host and verified credentials.
5. Represent money in integer minor units or a decimal library consistently; do not mix Naira, Kobo, cents, and database numeric values.
6. Implement pending-transfer reconciliation and a provider-event-to-ledger state machine.
7. Credit balances only after a successful signed webhook event and reject unknown or already processed references.

**Regression tests**

- Negative, zero, fractional-as-string, `NaN`, and huge deposits are rejected.
- Duplicate webhook delivery is processed once.
- Invalid signatures never mutate balances or transactions.
- Transfer success, failure, timeout, and retry each produce the correct ledger state.
- Every success/failure leaves a consistent wallet and transaction pair.

### HIGH-1 — Suspended and deleted accounts remain usable

**Severity:** 🟠 HIGH
**Affected files:**

- `src/validators/auth.ts:25-45`
- `src/controllers/src-control/userControl.ts:89-134`
- `src/controllers/src-control/profileControl.ts:80-90`
- `src/controllers/src-control/adminController.ts:88-113`
- `src/controllers/src-control/adminController.ts:123-142`

**Problem**

The authentication middleware reloads a user but does not inspect `isActive` or `deletedAt`. Login also issues a JWT to inactive users. The profile delete endpoint only sets `isActive = false`, so existing tokens continue to authorize every protected route. Reactivation and suspension do not maintain a session or token revocation mechanism.

**Impact**

A suspended or self-deactivated user can continue to operate protected APIs, including booking, wallet, and vehicle actions, until the JWT expires.

**Required fix**

Reject `isActive !== true` and soft-deleted users at login and in `isAuthenticated`. Prefer issuing short-lived access tokens plus server-side session revocation, or add a token version/revocation timestamp. Increment the version on suspension, activation, password reset, and account deletion. Password reset and suspension must invalidate existing credentials.

**Regression tests**

- Suspended account cannot log in.
- Existing token fails immediately after suspension.
- Deactivated account fails every protected route.
- Password reset invalidates old sessions.

### HIGH-2 — Admin audit-log response exposes password and recovery secret hashes

**Severity:** 🟠 HIGH
**Affected files:**

- `src/controllers/src-control/adminController.ts:151-160`
- `src/controllers/src-entity/auditLogEntity.ts:20-23`
- `src/controllers/src-entity/userEntity.ts:17-32`

**Problem**

`getAuditLogs` loads `relations: { admin: true }` without selecting safe columns. A relation to `User` serializes all loaded entity fields, including `password` and `securityAnswerHash`, unless TypeORM column selection explicitly excludes them. The response also exposes account details that are not needed for audit display.

**Impact**

Admins or an exported API response can obtain password and security-answer hash material. Hashes can then be targeted by offline guessing or retained after an intended audit read.

**Required fix**

Explicitly select only audit-log fields and a narrow admin projection such as `admin.id`, `admin.fullName`, and `admin.email`. Never return `password`, `securityAnswerHash`, suspension details, or unrelated wallet fields. Return a DTO rather than a raw entity relation.

**Regression tests**

- Audit-log JSON never contains password or recovery-answer fields.
- Audit-log response shape is stable.
- Adding a sensitive column to `User` does not silently leak it through this endpoint.

### HIGH-3 — Password recovery is enumerable, unbounded, and not tied to a secure reset session

**Severity:** 🟠 HIGH
**Affected files:**

- `src/controllers/src-control/userControl.ts:158-188`
- `src/controllers/src-control/userControl.ts:192-247`
- `src/validators/auth.ts:87-117`

**Problem**

The recovery-question endpoint distinguishes existing configured accounts from missing accounts and returns the security question itself. The answer is accepted through an unauthenticated verification endpoint and then checked again through another unauthenticated reset endpoint. There is no reset-session one-time token, expiry, attempt counter, or independent reset throttling beyond the global 100-request limiter. Security answers are low-entropy in many users' circumstances and are normalized only client-side/server-side, not designed as account credentials.

**Impact**

Account enumeration and brute-force password reset. A successful answer can repeatedly reset a password and invalidate the previous password.

**Required fix**

Return the same generic response for known and unknown emails. Replace security questions with an expiring, signed reset token sent to a verified channel, or at minimum enforce a short-lived server-issued reset transaction bound to the user and HTTP verb. Add per-email and per-IP attempt limits, lockout/decay, no repeated verification output, and password strength rules. Log reset requests without exposing answers.

**Regression tests**

- Known and unknown emails return identical status and body.
- An answer or reset token is usable only once and expires.
- Repeated attempts lock or delay only the intended account/IP as designed.
- Reset password cannot be shorter than the configured minimum and cannot equal the old password.

### HIGH-4 — Application startup is nondeterministic and may initialize the database twice

**Severity:** 🟠 HIGH
**Affected file:** `src/server.ts:26-78`

**Problem**

The process calls `AppDataSource.initialize()` through `connectWithRetry` and again in a second `.initialize().then()` chain. Both operations can race on the same TypeORM `DataSource`. The retry loop is allowed to continue even after the later startup chain has connected or exited. The listener always uses hard-coded port `3000` instead of the already-defined `PORT`; a deployment configured with another `PORT` will not listen on the expected port.

**Impact**

Duplicate initialization, startup races, process configuration disagreement, and misleading failures or multiple scheduler starts.

**Required fix**

Initialize exactly once behind a single startup function. Retry the same initialization until success, then start the scheduler once and listen on `PORT` and a defined host. Validate required secrets and database URL before starting. Add a shutdown handler that clears intervals and closes the database pool.

**Regression tests**

- Custom `PORT` is honored.
- Database failure retries without initializing twice.
- A successful startup starts the scheduler once.
- SIGTERM/SIGINT closes HTTP server and database cleanly.

### HIGH-5 — Database schema is not provisioned for fresh deployments

**Severity:** 🟠 HIGH
**Affected files:**

- `src/db/datasource.ts:13-22`
- `src/db/migrations/1784210346258-myFirst.ts`
- `package.json:7-14`
- `docker-compose.yml`

**Problem**

The data source sets `synchronize: false` and `migrations: []`. The only migration adds a description column and several indexes; it does not create the complete set of entities or seed initial schema. Docker Compose starts PostgreSQL without running migrations. A fresh database therefore has no user, wallet, vehicle, booking, transaction, review, or audit tables.

**Impact**

Fresh or rebuilt deployments fail application queries and cannot reliably reproduce schema.

**Required fix**

Create a complete initial migration matching every entity and constraint. Configure `migrations` or pass them explicitly to the data source, run migrations before listening, and use a separate migration job in production. Remove or guard any manual migration process that depends on a generated class name.

**Regression tests**

- Fresh PostgreSQL volume migrates to a working API.
- A second migration run is a no-op.
- Downgrade/upgrade round-trip is clean for supported migrations.
- Entity metadata matches the resulting schema.

### HIGH-6 — Compose exposes PostgreSQL to all interfaces with a hard-coded weak password

**Severity:** 🟠 HIGH
**Affected file:** `docker-compose.yml:13-22`

**Problem**

The database maps `5432:5432` and sets `postgres/postgres`. The mapping binds all host interfaces. A network-reachable host is therefore exposed to the PostgreSQL login on a known credential pair.

**Impact**

Remote database read/write, destructive data access, credential theft, and potential host compromise.

**Required fix**

Remove the published port for production. If host access is needed for local development, bind `127.0.0.1:5432:5432`. Generate a strong secret through `.env` or Docker secrets and use distinct database credentials for development and production.

**Regression tests**

- Compose validation shows no public DB port in production.
- Default credentials are absent.
- App cannot read secrets from source control.

### HIGH-7 — Docker deployment workflow publishes host port 80 to container port 80

**Severity:** 🟠 HIGH
**Affected files:**

- `.github/workflows/docker-image.yml:38-41`
- `Dockerfile:15-17`

**Problem**

The Dockerfile exposes/starts port `3000`, but the deployment command is `docker run -p 80:80`. It does not map host port 80 to container port 3000. The application therefore cannot be reached through the intended host port.

**Impact**

Deployment reports success while the service is unreachable, or a reverse proxy on the host points to the wrong target.

**Required fix**

Use `docker run -p 80:3000` or, preferably, run a reverse proxy/TLS termination and publish container port `3000` only to the host network or internal network.

**Regression tests**

- Deployed `/health` succeeds over the public configured endpoint.
- Container listener is on `3000` or the configured `PORT`.

### HIGH-8 — Dependency graph contains vulnerable direct and transitive packages

**Severity:** 🟠 HIGH
**Affected file:** `package.json`

**Problem**

`npm audit` reports 5 vulnerabilities: 1 high and 4 moderate. The direct TypeORM dependency is `0.3.20`, while the audit identifies vulnerable behavior below `0.3.26` and recommends `0.3.31`. It also reports glob/minimatch and uuid issues through current tooling dependencies.

**Impact**

Potential SQL injection/update-builder misuse and denial-of-service or affected utility behavior depending on execution paths.

**Required fix**

Upgrade TypeORM to at least `0.3.31`, upgrade vulnerable swagger/autogen tooling, and update transitive uuid/minimatch/glob packages. Add `npm audit --omit=dev` or equivalent CI enforcement and pin a lockfile for reproducible builds.

**Regression tests**

- Audit has no high or moderate runtime findings.
- Upgrade passes a migration and query smoke test.
- Rebuilt containers are reproducible from the lockfile.

### MEDIUM-1 — JWT middleware and account login do not validate configuration or token claims

**Severity:** 🟡 MEDIUM
**Affected files:**

- `src/validators/auth.ts:25-45`
- `src/controllers/src-control/userControl.ts:57-63`
- `src/controllers/src-control/userControl.ts:128-131`

**Problem**

The middleware trusts a JWT payload containing only `id` and verifies without explicit issuer, audience, algorithm, or token type. Login signs with an unchecked `JWT_SECRET as string` and can fail inconsistently in the generic catch path if the secret is missing. Tokens have no session or revocation version.

**Impact**

Misconfiguration can produce generic authentication failure; once issued, tokens remain valid until expiration and cannot be revoked.

**Required fix**

Fail startup when `JWT_SECRET` is absent or too short. Sign and verify explicit issuer/audience and `HS256`, require `id` and token type, and adopt a session version or refresh-token table. Use a centralized JWT configuration and avoid `as any` expiration values.

### MEDIUM-2 — Review rating validation accepts fractional ratings

**Severity:** 🟡 MEDIUM
**Affected file:** `src/controllers/src-control/reviewControl.ts:11-30`

**Problem**

The code enforces `1 <= rating <= 5` but not integer-ness. `1.5`, `2.5`, and `4.2` pass `isNaN` and range checks. The API message says integer, but the implementation does not enforce it.

**Impact**

Invalid persisted ratings and incorrect averages.

**Required fix**

Require `Number.isInteger(starRating)`. Add a database `CHECK (rating BETWEEN 1 AND 5)` and an application-level unique constraint against duplicate reviews.

### MEDIUM-3 — Reviews are not restricted to completed rentals

**Severity:** 🟡 MEDIUM
**Affected files:**

- `src/controllers/src-control/reviewControl.ts:10-53`
- `src/routes/routes.ts:38-42`
- `src/controllers/src-entity/bookingEntity.ts`

**Problem**

Any authenticated user can review any existing vehicle without proving that they have booked or completed a lease. The vehicle exists check is the only relationship check.

**Impact**

Review spam and fabricated ratings affect marketplace integrity.

**Required fix**

Require a completed booking belonging to the user and vehicle. Create a unique database relation or index between completed review, customer, and vehicle; prevent owner and third-party review abuse according to product rules.

### MEDIUM-4 — Vehicle owner authorization and update validation are incomplete

**Severity:** 🟡 MEDIUM
**Affected files:**

- `src/controllers/src-control/vehicleControl.ts:17-46`
- `src/controllers/src-control/vehicleControl.ts:128-176`

**Problem**

Create and update accept unbounded string lengths and do not validate year, VIN format, price, availability, or numeric values. Update converts invalid numeric input to `NaN`, and `dailyPrice` negative values pass because the truthy check only guards presence. Any authenticated customer can create a vehicle; whether that is intended is unclear because no `CAR_OWNER` role guard exists.

**Impact**

Invalid catalog data, negative pricing, duplicate or malformed VIN records, and accidental privilege-adjacent behavior outside the actual owner model.

**Required fix**

Define and enforce role and DTO requirements. Validate strings and limits. Reject invalid year and price values. Reject `NaN`, out-of-range VIN/brand/model lengths, and use a patch DTO instead of accepting ad hoc form values.

### MEDIUM-5 — Vehicle status and booking update operations do not enforce request consistency

**Severity:** 🟡 MEDIUM
**Affected file:** `src/controllers/src-control/bookingControl.ts:127-146`

**Problem**

`updateBooking` does not check that the booking is `PAID` or `ACTIVE`, does not verify overlap with another booking, does not validate the end date, and does not lock the booking/vehicle. It derives a daily rate from stored total divided by existing duration instead of from the current vehicle price.

**Impact**

Changing cancelled/completed bookings, creating overlapping periods, and under-/overcharging by stale data.

**Required fix**

Require the vehicle and booking in a single transaction, lock relevant rows, validate status and dates, check overlap excluding the current booking, and derive the charge from the vehicle's current stored price with an explicit policy for price changes.

### MEDIUM-6 — Bank account identifiers are stored and manipulated without strong validation

**Severity:** 🟡 MEDIUM
**Affected files:**

- `src/controllers/src-control/walletControl.ts:28-64`
- `src/controllers/src-entity/walletEntity.ts:19-44`

**Problem**

Bank name, account name, account number, and a gateway token are stored from user input with only presence checks. Account number is trimmed but never length, type, or format validated. Linking a new bank resets an existing bank record to unverified and replaces micro-deposit values. No encryption or field-level access control is documented.

**Impact**

Malformed financial records, overwrite of verified bank details, and exposure of sensitive identifiers if the entity or database is compromised.

**Required fix**

Use provider-side tokenization rather than storing raw account numbers. Validate provider-specific formats. Prevent relinking a verified account without explicit re-verification. Encrypt the minimum sensitive fields at rest if local storage is required and restrict DB/API projections.

### MEDIUM-7 — Global CORS and public operational endpoints broaden attack surface

**Severity:** 🟡 MEDIUM
**Affected files:**

- `src/server.ts:38-45`
- `src/routes/routeCompiler.ts`
- `src/routes/routes.ts:23`

**Problem**

`cors()` permits all origins and Swagger and `/routes` are public by default. The dashboard interpolates server-reported route strings into HTML. Route discovery currently has no secret-bearing values, but should not expose operational metadata in production.

**Impact**

Permits cross-origin browser API use without an explicit origin policy and exposes operational endpoints that reveal the route surface.

**Required fix**

Configure an allowlist, credential policy, and allowed methods/headers by environment. Disable Swagger and `/routes` outside development or protect them with authentication and role authorization. Add CSP/non-unsafe HTML practices and avoid reflection of untrusted input.

### MEDIUM-8 — Server logs can expose raw operational and payment data

**Severity:** 🟡 MEDIUM
**Affected files:**

- `src/controllers/src-control/walletControl.ts:67`
- `src/controllers/src-control/walletControl.ts:156-157`
- `src/controllers/src-control/walletControl.ts:243-251`
- `src/controllers/src-control/walletControl.ts:344-345`
- `src/services/ImageUpload.ts:26`

**Problem**

The application logs micro-deposit values, gateway error payloads, file names/MIME types, and database or provider errors. Morgan is enabled in development-style `dev` form for every request. There is no redaction policy for authorization headers or provider payloads.

**Impact**

Sensitive financial, account, and potentially uploaded-file metadata can enter application logs and become accessible to operators or log ingestion systems.

**Required fix**

Remove micro-deposit logging. Use structured redaction for emails, authorization headers, bank data, payment references, and provider payloads. Restrict error detail to logs and never return provider internals to clients.

### MEDIUM-9 — Environment template is incomplete and Docker configuration is inconsistent

**Severity:** 🟡 MEDIUM
**Affected files:**

- `.env.example`
- `docker-compose.yml`
- `src/db/datasource.ts`

**Problem**

The template contains `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME`, but `datasource.ts` uses `DATABASE_URL`; therefore it does not document a required variable. It also omits Cloudinary and Paystack variables despite runtime use. Compose declares `.env` and separate database defaults, but does not pass or construct `DATABASE_URL`.

**Impact**

Fresh deployments may start with a missing database URL or API credentials, making configuration failures confusing and nondeterministic.

**Required fix**

Replace the example with every required variable, including `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, Cloudinary credentials, Paystack key, and `NODE_ENV`. Add startup validation and Compose-generated database URLs that do not expose credentials in source.

### LOW-1 — Build script does not produce compiled output

**Severity:** ⚪ LOW
**Affected file:** `package.json:8`

**Problem**

`build` runs `tsx --tsconfig tsconfig.json src/server.ts`, which starts the application rather than compiling a production bundle to `dist`. The `start` script runs `node dist/server.js`, but `dist` is not produced by `build`.

**Impact**

The documented build/start pair cannot produce and launch the intended compiled output; production image behavior depends on `tsx` and source files.

**Required fix**

Use `tsc -p tsconfig.json` or a supported bundler and ensure output exists at `dist/server.js`. Add `prestart` and a build CI check.

### LOW-2 — Docker build masks installation failures

**Severity:** ⚪ LOW
**Affected files:**

- `Dockerfile:9-12`
- `package.json`

**Problem**

The first `pnpm install --no-frozen-lockfile || true` suppresses installation failure, and `pnpm approve-builds --all` is followed by another install. The project `.gitignore` ignores `pnpm-lock.yaml`, despite using pnpm, so builds are not reproducible.

**Impact**

Broken or stale dependencies can be hidden, and releases may differ across builds.

**Required fix**

Use a committed lockfile, fail immediately on install/build errors, and run native/package scripts only as intended in a minimal production image.

### LOW-3 — Pagination and numeric query handling are not robust

**Severity:** ⚪ LOW
**Affected files:**

- `src/controllers/src-control/bookingControl.ts:70-71`
- `src/controllers/src-control/transactionControl.ts:14-15`
- `src/controllers/src-control/walletControl.ts:358-359`
- `src/controllers/src-control/adminController.ts:68-69`

**Problem**

Some pagination parsing uses `parseInt` and only clamps the result, with inconsistent behavior for negative, decimal, or nonnumeric strings. Values may become fractional and cause ORM or SQL issues depending on downstream behavior.

**Impact**

Inconsistent API behavior and rare database errors.

**Required fix**

Use a shared strict parser that requires a base-10 integer and clamps with explicit defaults. Return `400` for invalid user input rather than silently coercing.

### LOW-4 — Public route discovery is generated from mutable runtime state

**Severity:** ⚪ LOW
**Affected file:** `src/routes/routeCompiler.ts`

**Problem**

`routeCompiler.ts` imports `router` and calls `listEndpoints(router)`, but the HTML interpolation is broad and route strings are treated as HTML. The route table may expose internal middleware names and the route surface even in production.

**Impact**

Operational detail disclosure and an easy accidental HTML/XSS exposure if route names become user-controlled.

**Required fix**

Move this behind an authenticated administrator route or remove it from production. Escape all server-derived strings and expose a stable JSON schema if API discovery is required.

## Cross-Cutting Validation Requirements

- Add integration tests around every financial endpoint and database transaction.
- Use database constraints, not controller checks alone, as the last line of defense.
- Define money, quantity, date, and status invariants in a shared domain module.
- Use DTO validation (for example, `class-validator`) or a schema validator for every route body/query/param.
- Add secret scanning and a dependency audit step to CI.
- Add OpenAPI documentation only after the route behavior and auth are stable.
- Never place raw account numbers or deposit values in logs or API DTOs.
- Add audit logging for account, bank, booking, and money mutations; include actor and request ID without secrets.

## Minimal Fix Priority

1. Freeze financial and booking mutations; enforce strict values and dates.
2. Fix interval overlap and duplicate cancellation.
3. Implement inactive-account and session revocation checks.
4. Fix audit-log and password-recovery data exposure.
5. Complete the payment-provider lifecycle and webhook reconciliation.
6. Provision migrations and repair startup/deployment configuration.
7. Upgrade dependencies and pin a lockfile.
8. Add the remaining input, pagination, and operational hardening.
