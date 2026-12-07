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
| `node-cron` | `@nestjs/schedule` `@Cron` + `@OnOneInstance` (`@nestjs/locks`) | planned |
| `socket.io` server in `io/` | `@nestjs/websockets` gateways on `@nestjs/platform-socket.io` | planned |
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
| Scheduling | docs.nestjs.com/application/task-scheduling | `@nestjs/schedule` | planned |
| Real-time | docs.nestjs.com/websockets/gateways | `@nestjs/websockets` + Socket.IO adapter | planned |
| Events | docs.nestjs.com/application/events | `@nestjs/event-emitter` | in-process only, as the legacy code |
| Observability | docs.nestjs.com (Observe) | `@nestjs/observe`, already in the scaffold | |
| Tests | docs.nestjs.com/fundamentals/testing | Vitest (the scaffold's runner) | |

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
- **`src/legacy/`** holds the Express sources until the final cleanup commit removes them.

## Behaviour changes (security fixes)

Each is a deliberate change from the legacy behaviour; clients may notice them.

| Change | Before | After | Reason |
| --- | --- | --- | --- |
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
| Notifications | added index `{ companyId, createdAt }` | | retention job and lists |
