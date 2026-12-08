# Cutover log

One entry per module moved from the Express app (`src/legacy/`) to NestJS. A module is cut over when its
routes answer as the legacy routes did (paths, methods, status codes, body shapes, messages), apart from the
changes listed in `equivalence.md`, and its tenant isolation is checked.

There is no runtime switch between the two stacks: the legacy app can't run from this tree (see
`equivalence.md`), so the NestJS module replaces the legacy one when it lands. The legacy code stays in
`src/legacy/` for reference until every module is cut over. Every module is cut over; the folder was deleted after
`af216c6` and stays readable in history (`git show af216c6:src/legacy/<path>`).

## Identity: auth, users, companies, passwords

- Commit: "Port the identity module: auth, users, companies, passwords".
- Routes: the 21 identity routes in `inventory.md`.
- Checked by hand against disposable MongoDB and Redis containers (2026-12-07):
  - sign-in, the generic failure message, validation errors in the legacy shape;
  - super-admin seeding, idempotent on a second run;
  - company CRUD, duplicate name (400), activation twice (400), cascade to the company's users;
  - admin-created users always in the admin's company, whatever the body says; super-admin role refused;
  - another company's admin gets 404 reading or deactivating the user;
  - `?companyId=` on lists ignored;
  - deactivation cascading to sign-in;
  - reset code: wrong code 401, right code, reset, code spent, earlier tokens revoked;
  - password update revoking earlier tokens;
  - a legacy cost-8 bcrypt hash upgraded to cost 12 at sign-in.
- Automated: `test/contract/identity.e2e-spec.ts` (frozen legacy contract), `test/isolation/identity.e2e-spec.ts`
  (cross-tenant reads, writes, list filters, forged company claim) and `test/contract/rate-limit.e2e-spec.ts`;
  32 e2e tests green on 2026-12-07.

## Fleet (drivers, trucks), CRM (customers, job applications), workspace (palettes)

- Routes: `/drivers`, `/trucks`, `/customers`, `/job-applications`, `/ui-settings/palette` (16 rows in `inventory.md`).
- Changes from the legacy behaviour: `equivalence.md` §Behaviour changes (job applications restricted to
  super-admins, validated update bodies, truck type enum) and §Known limitations (global unique indexes).
- Driver document uploads: validation (PDF only, sizes, counts) checked; the Google Drive upload itself is
  **unverified** (no Drive credentials in the test environment; unconfigured storage answers 503).
- Automated: `test/contract/fleet-crm.e2e-spec.ts` and `test/isolation/fleet-crm.e2e-spec.ts` (cross-tenant
  reads, writes, deletes, lists, cross-tenant references, palette activation scope); 63 e2e tests green on
  2026-12-07 against disposable MongoDB and Redis containers.

## Communication: notifications (REST) and FCM push

- Routes: the 5 `/notifications` rows in `inventory.md`.
- Changes from the legacy behaviour: `equivalence.md` §Behaviour changes (per-reader read state, server-side
  `from`, recipient and role checks, populated responses, FCM token pruning).
- Socket delivery: `notification.created` is emitted with the recipients; the gateway that sends it to sockets is
  ported with chat. Until then **not delivered by socket**.
- FCM: unit-tested with a mocked `PushService` (distinct tokens, stale-token pruning, failure isolation); a real
  FCM send is **unverified** (no Firebase credentials here).
- Fixed 2026-12-08: `PushService` replaced a real newline with itself instead of turning the escaped `\n` of
  `FIREBASE_PRIVATE_KEY` into newlines, as the legacy `firebase.js` did. A key set with escaped newlines (the
  usual form on hosting platforms) would have been an invalid PEM. `push.service.spec.ts` covers it.
- Automated: `test/contract/notifications.e2e-spec.ts` (contract, recipients, per-reader state, cross-company
  reads and marks) and `notifications.service.spec.ts`; 70 e2e and 8 unit tests green on 2026-12-07.

## Dispatch: loads, comments, settings, summaries

- Routes: the 11 dispatch rows in `inventory.md`.
- Changes from the legacy behaviour: `equivalence.md` §Behaviour changes (company-scoped summary settings, driver
  limits on comments, load update allowlist, populated responses) and §Known limitations (global `loadId` index,
  summary date windows).
