# Cutover log

One entry per module moved from the Express app (`src/legacy/`) to NestJS. A module is cut over when its
routes answer as the legacy routes did (paths, methods, status codes, body shapes, messages), apart from the
changes listed in `equivalence.md`, and its tenant isolation is checked.

There is no runtime switch between the two stacks: the legacy app can't run from this tree (see
`equivalence.md`), so the NestJS module replaces the legacy one when it lands. The legacy code stays in
`src/legacy/` for reference until every module is cut over.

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
