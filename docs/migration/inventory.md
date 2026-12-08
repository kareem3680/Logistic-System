# Legacy inventory: Express → NestJS

The Express application as it stood before the port (`src/legacy/`, moved there unchanged in commit
`de69da7` and deleted after `af216c6`: read it with `git show af216c6:src/legacy/<path>`), and where each piece
lands in the NestJS application. Paths are relative to `/api/v1`.

`protect` is the legacy JWT check, `allowedTo(...)` the role list, `setCompany` the middleware that put the
caller's `companyId` on the request. In NestJS these become the global authentication guard (`JwtAuthProvider`),
`@Can(RolesPolicy, '<ability>')` and `TenantService`/the caller's `companyId` passed to the service.

Status: **ported** = NestJS route live and smoke-tested; **planned** = not yet ported.

## Routes

### Identity (`src/legacy/modules/identity` → `src/modules/identity`)

| Method | Path | Legacy auth | NestJS controller | Ability | Status |
| --- | --- | --- | --- | --- | --- |
| POST | /auth/signUp | public | `AuthController.signUp` | `@Public` | ported (now 403, see equivalence §Behaviour changes) |
| POST | /auth/logIn | public | `AuthController.logIn` | `@Public` | ported |
| PATCH | /updatePassword | protect | `UpdatePasswordController.update` | `signedIn` | ported |
| POST | /forgetPassword/sendResetCode | public | `ForgetPasswordController.send` | `@Public` | ported |
| POST | /forgetPassword/resendResetCode | public | `ForgetPasswordController.resend` | `@Public` | ported |
| POST | /forgetPassword/verifyResetCode | public | `ForgetPasswordController.verify` | `@Public` | ported (now needs `email`) |
| PUT | /forgetPassword/resetPassword | public | `ForgetPasswordController.reset` | `@Public` | ported |
| GET | /adminDashboard | super-admin, admin, employee | `AdminUsersController.list` | `superAdminOrStaff` | ported |
| POST | /adminDashboard | super-admin, admin | `AdminUsersController.create` | `superAdminOrAdmin` | ported |
| GET | /adminDashboard/:id | admin | `AdminUsersController.findOne` | `admin` | ported |
| PATCH | /adminDashboard/:id | admin | `AdminUsersController.updateRole` | `admin` | ported |
| PATCH | /adminDashboard/deactivate/:id | admin | `AdminUsersController.deactivate` | `admin` | ported |
| PATCH | /adminDashboard/activate/:id | admin | `AdminUsersController.activate` | `admin` | ported |
| GET | /userDashboard/getMyData | protect | `MyAccountController.getMyData` | `signedIn` | ported |
| PATCH | /userDashboard/updateMyData | protect | `MyAccountController.updateMyData` | `signedIn` | ported |
| GET | /companies | super-admin | `CompaniesController.list` | `superAdmin` | ported |
| POST | /companies | super-admin | `CompaniesController.create` | `superAdmin` | ported |
| GET | /companies/:id | super-admin | `CompaniesController.findOne` | `superAdmin` | ported |
| PATCH | /companies/:id | super-admin | `CompaniesController.update` | `superAdmin` | ported |
| PATCH | /companies/deactivate/:id | super-admin | `CompaniesController.deactivate` | `superAdmin` | ported |
| PATCH | /companies/activate/:id | super-admin | `CompaniesController.activate` | `superAdmin` | ported |

### Fleet (`driver`, `truck`, `maintenance` → `src/modules/fleet`)

| Method | Path | Legacy auth | Target | Status |
| --- | --- | --- | --- | --- |
| GET | /drivers | admin, employee | `fleet/drivers` | ported |
| POST | /drivers | admin | `fleet/drivers` | ported |
| GET | /drivers/:id | admin, employee | `fleet/drivers` | ported |
| PATCH | /drivers/:id | admin (multipart PDFs) | `fleet/drivers` | ported |
| DELETE | /drivers/:id | admin | `fleet/drivers` | ported |
| GET, POST | /trucks | GET admin, employee; POST admin | `fleet/trucks` | ported |
| GET, PATCH, DELETE | /trucks/:id | GET admin, employee; others admin | `fleet/trucks` | ported |
| GET, POST | /maintenances | admin | `fleet/maintenance` | ported |
| GET, PATCH, DELETE | /maintenances/:id | admin | `fleet/maintenance` | ported |
| GET | /service-centers | any signed-in company user | `fleet/service-centers` | ported |
| POST | /service-centers | admin, employee | `fleet/service-centers` | ported |
| GET | /service-centers/stats | admin | `fleet/service-centers` | ported |
| GET | /service-centers/:id | any signed-in company user | `fleet/service-centers` | ported |
| PATCH | /service-centers/:id | admin, employee | `fleet/service-centers` | ported |
| DELETE | /service-centers/:id | admin | `fleet/service-centers` | ported |