- Assignment integrity checked against the disposable replica set: a refused truck rolls back the driver already
  claimed, and vice versa; delivering frees both and adds the miles to the truck.
- Load document uploads: same interceptor as drivers; the Drive upload itself is **unverified** (no credentials).
- Automated: `test/contract/dispatch.e2e-spec.ts` (contract, rollback, cross-company reads/writes/references,
  comment ownership, summaries with company-scoped settings) and `summary.calculations.spec.ts`; 85 e2e and
  13 unit tests green on 2026-12-07.

## Unit and integration tests for the ported modules (2026-12-08)

- Unit (`npm test`, `src/**/*.spec.ts`): one spec per ported service, with repositories, cache and tenant as
  doubles (`test/support/unit.ts`); `firebase-admin` and `googleapis` mocked in the push and Drive specs. 150 tests.
- Integration (`npm run test:e2e`, `test/integration/*.e2e-spec.ts`): the repositories on the disposable MongoDB
  replica set without HTTP (`test/support/repositories.ts`): company scoping of reads, writes and deletes,
  atomic driver and truck claims, transaction rollback, comments, delivered-load periods, settings, per-reader
  notification state, recipients; `CacheService` on the disposable Redis (keys never shared between companies,
  invalidation per company). 22 tests; the full e2e run is 107 tests.
