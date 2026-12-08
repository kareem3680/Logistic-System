# Audit status

The ten audit items of the migration brief: status, evidence, and what remains. As of 2026-12-08, for every module
(identity, fleet, CRM, workspace, communication, dispatch, driver portal) and the scheduled jobs. The full audit
against the charter (Phase 0 to 25) is in `first-audit-report.md`.

| # | Item | Status |
| --- | --- | --- |
| 1 | OWASP per module | Done for ported modules; 1 finding fixed |
| 2 | DB audit (N+1, indexes, query plans) | Done; missing indexes added |
| 3 | Idempotency keys | Not implemented; natural keys cover most creates; plan below |
| 4 | 90-day notification retention | Done 2026-12-08: enabled (period confirmed by you), nightly at 03:00 on one instance |
| 5 | Dependency comparison | Done; no upgrade applied |
| 6 | Health checks | Done (liveness and readiness split) |
| 7 | Graceful shutdown | Done for what exists; workers and queues not applicable yet |
| 8 | Soft delete per entity | Decided 2026-12-08: no soft delete; drivers and trucks with loads cannot be deleted (409), deactivate them instead |
| 9 | Route-removal consumer audit | No route removed; 1 route disabled, consumer unconfirmed |
| 10 | Observability inventory | Instrumented; telemetry verification closed by decision (the owner handles Observe separately) |

## 1. OWASP per module

Checked per controller: authentication (global guard, `@Public` only where listed), authorization (`@Can` on every
route; `@nestjs/authorization` denies routes that declare nothing), validation (Zod schema on every body, param and
query), tenant isolation (company from the token via `TenantService`, never from the request; isolation e2e and
integration tests per module), rate limiting, mass assignment, error leakage.