### Dispatch (`load` → `src/modules/dispatch`)

| Method | Path | Legacy auth | Target | Status |
| --- | --- | --- | --- | --- |
| GET | /loads | admin, employee | `dispatch/loads` | ported |
| POST | /loads | admin, employee (multipart PDFs) | `dispatch/loads` | ported |
| PATCH | /loads/status/:id | admin, employee | `dispatch/loads` | ported |
| PATCH | /loads/update/:id | admin, employee (multipart PDFs) | `dispatch/loads` | ported |
| POST, GET | /comments/:loadId | admin, employee, driver | `dispatch/comments` | ported |
| PATCH, DELETE | /comments/:loadId/:commentId | admin, employee, driver | `dispatch/comments` | ported |
| GET, POST | /settings | admin | `dispatch/settings` | ported |
| PATCH | /settings/:id | admin | `dispatch/settings` | ported |
| GET | /summary/truck | admin | `dispatch/summary` | ported |
| GET | /summary/truck/:id | admin | `dispatch/summary` | ported |
| GET | /summary/driver/:id | admin | `dispatch/summary` | ported |

### Driver portal (`driverDashboard` → `src/modules/driver-portal`)

| Method | Path | Legacy auth | Target | Status |
| --- | --- | --- | --- | --- |
| GET | /driver-dashboard/driver-load | driver | `driver-portal/driver-loads` | ported |
| POST | /driver-dashboard/driver-load/add-documents/:id | driver (multipart PDFs, `documents` or `documentsForDriver`) | `driver-portal/driver-loads` | ported |
| PATCH | /driver-dashboard/driver-load/update-appointment/:id | driver | `driver-portal/driver-loads` | ported |
| GET | /driver-dashboard/pay-check | driver | `driver-portal/pay-check` | ported |
| POST | /driver-dashboard/save-fcm-token | protect (any role) | `driver-portal/fcm-tokens` | ported |
| POST | /driver-dashboard/time-off | driver | `driver-portal/time-off` | ported |
| GET | /driver-dashboard/time-off/my | driver | `driver-portal/time-off` | ported |
| PATCH | /driver-dashboard/time-off/cancel/:id | driver | `driver-portal/time-off` | ported |
| GET | /driver-dashboard/time-off/all | admin | `driver-portal/time-off` | ported |
| PATCH | /driver-dashboard/time-off/status/:id | admin | `driver-portal/time-off` | ported |

### CRM (`customer`, `jobApplication` → `src/modules/crm`)

| Method | Path | Legacy auth | Target | Status |
| --- | --- | --- | --- | --- |
| GET, POST | /customers | admin, employee | `crm/customers` | ported |
| GET, PATCH, DELETE | /customers/:id | admin, employee | `crm/customers` | ported |
| POST | /job-applications | public (JSON, `cvLink` URL; throttled 5/min) | `crm/job-applications` | ported |
| GET | /job-applications | admin | `crm/job-applications` | ported (super-admin only, see equivalence) |
| PATCH | /job-applications/status/:id | admin | `crm/job-applications` | ported (super-admin only, see equivalence) |

### Workspace (`uiSetting` → `src/modules/workspace`)

| Method | Path | Legacy auth | Target | Status |
| --- | --- | --- | --- | --- |
| GET | /ui-settings/palette | any signed-in company user | `workspace/palettes` | ported |
| POST | /ui-settings/palette | admin | `workspace/palettes` | ported |
| GET | /ui-settings/palette/:id | any signed-in company user | `workspace/palettes` | ported |
| PATCH, DELETE | /ui-settings/palette/:id | admin | `workspace/palettes` | ported |

### Communication (`notifications`, `conv` → `src/modules/communication`)

