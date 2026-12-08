# Audit against the charter (Phase 0 to 25)

Run on 2026-12-08 against the final codebase (after `354ac3c`: legacy removed, Docker added). Each section of the
charter (`first-audit.md`) is marked **Done** (checked, nothing open), **Done, with open items** (checked; what
remains is listed and tracked in `backlog.md`), or **Deferred by owner** (out of scope by the owner's decision of
2026-12-08). Detail already recorded elsewhere is linked rather than repeated: `audit-status.md` (the ten items of the
migration brief), `equivalence.md` (Express to NestJS mapping, decisions, behaviour changes), `dependency-audit.md`,
`cutover-log.md`.

Deferred by owner, for the whole audit: telemetry verification in NestJS Observe (Section 11 and every item that
depends on it) and the e2e suite at default parallelism (verified with `--maxWorkers=4` only).

## Phase 0: discovery and baseline (Section 3) - Done

- Stack: Node 26.14 (active LTS), NestJS 12.6, TypeScript 6.0 (strict, no explicit `any`), Mongoose 8.24 through
  `@nestjs/mongoose`, Redis 5 client, Socket.IO 4.8, Vitest 4, oxlint (type-aware), prettier. npm with lockfile.
- Modules: identity (auth, users, companies, password), fleet (drivers, trucks, maintenance, service centers), crm
  (customers, job applications), workspace (palettes), communication (notifications, chat, realtime), dispatch
  (loads, comments, settings, summary), driver-portal (driver loads, pay check, FCM tokens, time off); shared
  (database, cache, locks, email, push, storage, tenant, rate limit); health. 92 HTTP routes, 7 socket messages, 3
  scheduled jobs, 2 in-process events.
- Baseline on the final tree: type check, build, lint (0 errors) and prettier pass; 217 unit tests and 182
  e2e/integration tests pass with coverage thresholds met; the Docker image starts healthy in production mode.

## Architecture and DI (Section 4) - Done

- One module per feature; controllers do HTTP only, services hold rules, repositories hold every query and return
  plain records. Cross-feature reads go through repository modules (`*RepositoriesModule`), not feature modules.
- No `forwardRef`, no request-scoped providers, no manual instantiation of services or repositories. Six
  infrastructure modules are `@Global()` (database, cache, email, push, storage, tenant): each is a single
  infrastructure concern used by most features, not a catch-all.
- Lifecycle: shutdown hooks on; Redis, Firebase and the gateway clean up in `onApplicationShutdown`.

## Database (Section 5) - Done, with open items

- 29 schema indexes, 17 unique constraints; company-scoped compound indexes added after the query-plan audit
  (`85e8df8`). No unbounded list except `GET /chat/messages/:id` (legacy parity, backlog 6).
- Transactions (`TransactionService`, Mongoose `connection.transaction`) for load creation and status changes, which
  claim and release the driver and truck together. External uploads run before the transaction.
- No schema migration was needed: the port reads the existing collections unchanged. Open: per-company uniqueness
  (backlog 2) is a live index migration and needs a duplicate check on production data first.

## Authentication, authorization, security (Section 6) - Done

- `@nestjs/authentication` global guard with a JWT provider that reloads the user on every request (deactivated or
  deleted users get 401); `@nestjs/authorization` policies on every route (routes without a declaration are denied).
- Password hashing bcrypt (legacy hashes kept); reset codes hashed, expiring, attempt-capped, single use, throttled
  5/min; sign-in throttled 10/min with timing-equal unknown emails. No refresh tokens or cookies (none in the legacy
  app). Self sign-up answers 403 (it allowed creating any role in any company).
- OWASP per module: `audit-status.md` item 1. Fixed during the port: privilege escalation through sign-up, upload type
  spoofing (PDF signature check, `3be4705`), cross-company recipients in notifications and chat.
- Secrets: no secret in any tracked file or in any revision of the history (pattern scan of all commits); `.env` was
  never committed; logs redact password, token, reset code and FCM token fields; the image holds no `.env`.

## Isolation (Section 7) - Done (single instance)

- Code audit (7.11): every repository query was listed and checked. All tenant data queries carry `companyId` from the
  authenticated user (`TenantService`), never from the request. Unscoped queries are deliberate: the caller's own user
  record, sign-in and password reset by email, super-admin-only companies and job applications (backlog 1), and the
  three scheduled scans, which then act per company with each record's own `companyId`.
- Notifications: recipients are checked to belong to the sender's company; reads filter by company plus user or role.
  FCM tokens: a token is removed from any other user when registered, so a device never receives another user's push.
- Cache: keys are `<env>:<namespace>:<companyId>:<key>`, with the user ID added for driver-specific lists; companies
  use a platform scope (super admin only).
- Real-time: handshake and every message authenticated; rooms are derived server-side (`user_`, `company_`,
  `role_<role>_<company>`); conversation rooms are joined only after a membership check; typing and presence go to the
  company or conversation only.
- Async context: no request state in singletons; the gateway's presence maps are keyed by user and are per process.
- Tests: 38 isolation tests across 12 files (contract and integration, against a real replica set), including 25
  concurrent requests for request IDs and cross-company read, update, delete, notification, chat and socket cases.
- Limit: verified for one instance. Several instances need the Redis adapter (backlog 5).

## Events and background work (Section 8) - Done

| Workflow | Class | Notes |
| --- | --- | --- |
| Notification created, chat message created | in-process event (`@nestjs/event-emitter`) | Delivery to sockets and push; best effort, as in the legacy app; payloads carry company and recipient IDs |
| Welcome email, job-application email | synchronous call, sent in the background after the write | A mail failure is logged and never reverses the write |
| Password reset email | synchronous | The request fails if the code cannot be sent, as before |
| Maintenance and time-off reminders, notification retention | scheduled (`@nestjs/schedule`) | One instance (`@OnOneInstance`), no overlap (`@WithoutOverlapping`); maintenance reminders are marked per day so a rerun does not resend; a manual rerun of the time-off reminder on the same day would resend (as in the legacy app) |