| Module | Access control (A01) | Injection / validation (A03) | Auth (A07) | Notes |
| --- | --- | --- | --- | --- |
| identity/auth | `logIn` public, throttled 10/min; `signUp` answers 403 | Zod | bcrypt, timing-equal unknown email | |
| identity/password | reset routes public, throttled 5/min; update signed-in | Zod | reset code hashed, attempts capped, single use | |
| identity/users, companies | admin or super-admin; company from token | Zod, ObjectId params | | |
| fleet/drivers, trucks | staff read, admin write; company-scoped repositories | Zod, allowlisted changes | | uploads: see fix below |
| crm/customers | staff; company-scoped | Zod | | |
| crm/job-applications | public POST throttled 5/min; list and status super-admin | Zod, URL scheme checked | | no `companyId` yet (backlog 1) |
| workspace/palettes | member read, admin write; company-scoped | Zod | | |
| communication/notifications | member read, admin write; recipients checked in company | Zod | | |
| dispatch/* | staff or admin; drivers limited to their loads and comments | Zod, update allowlist | | |

App-wide: helmet, CORS allowlist with credentials, 350 kb body limit, global throttler, `trust proxy` from config,
redacted log fields (password, token, reset code, FCM token), legacy `{ status, message }` errors without stack traces.

Finding fixed 2026-12-08: PDF uploads trusted the client's MIME type and extension; content is now checked for the
`%PDF-` signature (`equivalence.md`, behaviour changes).

Open: A06 (vulnerable components) is item 5. The 13 moderate advisories are in `dependency-audit.md`.

## 2. Database

- N+1: none. Populates are batched by Mongoose (`$in`); company lists count users in one aggregation; the truck
  summary runs a fixed 8 queries (current period and 7 earlier ones) in parallel.
- Query plans (`explain`, MongoDB 8, disposable replica set, 2026-12-08): company lists of drivers, users,
  customers and trucks, driver-of-user lookups and notification recipients were collection scans. Indexes were
  added: `{ companyId, createdAt: -1 }` on drivers, users, customers, trucks and loads, drivers `{ user, companyId }`,
  users `{ companyId, role }`. After the change every list and lookup above is an `IXSCAN`.
- Kept, to review with backlog task 2: the global unique indexes (`loads.loadId`, `trucks.plateNumber`,
  `drivers.email`, `drivers.licenseNumber`, `customers.email`) and the reversed loads index `{ createdAt, companyId }`.
- Load lists still issue one `countDocuments` per status (5 counts per request), as the legacy app did; it could be
  one `$group` aggregation if it shows up as slow.
- The retention delete (item 4) uses the new `{ createdAt: 1 }` index.

## 3. Idempotency

No idempotency keys today, and `@nestjs/idempotency` is not installed. Duplicate requests are refused by natural
unique keys for loads (`loadId` per company), settings (`key` per company), users, drivers, trucks and customers.
Duplicates are possible for `POST /notifications` and `/notifications/send` (a retried send pushes twice), load
comments, job applications, and the time-off and maintenance creates.

Plan: `@nestjs/idempotency` (`Idempotency-Key` header, Redis store) on `POST /notifications/send` and on the
driver-portal time-off create, the two writes a mobile client retries. It is optional for clients, so the contract
does not change. The scheduled jobs run on one instance (`@OnOneInstance`); the maintenance check also marks what it reminded
about each day, so a rerun sends nothing twice, while a same-day rerun of the time-off reminder would resend. Not started: it needs the package added (NestJS-first, docs.nestjs.com/reliability/idempotency);
backlog 8.

## 4. 90-day notification retention

Brief scope: notifications only. Design for the scheduling task: a daily `@Cron` job with `@OnOneInstance()`
(`@nestjs/locks` on Redis, already wired) deletes notifications whose `createdAt` is older than 90 days, in batches
of 1,000 `_id`s per `deleteMany`, logging the count. It needs an index on `{ createdAt: 1 }` (today a collection
scan). A TTL index was considered and not chosen: it cannot be paused, and changing the period means rebuilding the
index. The period is a config value (`NOTIFICATION_RETENTION_DAYS`, default 90). Deleting real data is irreversible,
so the job was to ship disabled until the period was confirmed for production.

Done (2026-12-08): you confirmed 90 days, so the job ships enabled. `NotificationRetentionService`
(`communication/notifications`) runs `@Cron('0 3 * * *')` + `@OnOneInstance` + `@WithoutOverlapping`; each batch
reads the 1,000 oldest `_id`s created before the cutoff and deletes them (`createdAt` checked again in the delete),
until a short batch; it logs the total. It purges every company (retention is not per company). Change the period
with `NOTIFICATION_RETENTION_DAYS`; there is no switch to turn it off other than a very large period.

## 5. Dependency comparison (2026-12-08, `npm outdated`)

Runtime: Node 26.14 installed. Node 26 is the current Active LTS ("Lithium"); 24 ("Krypton") and 22 ("Jod") are
older LTS lines. `package.json` declares no `engines`, and `@types/node` is 24 against a Node 26 runtime.

| Package | Installed | Latest stable | Gap | Plan |
| --- | --- | --- | --- | --- |
| `@nestjs/*` (core, common, config, mongoose, schedule, terminus, ...) | 12.x | 12.x | `@nestjs/terminus` 12.2.0 to 12.2.1 (patch) | patch with the next dependency pass |
| `mongoose` | 8.24.12 | 9.13.2 | major | post-migration; `@nestjs/mongoose` 12 compatibility to check |
| `firebase-admin` | 13.10.0 | 14.5.1 | major | post-migration (decision 3); clears the moderate advisories |
| `googleapis` | 164.1.0 | 191.0.0 | major | post-migration, with Drive verified |
| `redis` | 5.12.5 | 6.4.0 | major | post-migration |
| `typescript` | 6.0.3 | 7.0.2 | major | separate task |
| `vitest`, `@vitest/coverage-v8` | 4.1.12 | 5.1.2 | major | separate task |
| `@types/node` | 24.19.4 | 26.6.11 | major | align with the Node 26 runtime |
| `vite` | 8.4.1 | 8.4.2 | patch | next dependency pass |

All other direct dependencies are at the latest version. `npm audit --omit=dev`: 13 moderate, 0 high, 0 critical
(`dependency-audit.md`); CI fails on high or above.

## 6. Health checks

`GET /health` is liveness: no dependencies, so a database outage does not restart the process. `GET /ready` is
readiness through `@nestjs/terminus`: MongoDB ping (1.5 s), plus Redis only when `REDIS_URL` is set. Both are public,
not throttled, outside `/api/v1`, and ignored by Observe tracing.

## 7. Graceful shutdown

`app.enableShutdownHooks()` in `main.ts`. On SIGTERM: Nest closes the HTTP server, Mongoose closes its connection,
`RedisService` quits (or destroys) the client, and `PushService` deletes the Firebase app. Keep-alive 65 s and headers
66 s timeouts for load balancers. Telemetry: Observe flushes its buffer in its own worker at shutdown (not
verified: telemetry verification is deferred by the owner). There are no queue workers (no BullMQ). The Socket.IO gateway
(`OnApplicationShutdown`) stops its re-check timer and typing timers and records its users offline; Nest closes the
Socket.IO server with the HTTP server.

## 8. Soft delete per entity

| Entity | Today (legacy kept) | Risk |
| --- | --- | --- |
| Company, User | deactivate (`active: false`); no delete route | none |
| Driver, Truck | delete refused with 409 while any load in the company references it; retire with `status: 'inactive'`; unreferenced ones are still deleted | none for loads; a load created between the check and the delete is not caught (no foreign keys in MongoDB) |
| Customer, Palette | hard delete | low |
| Load | no delete; `cancelled` status | none |
| Comment | hard delete (subdocument) | low |
| Notification | no delete route; nightly retention purge after 90 days | intended |
| Time off | no delete route; `cancelled` status | none |
| Maintenance | hard delete (legacy) | low: nothing references a maintenance |
| Service center | hard delete (legacy); retire with `active: false` | a deleted center disappears from the maintenances that named it (they show none) |

Decision (user, 2026-12-08): refuse the delete while loads reference the driver or truck, and deactivate it to retire
it, as companies and users are; no soft delete for drivers or trucks.

## 9. Route-removal consumer audit

No route was removed. `POST /auth/signUp` still exists but answers 403: it let anyone create a user with any role in
any company. The repository holds no consumer of it apart from the Postman collection; whether the dashboard or the
mobile app calls it is unconfirmed, so please check those clients. Not ported (not routes): the weekly log-file
cleanup (logs go to stdout) and the manual `scripts/backupToDrive.js`.

## 10. Observability inventory

| Area | Logs | Traces and errors | Metrics |
| --- | --- | --- | --- |
| HTTP (all ported routes) | Nest logger, JSON in production, redacted fields | Observe HTTP instrumentation (`ObserveInstrument`); `/health` and `/ready` ignored | Observe |
| Each ported module service (14) | one `Logger` per service: creates, updates, deletes and failures | through the request trace | - |
| shared/cache, email, push, storage | failures logged, never thrown into the request where they are side effects | - | - |
| shared/database, tenant | none (no side effects) | - | - |

Correlation IDs (2026-12-08): NestJS Observe names every HTTP request, gateway message and scheduled run with a trace
ID (an incoming well-formed `x-request-id`, else a UUIDv7), keeps it in its `AsyncLocalStorage` and appends it to
every log line; in-process event handlers (`notification.created`, `chat.message.created`) run in the emitter's
context, and outbound HTTP calls carry it as `x-request-id`. `requestIdMiddleware` (`src/common/middleware`) returns
that same ID as `X-Request-Id` on every response, refused and unknown routes included, and CORS exposes it to
browsers. `test/contract/request-id.e2e-spec.ts` checks the header equals the trace ID inside the request, also for
25 concurrent requests.

Gaps: push, Drive and email latency are not measured separately.

Observe link (2026-12-08): the project is linked (`OBSERVE_APP_KEY` and `OBSERVE_APP_SECRET` in `.env`, written by
`npx @nestjs/observe link`). `ObserveModule.forRoot()` takes no keys: Observe reads both variables when AppModule is
imported, so every start script loads `.env` first (`nest start --env-file .env`,
`node --env-file-if-exists=.env dist/main`); before this, `npm start` imported AppModule before `@nestjs/config` read
`.env` and sent nothing. A local run of the build against the disposable containers logged "Observe is connected: the
collector accepted this app's first batch" and served traffic tagged `observe-check-*` (401, 400, 404 and 200 responses,
log lines carrying the same trace IDs).

Closed by decision (owner, 2026-12-08): dashboard confirmation and any further Observe wiring are out of scope for the
migration; the owner handles Observe separately. Telemetry reaching the dashboard is therefore not verified.
