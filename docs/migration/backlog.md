# Post-migration backlog

Decided on 2026-12-07; none of these is done during the port.

| # | Task | Why it waits |
| --- | --- | --- |
| 1 | **Job applications per company.** Add `companyId` to job applications (and a way to choose the company when applying), then let company admins list and review their own applications. Until then, listing and reviewing stay super-admin only; do not widen access before the schema supports it. | Needs a schema change and a product decision on how an applicant picks a company. |
| 2 | **Review uniqueness constraints.** Convert to per-company uniqueness where the business requires it (`trucks.plateNumber`, `customers.email`, `drivers.email`, `drivers.licenseNumber`, `loads.loadId`), and allow multiple drivers without an email with a partial unique index (`{ email: 1 }`, `partialFilterExpression: { email: { $type: 'string' } }`). | Live index migration: drop/create indexes on production data, check for existing duplicates first. |
| 3 | **Upgrade firebase-admin to 14.** Clears 7 of the 13 moderate findings in `dependency-audit.md`; test push end to end after it. | Major upgrade, separate from the port. |
| 4 | **Semver-compatible audit fixes.** `npm audit fix` (no `--force`) for the googleapis → gaxios → rimraf/glob/minimatch chain; rerun the test suites. | Lockfile change kept out of the port commits. |
