# Dependency audit

`npm audit --omit=dev` on 2026-12-07 (npm 11, lockfile at commit `04637ee`): **13 moderate**, 0 high, 0 critical.
All are transitive except `firebase-admin`, which is reported because of its dependencies. None was fixed during
the port (decision, 2026-12-07): the fixes are scheduled as separate post-migration tasks (see `backlog.md`).

| Package | Path | Severity | Advisory | Planned fix |
| --- | --- | --- | --- | --- |
| uuid 9.0.1 | firebase-admin → @google-cloud/firestore → google-gax; firebase-admin → @google-cloud/storage (→ gaxios, teeny-request) | moderate | GHSA-w5hq-g745-h8pq (buffer bounds check in v3/v5/v6 when `buf` is given) | firebase-admin 14 (major) |
| teeny-request 9.0.0 | firebase-admin → @google-cloud/storage | moderate | via uuid | firebase-admin 14 (major) |
| retry-request | firebase-admin → @google-cloud/storage | moderate | via teeny-request | firebase-admin 14 (major) |
| google-gax 4.6.1 | firebase-admin → @google-cloud/firestore | moderate | via uuid, retry-request | firebase-admin 14 (major) |
| @google-cloud/firestore 7.11.6 | firebase-admin | moderate | via google-gax | firebase-admin 14 (major) |
| @google-cloud/storage 7.22.0 | firebase-admin | moderate | via retry-request, teeny-request | firebase-admin 14 (major) |
| firebase-admin 13.10.0 | direct | moderate | via @google-cloud/firestore, @google-cloud/storage | firebase-admin 14 (major) |
| gaxios 6.7.1 / 7.1.3 | firebase-admin → @google-cloud/storage, google-gax; googleapis → googleapis-common | moderate | via uuid, rimraf | `npm audit fix` (semver-compatible) for the googleapis path; firebase-admin 14 for the others |
| gcp-metadata | googleapis → googleapis-common | moderate | via gaxios | `npm audit fix` (semver-compatible) |
| googleapis-common 8.0.3 | googleapis 164 | moderate | via gaxios | `npm audit fix` (semver-compatible) |
| rimraf 5.0.10 | googleapis → googleapis-common → gaxios | moderate | via glob | `npm audit fix` (semver-compatible) |
| glob | googleapis → … → rimraf | moderate | GHSA-3g3m-2fjr-6pw4, GHSA-c6wh-w8c3-cv3g | `npm audit fix` (semver-compatible) |
| minimatch | googleapis → … → glob | moderate | GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4 | `npm audit fix` (semver-compatible) |

## Exposure

- **uuid**: the advisory needs the `buf` argument of `v3`/`v5`/`v6`; the app never calls uuid itself, and the
  Google client libraries use `v4`. Not exploitable from requests.
- **glob, minimatch, rimraf**: reached only through gaxios's cleanup code, with paths the library builds itself; no
  user input reaches them.

## Notes

- `npm install` blocks two install scripts (`@firebase/util`, `protobufjs`: a build-time config writer and a version
  check). Neither is needed at run time; leave them unapproved unless a build needs them.
- Audit scope: production dependencies only. A clean audit would not prove the dependencies are free of
  vulnerabilities; it only covers advisories npm knows.

## Development dependencies (2026-12-08)

- `socket.io-client` 4.8.4 (dev, for the Socket.IO e2e tests). Its `engine.io-client` 6.6.8, the latest, pins
  `ws ~8.21.0`, which has GHSA-37g9-w4hg-h9qr (high: memory exhaustion through automatic pong replies, client side).
  `package.json` `overrides` raise that one `ws` to `^8.23.1` (same major, the version the server's `socket.io`
  already uses); the e2e suite passes with it. Remove the override once `engine.io-client` allows `ws` 8.23.
- `npm audit` over all dependencies: 19 (3 low, 14 moderate, 2 high). The two high are dev tooling, not shipped:
  `tmp` 0.0.33 and `undici` 6.20.1, both under `@nestjs/mau` (pulled in by `@nestjs/cli`). The production audit is
  unchanged: 13 moderate.