| Method | Path | Legacy auth | Target | Status |
| --- | --- | --- | --- | --- |
| GET | /notifications | any signed-in company user | `communication/notifications` | ported |
| POST | /notifications | admin | `communication/notifications` | ported |
| POST | /notifications/send | admin | `communication/notifications` | ported (socket delivery by `RealtimeGateway` on `notification.created`) |
| PATCH | /notifications/mark/:id | any signed-in company user | `communication/notifications` | ported |
| PATCH | /notifications/mark-all | any signed-in company user | `communication/notifications` | ported |
| POST | /chat/conversations/start | any signed-in company user | `communication/chat` | ported |
| GET | /chat/conversations | any signed-in company user | `communication/chat` | ported |
| POST | /chat/messages/:id | any signed-in company user | `communication/chat` | ported |
| GET | /chat/messages/:id | any signed-in company user | `communication/chat` | ported |
| PUT | /chat/messages/seen/:id | any signed-in company user | `communication/chat` | ported |

### Outside `/api/v1`

| Method | Path | Legacy | NestJS | Status |
| --- | --- | --- | --- | --- |
| GET | / | welcome message | `AppController` | ported |
| GET | /health, /ready | — (new) | `HealthController` (Terminus) | new |

## Socket.IO (`src/legacy/io` → `src/modules/communication/realtime`, ported)

Rooms: `user_<id>`, `role_<role>_<companyId>`, `company_<companyId>` (new: presence), `conversation_<id>`. Client → server: `joinConversation`,
`leaveConversation`, `typing`, `stopTyping`, `ping`. Server → client: `conversationJoined`,
`conversationLeft`, `newMessage`, `typing`, `stopTyping`, `seenUpdate`, `seenAcknowledged`, `userOnline`,
`userOffline`, `presenceList`, `socketError`, `pong`, and `newNotification` to `user_<id>`. The handshake carries
the JWT in `auth.token` (or the `Authorization` header). `src/legacy/config/socket.js` is an older, unused copy of the
server. Socket events are not in the Postman collection (a v2.1 collection cannot hold them); this list and
`test/contract/chat.e2e-spec.ts` are their reference.

## Models (`src/legacy/modules/*/models` → `src/modules/<domain>/entities/*.schema.ts`)

All schemas keep their model name, collection, fields, `timestamps`, and every index and `mongoose-sequence`
counter below (registered once in `src/shared/database/database.module.ts`).

| Model | Legacy file | NestJS schema | Indexes / unique | Hooks, plugins | Refs |
| --- | --- | --- | --- | --- | --- |
| User | identity/models/userModel.js | identity/entities/user.schema.ts | email unique, jobId unique | pre-save bcrypt hash; `jobId` sequence from 100 | Company |
| Company | identity/models/companyModel.js | identity/entities/company.schema.ts | name unique, email unique | — | User (createdBy, updatedBy) |
| Driver | driver/models/driverModel.js | fleet/entities/driver.schema.ts | email unique, licenseNumber unique, driverId unique | `driverId` sequence from 500 | Truck, User, Company |
| Truck | truck/models/truckModel.js | fleet/entities/truck.schema.ts | plateNumber unique, truckId unique | `truckId` sequence from 1000 | Company, Driver, User |
| Maintenance | maintenance/models/maintenanceModel.js | fleet/entities/maintenance.schema.ts | — | — | Truck, ServiceCenter, User, Company |
| ServiceCenter | maintenance/models/serviceCenterModel.js | fleet/entities/service-center.schema.ts | {name, companyId}, {city, state, companyId}, {active, companyId}, {services, companyId}, location 2dsphere | — | User, Company |
| Load | load/models/loadModel.js | dispatch/entities/load.schema.ts | {loadId, companyId} unique, {driverId, companyId}, {truckId, companyId}, {status, companyId}, {createdAt, companyId}; comments {createdAt} | — | User, Driver, Truck, Company |
| Setting | load/models/settingModel.js | dispatch/entities/setting.schema.ts | {key, companyId} unique | — | Company |
| TimeOff | driverDashboard/models/timeOffModel.js | driver-portal/entities/time-off.schema.ts | requestId unique, {companyId, driver}, {companyId, status}, {companyId, from, to} | `requestId` sequence from 100 | Driver, User, Company |
| Customer | customer/models/customerModel.js | crm/entities/customer.schema.ts | email unique | `customerId` sequence from 1000 | User, Company |
| JobApplication | jobApplication/models/jobApplicationModel.js | crm/entities/job-application.schema.ts | — | — | User (no companyId) |
| Palette | uiSetting/models/paletteModel.js | workspace/entities/palette.schema.ts | {companyId, active} | — | User, Company |
| Notification | notifications/models/notificationModel.js | communication/entities/notification.schema.ts | **added:** {companyId, createdAt} | — | User, Company |
| Conversation | conv/models/conversationModel.js | communication/entities/conversation.schema.ts | {members, companyId, updatedAt} | — | User, Company |
| Message | conv/models/messageModel.js | communication/entities/message.schema.ts | {conversationId, sequenceNumber, companyId} unique, {conversationId, seen, sender, companyId} | — | Conversation, User, Company |
| Presence | conv/models/presenceModel.js | communication/entities/presence.schema.ts | user unique, {companyId, online, lastSeen} | — | User, Company |

