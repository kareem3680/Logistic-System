# Express → NestJS equivalence and decisions

How each Express mechanism is expressed in the NestJS application, the decisions taken for the port with the
documentation they rest on, and every deviation from `init-str.yml` or from the migration brief.

Installed versions (from `package-lock.json`): Node 26.14, TypeScript 6.0, `@nestjs/core` 12.6.3,
`@nestjs/mongoose` 12.0.2 with `mongoose` 8.24, `@nestjs/config` 12.1, `zod` 4.6, `@nestjs/jwt` 12.0,
`@nestjs/authentication` 1.0, `@nestjs/authorization` 1.0, `@nestjs/throttler` 6.8, `@nestjs/terminus` 12.2,
`@nestjs/schedule` 12.0, `@nestjs/locks` 1.0, `@nestjs/mail` 1.0, `@nestjs/websockets` 12.6,
`@nestjs/event-emitter` 12.0, `@nestjs/observe` 0.3, Vitest 4.1, oxlint 1.97.

## Mechanism map

| Express | NestJS | Where |
| --- | --- | --- |
| `protect` (JWT check, user reload, password-change and company checks) | `@nestjs/authentication` global guard with `JwtAuthProvider` (an `AuthenticationProvider`) | `modules/identity/auth/strategies/jwt-auth.provider.ts` |
| `allowedTo(...roles)` | `@Can(RolesPolicy, '<ability>')` from `@nestjs/authorization`; deny by default | `modules/identity/auth/policies/roles.policy.ts` |
| Public routes (no `protect`) | `@Public()` | controllers |
| `req.user` | `@CurrentUser()` (`AuthUser`) | controllers |
| `setCompany` / `req.companyId` | the caller's `companyId` from `AuthUser`, passed to services; `TenantService` | `shared/tenant` |
| express-validator chains + `validatorMiddleware` | Zod schemas with `StandardSchemaValidationPipe` (`@Body({ schema })`), errors in the legacy `{ errors: [...] }` shape | `common/pipes/validation.pipe.ts`, `*/dto/*.dto.ts` |
| `errorMiddleware` (`globalError`) and `ApiError` | Nest exceptions + one global `HttpExceptionFilter` keeping `{ status, message }` | `common/filters/http-exception.filter.ts` |
| `next(err)` / `asyncHandler` | thrown `HttpException`s from async services | services |
| `express-rate-limit` | `@nestjs/throttler` global guard; tracker per user or IP | `shared/rate-limit` |
| `cors(...)` | `app.enableCors` with an origin list | `app.setup.ts` |
| `helmet`, `compression`, `hpp` | `helmet`, `compression` in `configureApp`; instead of `hpp`, the list helpers take the first value of a repeated query parameter | `app.setup.ts`, `common/utils/api-features.util.ts` |
| `express.json({ limit })` | `app.useBodyParser('json', { limit: '350kb' })` | `app.setup.ts` |
| `morgan` + winston file logs | `ConsoleLogger` (JSON in production, secrets redacted) to stdout; traces, errors and logs to NestJS Observe | `main.ts`, `observe.ts` |
| `mongoose.connect` | `MongooseModule.forRootAsync`; models registered once with `forFeatureAsync` | `shared/database` |
| `mongoose-sequence` plugin | applied once per schema in `forFeatureAsync` factories, same counters and start values | `shared/database/database.module.ts` |
| `utils/cache.js` (Redis) | `CacheService` (`wrap`, `invalidate`), keys `<env>:<namespace>:<companyId>:<key>` | `shared/cache` |
| `utils/sendEmail.js` (Brevo via axios) | `@nestjs/mail` `Mailer` with `BrevoMailTransport`; SMTP and log transports also available | `shared/email` |
| `utils/apiFeatures.js` | `buildListQuery` / `findPaginated` with an allowlist of filterable fields per list | `common/utils/api-features.util.ts` |
| `utils/sanitizeData.js` | response mappers (`toUserResponse`, `toCompanyResponse`, ...) built on `compact()` | `*/dto/*-response.dto.ts` |
| `node-cron` | `@nestjs/schedule` `@Cron` + `@OnOneInstance` (`@nestjs/locks`) | `*-reminders.service.ts`, `notification-retention.service.ts` |
| `socket.io` server in `io/` | `@nestjs/websockets` gateways on `@nestjs/platform-socket.io` | `communication/realtime` |
| Callbacks / promise chains | typed async/await | everywhere |

## Decisions and the documentation behind them

