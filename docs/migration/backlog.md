# Post-migration backlog

Decided on 2026-12-07; none of these is done during the port.

| # | Task | Why it waits |
| --- | --- | --- |
| 1 | **Job applications per company.** Add `companyId` to job applications (and a way to choose the company when applying), then let company admins list and review their own applications. Until then, listing and reviewing stay super-admin only; do not widen access before the schema supports it. | Needs a schema change and a product decision on how an applicant picks a company. |
| 2 | **Review uniqueness constraints.** Convert to per-company uniqueness where the business requires it (`trucks.plateNumber`, `customers.email`, `drivers.email`, `drivers.licenseNumber`, `loads.loadId`), and allow multiple drivers without an email with a partial unique index (`{ email: 1 }`, `partialFilterExpression: { email: { $type: 'string' } }`). | Live index migration: drop/create indexes on production data, check for existing duplicates first. |
| 3 | **Upgrade firebase-admin to 14.** Clears 7 of the 13 moderate findings in `dependency-audit.md`; test push end to end after it. | Major upgrade, separate from the port. |
| 4 | **Semver-compatible audit fixes.** `npm audit fix` (no `--force`) for the googleapis → gaxios → rimraf/glob/minimatch chain; rerun the test suites. | Lockfile change kept out of the port commits. |
| 5 | **Add `@socket.io/redis-adapter` + sticky sessions for multi-server deployment.** Today socket emits and the online check reach the sockets of one instance only (as in the legacy app). Decided 2026-12-08. | New dependency plus load-balancer configuration; only needed once the deployment runs several instances. |
| 6 | **Paginate `GET /chat/messages/:id`.** It returns the whole conversation, as the legacy route did. Decided 2026-12-08. | Changes the response shape that the clients read; not during the port. |
| 7 | **Remove the `ws` override for `engine.io-client`** in `package.json` once `engine.io-client` allows `ws` 8.23 (`dependency-audit.md`). | Waits on an upstream release. |
| 8 | **Idempotency keys** with `@nestjs/idempotency` on `POST /notifications/send` and the driver-portal time-off create (`audit-status.md` item 3). | New dependency; optional header, so no contract change. |
| 9 | **Dependency pass.** Patches (`@nestjs/terminus` 12.2.1, `helmet` 8.3.1, `vite` 8.4.2, `mongoose` 8.24.13); `@types/node` 26 to match the runtime; declare `engines.node`; majors each on their own (`mongoose` 9, `redis` 6, `googleapis` 191, `typescript` 7, `vitest` 5). | No upgrades during the port. |
| 10 | **Observe telemetry verification** (dashboard, jobs, errors, release comparison). Closed by decision for the migration on 2026-12-08. | Owner handles Observe separately. |
| 11 | **E2E suite at default parallelism.** Verified only with `--maxWorkers=4`; at full parallelism index builds on the local Docker MongoDB timed out. Deferred by the owner on 2026-12-08. | Owner handles it separately. |