- The global `loads.loadId` index is pinned by a test (a second company's same `loadId` is refused): it flips with
  backlog task 2.
- Coverage (`npm run test:cov`, V8, `src/**/*.ts` without `src/legacy`, specs and `main.ts`): unit 56.8 %
  statements / 48.1 % branches; e2e + integration 82.8 % / 59.9 %.

Unit coverage per ported module (statements / branches / lines, all files of the module: controllers, DTOs and
repositories are covered by the e2e and integration suites, not by unit tests):

| Module | Stmts | Branch | Lines | Service file stmts |
| --- | --- | --- | --- | --- |
| fleet/trucks | 69.6 | 60.6 | 69.7 | 97.9 |
| fleet/drivers | 68.5 | 68.6 | 68.0 | 92.5 |
| crm/customers | 67.0 | 72.2 | 68.2 | 90.2 |
| crm/job-applications | 73.1 | 44.4 | 72.5 | 100 |
| workspace/palettes | 61.0 | 55.6 | 61.8 | 82.6 |
| communication/notifications | 63.3 | 58.5 | 66.3 | 91.8 |
| dispatch/loads | 72.9 | 56.2 | 74.6 | 90.5 |
| dispatch/comments | 75.7 | 64.7 | 78.1 | 88.8 |
| dispatch/settings | 60.0 | 50.0 | 59.6 | 88.5 |
| dispatch/summary | 91.5 | 81.4 | 90.9 | 100 |
| identity/companies | 63.2 | 72.2 | 64.4 | 78.6 |
| identity/users | 48.6 | 57.7 | 49.6 | 89.1 |
| identity/password | 70.2 | 80.4 | 71.3 | 96.7 |
| identity/auth | 23.7 | 16.7 | 24.0 | 100 (auth), token service covered by its spec |
| shared/push | 94.3 | 90.9 | 93.8 | 100 |
| shared/storage | 95.2 | 82.4 | 96.3 | 98.3 |

## Driver portal: driver loads, pay check, FCM tokens (2026-12-08)

- Routes: the 5 driver-load, pay-check and save-fcm-token rows in `inventory.md`.
- Changes from the legacy behaviour: `equivalence.md` §Behaviour changes (document upload fixed, FCM token
  ownership, company-scoped pay check).
- A driver reaches only loads assigned to their own driver profile: the repository filters every read and write
  by `companyId` and `driverId`; another driver's load is 403 (appointment) or 404 (documents), another company's
  is 404.
- Document upload to Drive is **unverified** (no credentials): the e2e test covers the path after the upload with
  `FakeStorage` (`test/support/test-app.ts`) in place of `GoogleDriveService`.
- Automated: `test/contract/driver-portal.e2e-spec.ts` (15: contract, cross-driver and cross-company access,
  pay week totals, token ownership), `test/integration/driver-portal.e2e-spec.ts` (3), and unit specs for the
  three services (14). Postman: `updateLoadAppointment` added to `driverDashboard`.

## Driver portal: time off and its 10:00 reminder (2026-12-08)

- Routes: the 5 time-off rows in `inventory.md`; the daily 10:00 reminder from `utils/cronJob.js` (the maintenance
  reminder in the same legacy job follows with maintenance).
- Changes from the legacy behaviour: `equivalence.md` §Behaviour changes (atomic status and cancel, populated
  responses, reminder on one instance over UTC days).
- Drivers reach only their own requests (driver profile looked up in the caller's company); admins only their
  company's; another company's request is 404. The reminder reads across companies and notifies each request's own
  company only.
- Automated: `test/contract/time-off.e2e-spec.ts` (9, including the reminder through the real `@OnOneInstance`
  wrapper), `test/integration/time-off.e2e-spec.ts` (4), unit specs for the service and the reminder (14).
  Postman: the 5 existing requests match; no change.

## Fleet: maintenance and service centers (2026-12-08)

- Routes: the 2 maintenance and 6 service-center rows in `inventory.md`; the maintenance part of the legacy 10:00 job
  (`fleet/maintenance/maintenance-reminders.service.ts`, `@Cron` + `@OnOneInstance` + `@WithoutOverlapping`).
- Changes from the legacy behaviour: `equivalence.md` §Behaviour changes (field whitelist, versioned update with 409,
  per-entry reminder bookkeeping, zero mileage, UTC due dates, service-center reads limited to the company).
- Trucks and service centers named in a maintenance must belong to the caller's company (404 otherwise); every read and
  write is scoped by `companyId`. The daily check reads across companies and notifies each maintenance's own company.
- Automated: `test/contract/maintenance.e2e-spec.ts` (11, including the daily check by date and by mileage),
  `test/integration/maintenance.e2e-spec.ts` (5: version check, bookkeeping leaves the version, cross-company scan,
  service center scoping), unit specs for both services and the check (20).
  Postman: `Service Centers` folder added (6 requests, `:id` path variables); the 5 maintenance requests match.

## Communication: chat and the realtime gateway (2026-12-08)

- Routes: the 5 chat rows in `inventory.md` (`communication/chat`), and the Socket.IO server
  (`communication/realtime/realtime.gateway.ts`) with the legacy events, rooms, acks and error messages. The adapter
  (`SocketIoAdapter`, set in `configureApp`) keeps the legacy CORS origins, ping timings and connection state recovery
  (with the authentication middleware re-run).
- Authentication: the handshake needs a valid token of a company user; then every socket message goes through the
  global `@nestjs/authentication` and `@nestjs/authorization` guards (`@Can(RolesPolicy, 'staffOrDriver')` on the
  gateway), so the user is loaded again for each message. `SocketErrorFilter` answers failures as `socketError` and
  closes the socket on 401; `reauthenticateAll()` re-checks listening sockets every 60 s.
- Delivery: `chat.message.created` (raised by `ChatService.send`, REST or socket) sends `newMessage` to each member's
  `user_<id>` room and notifies members with no socket on this instance; `notification.created` sends
  `newNotification` to each recipient's `user_<id>` room. Both events are in-process (not durable).
- Changes from the legacy behaviour: `equivalence.md` §Behaviour changes (presence and typing isolation, seen scope,
  presence `companyId`, revocation, REST delivery).
- Automated: `test/contract/chat.e2e-spec.ts` (13, a real Socket.IO client against the app on a free port: handshake
  refusals, presence to the company only, strangers and other companies kept out, delivery and acks, rate limit,
  offline notification, typing and seen inside a joined room, notification delivery, revocation),
  `test/integration/chat.e2e-spec.ts` (3: 20 concurrent sends numbered 1..20, seen scope, presence scope), unit specs
  for the service and the socket state (19). A mutation check (typing allowed outside the room) failed the e2e test as
  expected.
- Global throttler: `ThrottlerGuard` as `APP_GUARD` also ran on socket messages and failed those without a payload
  (it reads the payload as the HTTP response); found by `test/contract/realtime-throttle.e2e-spec.ts`, which runs a
  socket with the throttler on. `HttpThrottlerGuard` (`shared/rate-limit`) skips non-HTTP contexts, as the throttler
  README prescribes for WebSockets; socket messages keep the gateway's own limiter.
- Postman: the 5 chat requests now use `:conversationId` and `{{chatUserId}}` instead of fixed ids.
- Not verified: delivery across several instances (no Redis adapter, as before) and with the real mobile and dashboard
  clients.

## Scheduled jobs and notification retention (2026-12-08)

- Legacy `utils/cronJob.js` had three jobs: the 10:00 maintenance and time-off reminders (ported with their modules)
  and the Monday 16:00 log-file cleanup (dropped: logs go to stdout). New: the nightly notification retention purge
  (`audit-status.md` §4), enabled with the 90-day period you confirmed.
- All jobs use `@nestjs/schedule` `@Cron` with `@nestjs/locks` `@OnOneInstance` (Redis lock) and
  `@WithoutOverlapping`, so a deployment with several instances runs each job once.
- Automated: unit spec for the batch loop and the period; `test/integration/notification-retention.e2e-spec.ts` (oldest
  first, one batch per call, nothing at or after the cutoff, index present); in
  `test/contract/notifications.e2e-spec.ts` the cron entry point runs through its lock against 2 old notifications of
  two companies and 1 recent one, and the scheduler is checked to hold exactly the three jobs at their times.

## Correlation IDs (2026-12-08)

- Reuses NestJS Observe's trace ID instead of a second ID: `requestIdMiddleware` answers with
  `TracerService.currentTraceId()`, or, when Observe has not opened the trace yet, validates the incoming
  `x-request-id` with Observe's own `REQUEST_ID_PATTERN` (else a new UUID) and writes it back on the request, which
  Observe then adopts. Middleware, not an interceptor, so 401, 403, 429 and 404 responses carry it (nestjs-feature
  skill, request IDs).
- Automated: `test/contract/request-id.e2e-spec.ts` (5: header equals the trace ID in the handler, incoming id kept,
  malformed id replaced, 25 concurrent requests kept apart, refused and unknown routes, CORS exposure) and a unit spec
  for the three branches.

## Observe link (2026-12-08)

- Start scripts load `.env` before AppModule is imported (`nest start --env-file .env`; production
  `node --env-file-if-exists=.env dist/main`, so a container that gets its variables from the environment still starts
  without the file). Variables already set in the environment win over the file, as with `@nestjs/config`.
- `ObserveModule.forRoot()` no longer passes `appKey`/`appSecret`: Observe falls back to `OBSERVE_APP_KEY` and
  `OBSERVE_APP_SECRET` itself (its documented pattern), read at import time.
- Local check: build run with `MONGODB_URI`/`REDIS_URL` pointed at the disposable containers; the agent reported the
  first batch accepted. Dashboard confirmation pending.

## Docker, README and Postman (2026-12-08)

- `Dockerfile`: two stages on `node:26-alpine` (the CI Node version); `npm ci`, build, `npm prune --omit=dev`; the
  runtime image holds `package.json`, production `node_modules` and `dist`, runs as `node`, `NODE_ENV=production`,
  health check on `/health`. `compose.yaml`: the API with a single-node MongoDB 8 replica set (initiated by its health
  check) and Redis 7; the API reads `.env` (or `APP_ENV_FILE`) but its MongoDB and Redis addresses always come from
  compose, so a compose run never reaches the database configured in `.env`.
- Verified: image built; the stack came up healthy in production mode with a throwaway env file; `/ready` reported
  MongoDB and Redis up; a sign-in attempt answered 401; the process runs as uid 1000 (`node`); no dev dependency in
  the image; `docker stop` gave SIGTERM, the 2 s drain and exit code 0. Image size 674 MB, mostly `googleapis` and
  `firebase-admin`. The stack, its volumes and the image were removed afterwards.
- README: setup, scripts, tests, Docker, layout, scheduled jobs, Socket.IO events, health and request IDs, Postman;
  `signUp` documented as disabled; `GET /service-centers/stats` added. Every route table entry checked against the
  routes the app maps at startup (92), none missing except `GET /` (welcome message).
- Postman: every mapped route present except `GET /` (checked against the same list). Added Companies (6) and
  Health (2); the 29 hard-coded ObjectIds in URLs became path variables, those in bodies collection variables
  (`truckId`, `truckId2`, `truckId3`, `userId`, `driverId`); `MainHost` defaults to `http://localhost:3000`; trailing
  slashes removed. Requests were not run from Postman.
