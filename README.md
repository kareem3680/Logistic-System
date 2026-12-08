# Logistics System - Back-End API

## Overview

The API of the **Logistics System Platform**: drivers, trucks, loads, maintenance, customers, notifications and chat
for logistics companies. It is a **modular monolith** on NestJS 12 (TypeScript, ESM), with MongoDB through Mongoose,
Redis for caching and locks, and Socket.IO for real-time chat and notifications.

Every company's data is isolated: the company is taken from the signed-in user, never from the request.

## Requirements

- Node.js 26 and npm
- MongoDB 8 running as a **replica set** (the app uses transactions)
- Redis 7 (optional in development; caching and the scheduled-job locks use it when `REDIS_URL` is set)

## Getting started

```bash
npm ci
cp .env.example .env      # then fill in the values; see the comments in the file
npm run build
npm run seed              # creates the super admin from SUPER_ADMIN_* (once)
npm run start:dev         # watch mode, http://localhost:$PORT
```

| Script                                        | What it does                                                                |
| --------------------------------------------- | --------------------------------------------------------------------------- |
| `npm run start` / `start:dev` / `start:debug` | Compile and run (`.env` is loaded first)                                    |
| `npm run start:prod`                          | Run the build (`node dist/main`, `.env` loaded when present)                |
| `npm run seed`                                | Create the super admin                                                      |
| `npm run lint`                                | oxlint, type-aware                                                          |
| `npm test` / `npm run test:cov`               | Unit tests (Vitest) / with coverage thresholds                              |
| `npm run test:e2e`                            | Contract and integration tests against a real MongoDB replica set and Redis |

Variables already set in the environment win over `.env`. `.env.example` lists every setting; the app refuses to
start when a required one is missing or invalid.

## Tests

Unit tests sit beside the code (`*.spec.ts`). The e2e suites in `test/contract` (HTTP and Socket.IO contracts) and
`test/integration` (repositories and jobs) need a **disposable** MongoDB replica set and Redis; each test file uses
its own database and drops it afterwards. Never point them at a shared database.

```bash
docker run -d --name test-mongo -p 27027:27017 mongo:8 --replSet rs0 --bind_ip_all
docker exec test-mongo mongosh --quiet --eval "rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] })"
docker run -d --name test-redis -p 6390:6379 redis:7-alpine

TEST_MONGODB_URI='mongodb://localhost:27027/?directConnection=true' TEST_REDIS_URL='redis://localhost:6390' npm run test:e2e
```

## Docker

`Dockerfile` builds a production image (multi-stage, production dependencies only, runs as the `node` user, health
check on `/health`). `compose.yaml` runs it with a single-node MongoDB replica set and Redis:

```bash
docker compose up -d --build          # API on http://localhost:3000 (API_PORT to change)
docker compose exec api node dist/seed
```

The API container reads `.env` (or the file named by `APP_ENV_FILE`), but always uses the compose MongoDB and Redis.
The image sets `NODE_ENV=production`: mail then needs `BREVO_API_KEY` or `SMTP_URL`, and MongoDB TLS is on unless
`MONGODB_TLS=false`.

## Project layout