No durable queue: nothing needs retries beyond what the jobs already do, and none existed. No outbox: no workflow must
publish after a commit with a guarantee. Idempotency keys for two retried writes: backlog 8.

## Email, notifications, push (Section 9) - Done, with unverified integrations

- `@nestjs/mail` with a Brevo transport (its documented extension point), SMTP, and a log transport that is refused in
  production. Recipients come from the database, one recipient per message, no CC/BCC.
- Push through `firebase-admin` behind `PushService`; stale tokens removed after a failed send.
- Unverified: real Brevo/SMTP delivery, FCM delivery, Google Drive uploads (no credentials used during the port).
- No SMS. OTP is the password-reset code (above).

## Real-time (Section 10) - Done (single instance)

`@nestjs/websockets` gateway on the Socket.IO adapter, legacy events and CORS kept, payloads validated with Zod, a
per-socket rate limiter, a re-check every 60 s that disconnects revoked users, cleanup on disconnect and shutdown.
Delivery is verified by e2e tests on one instance only.

## Observability (Section 11) - Deferred by owner

Instrumentation is in place (`@nestjs/observe`, HTTP, gateway messages and scheduled jobs traced; structured JSON logs
in production with redaction; `X-Request-Id` equal to the trace ID). The agent reported its first batch accepted from a
local run. Dashboard verification, metrics, alerts, release tracking and every other Section 11 acceptance item are
deferred by the owner (backlog 10).

## Performance (Section 12) - Done, with open items

- Query plans checked for the main lists; indexes added. Counts per status run in parallel. Lists paginate (default
  limit kept from the legacy app) except chat messages (backlog 6).
- Leaks: the gateway's timers are cleared on shutdown and disconnect; Redis and Firebase clients are closed.
- Concurrency: atomic conditional updates for time-off decisions and chat sequence numbers; transactions for loads.
- Load testing: not run.

## Soft delete (Section 13) - Done

Decided per entity (`audit-status.md` item 8): no soft delete; drivers and trucks that loads reference cannot be
deleted (409) and are retired by deactivation.

## Retention (Section 14) - Done

Notifications older than `NOTIFICATION_RETENTION_DAYS` (90) are deleted nightly at 03:00 in batches of 1,000 on an
indexed `createdAt`, on one instance, without overlap; enabled by default with no off switch. Logs go to stdout;
their retention belongs to the log platform.

## Routes and compatibility (Section 15) - Done

All 92 routes keep their paths, methods, bodies and error shapes (contract tests per module). No route was removed.
Behaviour changes are security fixes, listed in `equivalence.md`. Open with the client teams (owner): consumers of
`POST /auth/signUp` (403) and socket reconnection after a 401 on an expired token; server behaviour stays.

## Business logic and idempotency (Section 16) - Done, with open items

Load status changes refuse delivered or cancelled loads; time-off decisions only apply to pending requests (atomic);
driver and truck availability is claimed and released in the load transaction. Kept from the legacy app: job
application status can be set to any value by the super admin. Idempotency keys: backlog 8.

## Dependencies (Section 17) - Done, with open items

Versions compared with the latest releases (`audit-status.md` item 5). No upgrade during the port. `npm audit`:
production 13 moderate (all from `firebase-admin` 13 and `googleapis`; fix needs firebase-admin 14, backlog 3 and
4); development adds 2 high and 3 low under `@nestjs/mau` and `@nestjs/cli`. CI fails on high in production.
Planned upgrades: backlog 9.

## Docker (Section 18) - Done

Multi-stage image, production dependencies only, non-root, health check, `.dockerignore` excluding `.env`; compose
with a replica-set MongoDB, Redis, health-gated startup, volumes and restart policy. Verified by a production-mode run
(healthy, `/ready` up, graceful SIGTERM with exit 0). Not set: resource limits (deployment-specific).

## Errors and health (Section 19) - Done

One exception filter maps every error to the legacy `{ status, message }` or `{ errors }` body, never with a stack
trace; 5xx are logged with the trace ID. `/health` liveness, `/ready` MongoDB and Redis.

## Testing (Section 20) - Done, with deferred items

Unit 217, e2e and integration 182, coverage thresholds enforced in CI. Covered: contracts, authorization, isolation,
rate limits, uploads, transactions, jobs, gateway. Not covered: observability (deferred by owner), load tests, real
third-party delivery. E2E verified with `--maxWorkers=4`; default parallelism deferred by owner (backlog 11).

## Documentation (Section 21) - Done

README (setup, Docker, tests, jobs, sockets, routes), `.env.example`, Postman (every route), and the migration docs.

## Execution and tracking (Sections 22 to 24)

One commit per task on `main`; task status in `audit-status.md` and `backlog.md`. Acceptance (Section 24) is met except
where marked deferred by owner (observability) or open in the backlog.

## Findings from this audit

| ID | Finding | Severity | Resolution |
| --- | --- | --- | --- |
| FA-1 | `.env.example` listed `JWT_REFRESH_EXPIRE`, read by neither the Express nor the NestJS app | Low | Removed |
| FA-2 | Migration docs still said scheduling and real-time were planned and that some modules were not ported | Low | Updated |
| FA-3 | Job application status has no transition rule | Low | Kept (legacy behaviour, super admin only) |
| FA-4 | `package.json` declares no `engines`; `@types/node` is 24 on a Node 26 runtime | Low | Backlog 9 |