Population used by the legacy services (`createdBy`/`updatedBy` → `name`, driver/truck refs on loads,
maintenances and summaries) is reproduced in each NestJS repository with the same selected fields.

## External integrations

| Integration | Legacy | NestJS | Status |
| --- | --- | --- | --- |
| MongoDB | `config/dataBase.js` (mongoose) | `@nestjs/mongoose` in `shared/database` | ported |
| Redis | `config/redisClient.js`, `utils/cache.js` | `shared/cache` (`RedisService`, `CacheService`), `@nestjs/locks` store | ported |
| Email (Brevo HTTP API) | `utils/sendEmail.js` (axios) | `@nestjs/mail` with `BrevoMailTransport` (`shared/email`) | ported |
| Google Drive (driver and load PDFs) | `utils/googleDrive.js` (googleapis) | `GoogleDriveService` in `shared/storage` (googleapis ^164, the legacy major) | ported (drivers, loads) |
| Firebase Cloud Messaging | `utils/firebase.js`, `utils/fcm.js` | `PushService` in `shared/push` (firebase-admin ^13, the legacy major; `sendEach` in batches of 500) | ported; disabled with a warning when `FIREBASE_*` is unset |
| Socket.IO | `io/` | `@nestjs/websockets` + `@nestjs/platform-socket.io` (`SocketIoAdapter`) | ported |
| Scheduled jobs | `utils/cronJob.js` (node-cron): log cleanup Mondays 16:00; maintenance and time-off reminders daily 10:00 | `@nestjs/schedule` + `@OnOneInstance` | time-off reminder (`driver-portal/time-off/time-off-reminders.service.ts`) and maintenance check (`fleet/maintenance/maintenance-reminders.service.ts`) ported; log cleanup dropped (logs go to stdout); new: notification retention, 03:00 (`communication/notifications/notification-retention.service.ts`) |
| Backups | `scripts/backupToDrive.js` (manual) | not ported (operational script, out of the API) | see equivalence |
| One-off data migration | `scripts/addCompanyId.js` | not ported (already applied) | — |

## Environment variables

| Legacy | NestJS | Notes |
| --- | --- | --- |
| MONGO_URI | MONGODB_URI | legacy name still accepted |
| REDIS_URL, REDIS_CONNECT_TIMEOUT | same | optional, as before |
| JWT_SECRET, JWT_EXPIRE_IN | JWT_SECRET, JWT_ACCESS_EXPIRE (falls back to JWT_EXPIRE_IN) | same token format |
| PORT, NODE_ENV, LOG_LEVEL | same | |
| LOG_PATH | — | logs go to stdout |
| BREVO_API_KEY | same | Brevo is the production default when set |
| EMAIL_FROM, EMAIL_BRAND_NAME | MAIL_FROM, MAIL_BRAND_NAME | legacy names still accepted |
| MAIN_HOST_DEV, MAIN_HOST_PROD, LOCAL_HOST | ALLOWED_ORIGINS | legacy names still accepted |
| GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI, GOOGLE_REFRESH_TOKEN, GOOGLE_DRIVE_FOLDER_ID | same | |
| FIREBASE_* (service-account fields) | FIREBASE_PROJECT_ID, FIREBASE_PRIVATE_KEY, FIREBASE_CLIENT_EMAIL | the three fields the Admin SDK needs |
| — | THROTTLE_TTL, THROTTLE_LIMIT, TRUST_PROXY, CACHE_TTL, MAIL_TRANSPORT, SMTP_URL, SOCKET_RATE_LIMIT_WINDOW_MS, SOCKET_RATE_LIMIT_MAX_COUNT (the `SOCKET_RATE_LIMITER_CLEANUP_MS`/`_TTL_MS` pair was dropped: the limiter state is per socket and cleared on disconnect), NOTIFICATION_RETENTION_DAYS, SUPER_ADMIN_* | new |