| Path                   | Contents                                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/modules/<domain>` | Feature modules: identity, fleet, crm, workspace, dispatch, driver-portal, communication. Each feature has its controller, service, repository, DTOs (Zod schemas) and tests |
| `src/shared`           | Infrastructure used by several features: database, cache, locks, email, push, storage, tenant, rate limiting                                                                 |
| `src/common`           | Cross-cutting HTTP pieces: validation pipe, exception filter, request-id middleware, shared schemas                                                                          |
| `src/config`           | Environment validation                                                                                                                                                       |
| `src/health`           | `/health` (liveness) and `/ready` (MongoDB and Redis)                                                                                                                        |
| `docs/migration`       | The Express to NestJS migration record: inventory, equivalence, audit status, backlog                                                                                        |

## Scheduled jobs

Each runs on one instance at a time (Redis lock), at server time:

| Job                      | When        | What                                                                           |
| ------------------------ | ----------- | ------------------------------------------------------------------------------ |
| `maintenance-reminders`  | 10:00 daily | Tells each company's admins about maintenance coming due or overdue            |
| `time-off-reminders`     | 10:00 daily | Tells each company's staff about approved time off ending today or tomorrow    |
| `notification-retention` | 03:00 daily | Deletes notifications older than `NOTIFICATION_RETENTION_DAYS` (90 by default) |

## Real-time (Socket.IO)

Connect to the API's origin with the JWT in `auth.token` (or an `Authorization: Bearer` header). Connections without a
valid token are refused, and a connection whose user is deactivated or deleted is closed within a minute.

| Client sends                                             | Server answers or broadcasts                                  |
| -------------------------------------------------------- | ------------------------------------------------------------- |
| `joinConversation`, `leaveConversation`                  | `conversationJoined`, `conversationLeft`                      |
| `sendMessage` (acknowledged with `success` and `tempId`) | `newMessage` to the conversation's members                    |
| `markSeen`                                               | `seenAcknowledged` to the caller, `seenUpdate` to the others  |
| `typing`, `stopTyping`                                   | `typing`, `stopTyping` to the conversation                    |
| `ping`                                                   | acknowledged with `{ message: 'pong', ... }`                  |
| -                                                        | `newNotification`, `userOnline`, `userOffline`, `socketError` |

## Health and request IDs

`GET /health` (liveness) and `GET /ready` (MongoDB and Redis reachable) are outside `/api/v1`, need no token and are
not rate limited. Every response carries `X-Request-Id`: the caller's own well-formed `X-Request-Id` when sent,
otherwise a generated one; log lines carry the same ID.

## Postman

`Logistic System.postman_collection.json` covers every route. Set `MainHost` (default `http://localhost:3000`) in an
environment; `logIn` stores the token as `JWT`. IDs are path variables or collection variables (`truckId`,
`driverId`, `userId`, `chatUserId`) to fill in from earlier responses.

---

# Common Features

All list endpoints support the following features:

| Feature         | Description                   | Example                            |
| --------------- | ----------------------------- | ---------------------------------- |
| Pagination      | Split results into pages      | `?page=2&limit=20`                 |
| Sorting         | Sort results by a field       | `?sort=-createdAt` or `?sort=name` |
| Field Selection | Return only specific fields   | `?fields=name,email,phone`         |
| Filtering       | Filter results by exact match | `?status=delivered&active=true`    |
| Range Filtering | Filter by numeric ranges      | `?pricePerMile[gte]=0.1`           |
| Date Range      | Filter by date interval       | `?from=2025-01-01&to=2025-12-31`   |
| Search          | Text search in string fields  | `?keyword=john`                    |

---

# Identity Module

| Endpoint                             | Method | Description              |
| ------------------------------------ | ------ | ------------------------ |
| `/api/v1/auth/signUp`                | POST   | Disabled: always 403     |
| `/api/v1/auth/logIn`                 | POST   | Login                    |
| `/api/v1/userDashboard/getMyData`    | GET    | Get current user data    |
| `/api/v1/userDashboard/updateMyData` | PATCH  | Update current user data |
| `/api/v1/updatePassword`             | PATCH  | Change password          |

---

# Forget Password Module

| Endpoint                                 | Method | Description                       |
| ---------------------------------------- | ------ | --------------------------------- |
| `/api/v1/forgetPassword/sendResetCode`   | POST   | Send reset code to email          |
| `/api/v1/forgetPassword/resendResetCode` | POST   | Resend reset code                 |
| `/api/v1/forgetPassword/verifyResetCode` | POST   | Verify reset code                 |
| `/api/v1/forgetPassword/resetPassword`   | PUT    | Reset password after verification |

---

# UI Settings Module

## Palette Endpoints

| Endpoint                           | Method | Description          |
| ---------------------------------- | ------ | -------------------- |
| `/api/v1/ui-settings/palette`      | GET    | Get all palettes     |
| `/api/v1/ui-settings/palette`      | POST   | Create a new palette |
| `/api/v1/ui-settings/palette/{id}` | GET    | Get specific palette |
| `/api/v1/ui-settings/palette/{id}` | PATCH  | Update palette       |
| `/api/v1/ui-settings/palette/{id}` | DELETE | Delete palette       |

---

# Chat Module

| Endpoint                                      | Method | Description                          |
| --------------------------------------------- | ------ | ------------------------------------ |
| `/api/v1/chat/conversations/start`            | POST   | Create or get conversation with user |
| `/api/v1/chat/conversations`                  | GET    | Get user conversations               |
| `/api/v1/chat/messages/{conversationId}`      | POST   | Add message to conversation          |
| `/api/v1/chat/messages/{conversationId}`      | GET    | Get conversation messages            |
| `/api/v1/chat/messages/seen/{conversationId}` | PUT    | Mark messages as seen                |

---

# Admin Dashboard Module