| Feature | Docs consulted | Choice | Notes |
| --- | --- | --- | --- |
| Database | docs.nestjs.com/data/mongodb | `@nestjs/mongoose`, keep MongoDB and the existing data | Confirmed by the user (2026-12-07). The brief's addendum mentioned TypeORM + PostgreSQL; not applied. |
| Configuration | docs.nestjs.com/application/configuration | `ConfigModule.forRoot({ validate })` with a Zod schema | Zod is already the validation library, so no Joi. Legacy variable names are mapped before validation. |
| Validation | docs.nestjs.com/application/validation | Zod via `StandardSchemaValidationPipe` | **Deviation from the brief** (which says class-validator): the docs present Standard Schema and class-validator as equal options; one style for the whole app, chosen before the brief arrived and kept to avoid two styles. |
| Authentication | docs.nestjs.com/security/authentication | `@nestjs/authentication` with a custom `AuthenticationProvider` over `@nestjs/jwt` | The token format and secret are fixed by existing clients, which is the case the docs route to a custom provider. No refresh tokens or sessions (the legacy API had none). |
| Authorization | docs.nestjs.com/security/authorization | `@nestjs/authorization` policies | One `RolesPolicy` with named abilities replacing each `allowedTo(...)` list. |
| Rate limiting | docs.nestjs.com/security/rate-limiting | `@nestjs/throttler` global guard | Stricter limits on sign-in and password reset routes. |
| Health | docs.nestjs.com/reliability/terminus | `@nestjs/terminus`: `/health` liveness, `/ready` Mongo (+ Redis when configured) | New endpoints, outside `/api/v1`. |
| Locks for scheduled jobs | docs.nestjs.com/reliability/locks | `@nestjs/locks` with a Redis `LockStore` | In-memory store when Redis is absent (single instance, as the legacy app ran). |
| Email | docs.nestjs.com/application/mail | `@nestjs/mail` with a custom `MailTransport` for Brevo | The package has no Brevo transport; `MailTransport` is its documented extension point. Keeps the HTTP API the deployment relies on. |
| Scheduling | docs.nestjs.com/application/task-scheduling | `@nestjs/schedule` | Three daily jobs, each on one instance (`@OnOneInstance`) and never overlapping (`@WithoutOverlapping`). |
| Real-time | docs.nestjs.com/websockets/gateways | `@nestjs/websockets` + Socket.IO adapter | One gateway; global guards authenticate each message; single instance (backlog 5). |
| Events | docs.nestjs.com/application/events | `@nestjs/event-emitter` | in-process only, as the legacy code |
| Transactions | docs.nestjs.com/techniques/mongodb (connection injection) + Mongoose `Connection.transaction` | `TransactionService` in `shared/database` | Load creation and status changes claim/release the driver and truck in one transaction, as the legacy `withTransaction` did. Uploads run before the transaction (Mongoose may retry its callback). |
| Push notifications | AGENTS.md first-party list (no push package) | `firebase-admin` ^13 behind `PushService` (`shared/push`) | No NestJS package for FCM; the legacy major is kept. Its transitive advisories (uuid, retry-request via google-gax) clear only with firebase-admin 14 (major): see the upgrade plan. |
| Notification socket delivery | docs.nestjs.com/application/events | `NotificationsService` emits `notification.created` (company, recipient ids, payload); the Socket.IO gateway emits it to `user_<id>` rooms | Keeps notifications independent of the gateway. Until the gateway lands, `/notifications/send` stores and pushes but does not reach sockets. |
| Observability | docs.nestjs.com (Observe) | `@nestjs/observe`, already in the scaffold | |
| Tests | docs.nestjs.com/fundamentals/testing | Vitest (the scaffold's runner) | |
| File storage | docs.nestjs.com/application/file-storage | **Not** `@nestjs/storage`: `GoogleDriveService` over `googleapis` (^164, the major the legacy app used) | Exception to the NestJS-first rule: driver and load PDFs live in Google Drive and clients store the Drive view/download links; `@nestjs/storage` documents local, S3-compatible and in-memory disks only (checked 2026-12-07). Unconfigured Drive answers 503. |
| Uploads | docs.nestjs.com/techniques/file-upload | `FileFieldsInterceptor` (platform-express, multer) subclassed as `PdfUploadInterceptor` | Same fields, limits and messages as the legacy multer setup: `documents`/`documentsForDriver`, 2 files each, 5 MB, PDF only. |

## Deviations from `init-str.yml` and the brief

- **Repositories.** Every Mongoose call is in a repository class (`<feature>/repository/*.repository.ts`), as the
  brief requires. Repositories of one domain are provided by one module (`IdentityRepositoriesModule`,
  `FleetRepositoriesModule`) instead of each feature module, because the features of a domain need each other's
  data (users ↔ companies) and per-feature modules would import each other.
- **Models registered once.** All schemas are registered in the global `DatabaseModule`, not in each feature
  module with `MongooseModule.forFeature`: `mongoose-sequence` must be applied exactly once per schema.
- **Schemas** live in `modules/<domain>/entities/*.schema.ts` (one folder per domain), not per feature, because
  several features share a model (users, loads).
- **No `guards/` or `strategies/` folders per feature**: the guards are the packages' global guards; the one
  authentication provider is in `identity/auth/strategies`.
- **ESLint**: the project lints with oxlint (`npm run lint`), which runs `typescript/no-explicit-any` as an error;
  ESLint was not added alongside it.
- **Feature flags per module**: not used. The legacy app cannot run from this tree (its dependencies were removed
  by the scaffold commit), so there is no second stack to switch traffic between. A module is cut over when its
  routes pass the contract checks; see `cutover-log.md`.
- **`src/legacy/`** held the Express sources; the cleanup commit after `af216c6` removed them (`git show af216c6:src/legacy/<path>`).

## Behaviour changes (security fixes)

Each is a deliberate change from the legacy behaviour; clients may notice them.

| Change | Before | After | Reason |
| --- | --- | --- | --- |
| Product name | "Styles Dispatch Management" / "Styles Dispatch" in the welcome route, email subjects and bodies, the default mail sender name, the README, the Postman collection and the package name | "Logistics System" (`logistics-system-back-end`) | renamed by the project owner (2026-12-08). A deployment that sets `EMAIL_BRAND_NAME` explicitly keeps its own sender name. |
| Response and error messages | many began with an emoji (a stop sign, a no-entry sign or a rocket before the text) | the same text without the emoji (`Driver not found`) | requested by the project owner (2026-12-08); clients matching messages by exact text must drop the emoji |
| `POST /auth/signUp` | created a user from the raw body (any role, any company) | 403 | privilege escalation |
| `POST /forgetPassword/verifyResetCode` | `{ resetCode }` | `{ email, resetCode }` | the code was matched against every account |
| Reset codes | `Math.random`, unsalted SHA-256, unlimited guesses (cooldown and hourly cap already present) | `crypto.randomInt`, keyed HMAC, 5 wrong guesses spend the code; cooldown and hourly cap kept | brute force |
| Login, reset answers | revealed unknown or deactivated accounts | generic answers; deactivated only after a correct password | account enumeration |
| Deactivated user with a valid token | 403 | 401 | `@nestjs/authentication` answers 401 for any rejected credential |
| List filters | any query field became a Mongo filter, including `companyId` | allowlisted fields; the tenant scope cannot be overridden | cross-tenant read |
| `keyword` search | raw regex | escaped | ReDoS |
| Unknown 5xx errors | error message returned | generic message, logged | information leak |
| Input sanitising | DOMPurify rewrote request bodies | strict validation + output encoding | DOMPurify on input changed stored data |
| `limit` | unbounded | capped at 500 | resource exhaustion |
| Admin user creation | body spread into the user | only the listed fields; company from the caller | mass assignment |
| bcrypt cost | 8 | 12, upgraded at sign-in | |
| `GET /job-applications`, `PATCH /job-applications/status/:id` | any company admin | super-admin only | applications have no company: every company's admin could read every applicant's personal data. Kept (decision, 2026-12-07); `companyId` on applications is task 1 in `backlog.md`. |
| `POST /job-applications` | global limiter only | also 5 requests/min per client | public route that sends an email to the address given |
| Update bodies (drivers, trucks, customers, palettes) | generic `updateService` spread the body, minus `password`/`role`/`companyId` | only the validated fields | mass assignment (`createdBy`, sequence ids, ...) |
| Truck `type` | validator accepted flatbed/box/tanker; the model rejected them later | validator matches the model (van, reefer) | the same request was refused either way, now with a validation error |
| Truck `assignedDriver` in responses | `{}` when the reference was not populated | field omitted | the empty object carried nothing |
| 5xx `HttpException`s (e.g. 503 storage not configured) | — | their message is shown; unexpected errors stay masked | messages thrown on purpose are client-safe |
| Summary repair/insurance rates | read `settings` by key from **any** company | the caller's company only | cross-tenant read: another company's rates changed this company's costs |
| `GET /comments/:loadId` as a driver | any load of the company | only loads assigned to the driver (as adding a comment already required) | drivers read other drivers' loads |
| Editing or deleting a comment | any role, any comment of the company | drivers: their own comments on their loads; staff: any comment of the company | drivers changed dispatchers' notes |
| `PATCH /loads/update/:id` body | every field not explicitly refused was assigned (`companyId`, `createdBy`, `comments`, `documents`, ...) | only the listed load fields; `documents` only grow by upload | mass assignment, moving a load to another company, forged document links |
| PDF uploads | the declared type and the `.pdf` extension were enough | the content must also start with `%PDF-`; otherwise 400 "Only PDF files are allowed. \"<name>\" is not a PDF." | any file renamed to `.pdf` was stored and shared by a public Drive link |
| `POST /driver-dashboard/driver-load/add-documents/:id` | always 400 "Please upload at least one document": `upload.fields` gives `req.files` as an object, so `req.files.length` was undefined; any later failure, a notification included, became a 500 | PDFs in `documents` or `documentsForDriver` are appended to the load's `documentsForDriver`; storage errors keep their status (503 unconfigured, 500 upload failure); a failed notification does not fail the upload | bug: drivers could not upload |
| `POST /driver-dashboard/save-fcm-token` | `$addToSet` on the caller; the token stayed on every account that had registered it; no limit | the token is removed from any other account, then added to the caller's; the 10 newest tokens are kept | a shared or handed-over device kept receiving the previous user's notifications |
| `GET /driver-dashboard/pay-check` | driver found by user only, loads by driver id | both scoped to the caller's company | defence in depth |
| `DELETE /drivers/:id`, `DELETE /trucks/:id` | deleted even when loads referenced them (their loads then showed no driver or truck) | 409 `This driver is used by N loads and cannot be deleted. Set its status to 'inactive' instead.` (same for trucks); unreferenced ones are deleted as before | user decision 2026-12-08 |
| `POST`/`PATCH /maintenances` | the body was spread into the document: any field, `companyId` and `createdBy` included, could be set | only the documented fields are accepted | mass assignment |
| `PATCH /maintenances/:id` | read, then save: an edit made in between, or the daily check, was overwritten | written only if the record still has the version it was read at, else 409 `This maintenance was changed by someone else. Reload it and try again.`; the daily check updates single entries and never bumps the version | lost updates |
| Maintenance `lastDoneMile: 0` | treated as missing: no due mileage was computed | 0 is a valid reading | bug |
| Maintenance due dates | `setDate(+intervalDays)` in server local time | `intervalDays` x 24 h in UTC | an hour off across daylight-saving changes |
| Maintenance update notifications | sent per truck before the save, also when the save then failed | sent after the save | notices for changes that were not stored |
| Maintenance 10:00 check | ran on every instance; saved the whole document per maintenance; one failure stopped the job | one instance (`@OnOneInstance`); per-entry updates after each notice is sent; a failed notice is retried next run; streamed in batches | duplicates, lost edits |
| `GET /service-centers`, `GET /service-centers/:id` | any signed-in user, super-admin included (saw every company) | admin, employee and driver of the company | cross-company read |
| `PATCH /driver-dashboard/time-off/status/:id` and `/cancel/:id` | read, then save: a cancel and a decision arriving together could approve a cancelled request | conditional atomic updates (decision only while not cancelled, cancel only while pending, by the owning driver) | race |
| Time-off status and cancel responses | status: `approvedBy`/`rejectedBy` came out as "undefined" (unpopulated); cancel returned the raw document (`companyId`, `__v`) | the sanitized, populated request, as the lists return it | bug, internal fields |
| Time-off 10:00 reminder | ran on every instance; compared server-local midnights; scanned every approved request not yet ended | runs on one instance (`@OnOneInstance`); compares UTC days; reads only requests ending today or tomorrow; one failed notification no longer stops the rest | duplicates across instances, one failure aborted the job |
| Time-off notifications | a notification failure failed the request after the change was saved | logged; the request succeeds | the change was stored anyway |
| Load, comment and status responses | built from the unpopulated document (driver and truck names came out as "undefined") | populated, as the list returns them | bug |
| Comment notifications | a notification failure failed the request after the comment was saved | logged; the request succeeds | the comment was stored anyway |
| Notification read state | one shared `status`: the first recipient to read it marked it read for everyone addressed (role notifications) | per-reader `readBy`; documents already marked `read` stay read for all | one user's action changed what others saw |
| Notification `from` | `POST /notifications` took `from` from the body | always the caller | forged sender |
| `POST /notifications/send` with a `toUser` outside the company | stored, silently not delivered | 404, as `POST /notifications` already answered | consistent recipient check |
| `toRole` | any strings | `admin`, `employee`, `driver` | a role nobody has stored an unreachable notification |
| Notification responses after create/mark | `from` and `toUser` came out as the string "undefined" (unpopulated) | populated names, as the list returns them | bug |
| Push to a user both addressed and in an addressed role | sent twice | once per token | duplicates |
| FCM failures | every failed token was removed, transient errors included | only tokens FCM reports as unregistered or invalid are removed | an FCM outage wiped every token |
| Notifications | added indexes `{ companyId, createdAt }` (lists) and `{ createdAt: 1 }` (retention purge) | | retention job and lists |
| Notification retention | notifications were kept forever | deleted after `NOTIFICATION_RETENTION_DAYS` (90), nightly at 03:00 | decided 2026-12-07/08 (audit item 4) |
| Drivers, users, customers, trucks, loads | added indexes `{ companyId, createdAt: -1 }` on each; drivers `{ user, companyId }`; users `{ companyId, role }` (additive, built by Mongoose at startup; nothing dropped) | | query-plan audit 2026-12-08: company lists, driver-of-user and notification recipients were collection scans; the reversed loads index `{ createdAt, companyId }` is kept until it is reviewed with backlog task 2 |
| `userOnline` / `userOffline` | broadcast to every connected socket, all companies included | sent to the user's company room (`company_<companyId>`) only | cross-company leak |
| `typing` / `stopTyping` | relayed to any `conversation_<id>` room the sender named, member or not | relayed only from a socket that joined the room (which only a member can) | cross-conversation leak |
| Socket `markSeen` / `PUT /chat/messages/seen/:id` with `messageId` | the message was looked up in the whole company, so an id from another conversation limited this one | looked up in this conversation only; an unknown id marks all, as before | wrong scope |
| Presence records | upserted without `companyId` (the schema requires it) | written with the user's company; read within it | invalid records, unscoped reads |
| Socket after revocation | kept its user until it disconnected | every message goes through the global authentication and authorization guards; a listening socket is re-checked every 60 s; on 401 the server sends `socketError` and closes it (an expired access token closes it too) | deactivated users kept receiving |
| Socket handshake of a super-admin | accepted, then closed without a reason | refused with `Authentication failed` | |
| Messages sent with `POST /chat/messages/:id` | stored only: no `newMessage` to sockets, no notification for offline members | delivered like socket messages (event `chat.message.created`) | REST and socket senders behaved differently |
| Message sequence numbers | taken from the conversation after a membership read (a per-process queue serialized each conversation) | taken in the same atomic write that checks membership; no queue | race across instances |
| Socket error acks | `markSeen` validation and membership failures sent no ack | they ack `{ success: false, error }` as `sendMessage` does | clients waited for a timeout |
| Response headers | no request ID | `X-Request-Id` on every response (the trace ID of the request's logs; a well-formed incoming one is kept); CORS exposes it | correlation |
| Socket rate limits | per-socket message limiter only | same limiter; the HTTP throttler (`HttpThrottlerGuard`) is not applied to socket messages | the global guard failed socket messages |
| Message responses | `sender` was `{ id }` (unpopulated) | `{ id, name }` | |
| `POST /chat/messages/:id` text | no length check (a long text failed in Mongoose with 400) | 400 `Message too long (max 10,000 characters)` | |

## Known limitations kept from the legacy schema

Not changed during the port, to avoid a live index migration (decision, 2026-12-07); tracked as task 2 in
`backlog.md`:

- `trucks.plateNumber`, `customers.email`, `drivers.email` and `drivers.licenseNumber` are unique across **all**
  companies. A company creating a value another company already uses gets 409 (the body reveals nothing else;
  `test/isolation/fleet-crm.e2e-spec.ts`). Per-company uniqueness would need `{ field, companyId }` indexes.
- `drivers.email` is `unique` without `sparse`, so only one driver in the whole database can have no email.
- `loads.loadId` has a global unique index besides `{ loadId, companyId }`: two companies cannot use the same load
  number (409).
- Truck summaries filter loads by `createdAt` between `new Date(from)` and `new Date(to)` (midnight, so the `to` day
  is excluded when only a date is given); the driver summary uses `deliveredAt` over whole UTC days. Kept as the
  legacy reports computed them.
- Socket.IO runs without a Redis adapter, as before: emits and the online check reach the sockets of the same
  instance only. Several instances need `@socket.io/redis-adapter` (a new dependency, not added) and sticky sessions.
- `GET /chat/messages/:id` returns the whole conversation, unpaginated, as the legacy route did.
- Activating a palette switches the others off in a separate write (as the legacy code did); two concurrent
  activations in one company can leave two active palettes. MongoDB transactions would need a replica set in
  every environment.
