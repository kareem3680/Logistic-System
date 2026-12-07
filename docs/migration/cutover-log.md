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