| Endpoint                                     | Method | Description       |
| -------------------------------------------- | ------ | ----------------- |
| `/api/v1/adminDashboard`                     | POST   | Create a new user |
| `/api/v1/adminDashboard`                     | GET    | Get all users     |
| `/api/v1/adminDashboard/{userId}`            | GET    | Get specific user |
| `/api/v1/adminDashboard/{userId}`            | PATCH  | Update user role  |
| `/api/v1/adminDashboard/deactivate/{userId}` | PATCH  | Deactivate user   |
| `/api/v1/adminDashboard/activate/{userId}`   | PATCH  | Activate user     |

---

# Companies Module

| Endpoint                                   | Method | Description          |
| ------------------------------------------ | ------ | -------------------- |
| `/api/v1/companies`                        | POST   | Create a new company |
| `/api/v1/companies`                        | GET    | Get all companies    |
| `/api/v1/companies/{companyId}`            | GET    | Get specific company |
| `/api/v1/companies/{companyId}`            | PATCH  | Update company       |
| `/api/v1/companies/deactivate/{companyId}` | PATCH  | Deactivate company   |
| `/api/v1/companies/activate/{companyId}`   | PATCH  | Activate company     |

---

# Maintenance Module

| Endpoint                    | Method | Description                     |
| --------------------------- | ------ | ------------------------------- |
| `/api/v1/maintenances`      | POST   | Create a new maintenance record |
| `/api/v1/maintenances`      | GET    | Get all maintenances            |
| `/api/v1/maintenances/{id}` | GET    | Get specific maintenance        |
| `/api/v1/maintenances/{id}` | PATCH  | Update maintenance              |
| `/api/v1/maintenances/{id}` | DELETE | Delete maintenance              |

---

# Service Centers Module

| Endpoint                        | Method | Description                 |
| ------------------------------- | ------ | --------------------------- |
| `/api/v1/service-centers`       | POST   | Create a new service center |
| `/api/v1/service-centers`       | GET    | Get all service centers     |
| `/api/v1/service-centers/stats` | GET    | Service center statistics   |
| `/api/v1/service-centers/{id}`  | GET    | Get specific service center |
| `/api/v1/service-centers/{id}`  | PATCH  | Update service center       |
| `/api/v1/service-centers/{id}`  | DELETE | Delete service center       |

---

# Driver Dashboard Module

| Endpoint                                                           | Method | Description                      |
| ------------------------------------------------------------------ | ------ | -------------------------------- |
| `/api/v1/driver-dashboard/driver-load`                             | GET    | Get all driver loads             |
| `/api/v1/driver-dashboard/save-fcm-token`                          | POST   | Save FCM token for notifications |
| `/api/v1/driver-dashboard/driver-load/add-documents/{loadId}`      | POST   | Add documents to load            |
| `/api/v1/driver-dashboard/pay-check`                               | GET    | Get driver pay check             |
| `/api/v1/driver-dashboard/time-off`                                | POST   | Create time off request          |
| `/api/v1/driver-dashboard/time-off/my`                             | GET    | Get my time off requests         |
| `/api/v1/driver-dashboard/time-off/cancel/{id}`                    | PATCH  | Cancel time off request          |
| `/api/v1/driver-dashboard/driver-load/update-appointment/{loadId}` | PATCH  | Update load appointment times    |
| `/api/v1/comments/{loadId}`                                        | POST   | Add comment to load              |

---

# Job Applications Module

| Endpoint                               | Method | Description                  |
| -------------------------------------- | ------ | ---------------------------- |
| `/api/v1/job-applications`             | POST   | Create a new job application |
| `/api/v1/job-applications`             | GET    | Get all job applications     |
| `/api/v1/job-applications/status/{id}` | PATCH  | Update application status    |

---

# Customers Module

| Endpoint                 | Method | Description           |
| ------------------------ | ------ | --------------------- |
| `/api/v1/customers`      | POST   | Create a new customer |
| `/api/v1/customers`      | GET    | Get all customers     |
| `/api/v1/customers/{id}` | GET    | Get specific customer |
| `/api/v1/customers/{id}` | PATCH  | Update customer       |
| `/api/v1/customers/{id}` | DELETE | Delete customer       |

---

# Notifications Module

| Endpoint                                      | Method | Description                          |
| --------------------------------------------- | ------ | ------------------------------------ |
| `/api/v1/notifications`                       | POST   | Create notification in database only |
| `/api/v1/notifications/send`                  | POST   | Create and send notification         |
| `/api/v1/notifications`                       | GET    | Get all notifications                |
| `/api/v1/notifications/mark-all`              | PATCH  | Mark all notifications as read       |
| `/api/v1/notifications/mark/{notificationId}` | PATCH  | Mark specific notification as read   |

---

# Settings Module

| Endpoint                | Method | Description          |
| ----------------------- | ------ | -------------------- |
| `/api/v1/settings`      | POST   | Add a new setting    |
| `/api/v1/settings`      | GET    | Get all settings     |
| `/api/v1/settings/{id}` | PATCH  | Update setting value |

---

# Drivers Module

## Driver Status Flow

available -> busy -> offline -> on_leave

## Driver Endpoints

| Endpoint                                        | Method | Description                       |
| ----------------------------------------------- | ------ | --------------------------------- |
| `/api/v1/drivers`                               | POST   | Create a new driver               |
| `/api/v1/drivers`                               | GET    | Get all drivers                   |
| `/api/v1/drivers/{id}`                          | GET    | Get specific driver               |
| `/api/v1/drivers/{id}`                          | PATCH  | Update driver                     |
| `/api/v1/drivers/{id}`                          | DELETE | Delete driver                     |
| `/api/v1/driver-dashboard/time-off/all`         | GET    | Get all time off requests (admin) |
| `/api/v1/driver-dashboard/time-off/status/{id}` | PATCH  | Update time off status            |

---

# Trucks Module

## Truck Types

| Type      | Description              |
| --------- | ------------------------ |
| `dry_van` | Standard dry van trailer |
| `reefer`  | Refrigerated trailer     |
| `flatbed` | Flatbed trailer          |
| `tanker`  | Liquid tanker            |

## Truck Endpoints

| Endpoint              | Method | Description        |
| --------------------- | ------ | ------------------ |
| `/api/v1/trucks`      | POST   | Create a new truck |
| `/api/v1/trucks`      | GET    | Get all trucks     |
| `/api/v1/trucks/{id}` | GET    | Get specific truck |
| `/api/v1/trucks/{id}` | PATCH  | Update truck       |
| `/api/v1/trucks/{id}` | DELETE | Delete truck       |

---

# Loads Module

## Load Status Flow

pending -> assigned -> picked_up -> in_transit -> delivered -> completed -> cancelled

## Load Endpoints

| Endpoint                    | Method | Description         |
| --------------------------- | ------ | ------------------- |
| `/api/v1/loads`             | POST   | Create a new load   |
| `/api/v1/loads`             | GET    | Get all loads       |
| `/api/v1/loads/status/{id}` | PATCH  | Update load status  |
| `/api/v1/loads/update/{id}` | PATCH  | Update load details |

---

# Comments Module

## Comment Types

| Type         | Description                |
| ------------ | -------------------------- |
| `dispatcher` | Comment from dispatcher    |
| `driver`     | Comment from driver        |
| `admin`      | Comment from admin         |
| `system`     | Auto-generated system note |

## Comment Endpoints

| Endpoint                                | Method | Description                 |
| --------------------------------------- | ------ | --------------------------- |
| `/api/v1/comments/{loadId}`             | GET    | Get all comments for a load |
| `/api/v1/comments/{loadId}`             | POST   | Add comment to load         |
| `/api/v1/comments/{loadId}/{commentId}` | PATCH  | Update comment              |
| `/api/v1/comments/{loadId}/{commentId}` | DELETE | Delete comment              |

---

# Summary Module

| Endpoint                      | Method | Description                      |
| ----------------------------- | ------ | -------------------------------- |
| `/api/v1/summary/truck`       | GET    | Get all trucks load summary      |
| `/api/v1/summary/truck/{id}`  | GET    | Get specific truck load summary  |
| `/api/v1/summary/driver/{id}` | GET    | Get specific driver load summary |

---

# Authentication

JWT is used for authentication. Most endpoints require a Bearer token in the Authorization header:
`Authorization: Bearer {{JWT}}`. Users are created by an admin (`POST /api/v1/adminDashboard`) or by the
super admin; self sign-up is disabled.

---

# Notes

- All list endpoints support pagination, sorting, filtering, and search.
- Date fields should be sent in ISO 8601 format (e.g., `2025-10-09T08:00:00.000Z`).
- File uploads use `multipart/form-data`.
- The `{{MainHost}}` variable should be replaced with your API base URL.
- Errors keep the Express app's shapes: validation errors are `{ "errors": [...] }`, other errors
  `{ "status": "fail" | "error", "message": "..." }`.
