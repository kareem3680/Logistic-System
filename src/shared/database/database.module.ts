import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import type { Connection, Schema } from 'mongoose';
import { TransactionService } from './transaction.service.js';
import AutoIncrementFactory from 'mongoose-sequence';
import type { Env } from '../../config/env.js';
import { CompanySchema } from '../../modules/identity/entities/company.schema.js';
import { UserSchema } from '../../modules/identity/entities/user.schema.js';
import { DriverSchema } from '../../modules/fleet/entities/driver.schema.js';
import { TruckSchema } from '../../modules/fleet/entities/truck.schema.js';
import { MaintenanceSchema } from '../../modules/fleet/entities/maintenance.schema.js';
import { ServiceCenterSchema } from '../../modules/fleet/entities/service-center.schema.js';
import { LoadSchema } from '../../modules/dispatch/entities/load.schema.js';
import { SettingSchema } from '../../modules/dispatch/entities/setting.schema.js';
import { TimeOffSchema } from '../../modules/driver-portal/entities/time-off.schema.js';
import { CustomerSchema } from '../../modules/crm/entities/customer.schema.js';
import { JobApplicationSchema } from '../../modules/crm/entities/job-application.schema.js';
import { PaletteSchema } from '../../modules/workspace/entities/palette.schema.js';
import { NotificationSchema } from '../../modules/communication/entities/notification.schema.js';
import { ConversationSchema } from '../../modules/communication/entities/conversation.schema.js';
import { MessageSchema } from '../../modules/communication/entities/message.schema.js';
import { PresenceSchema } from '../../modules/communication/entities/presence.schema.js';
import { MODEL } from './models.js';

/** Auto-increment fields and their starting values, as the Express app defined them (same `counters` documents). */
const SEQUENCES: Array<{
  name: string;
  schema: Schema;
  field: string;
  start: number;
}> = [
  { name: MODEL.User, schema: UserSchema, field: 'jobId', start: 100 },
  { name: MODEL.Driver, schema: DriverSchema, field: 'driverId', start: 500 },
  { name: MODEL.Truck, schema: TruckSchema, field: 'truckId', start: 1000 },
  {
    name: MODEL.Customer,
    schema: CustomerSchema,
    field: 'customerId',
    start: 1000,
  },
  {
    name: MODEL.TimeOff,
    schema: TimeOffSchema,
    field: 'requestId',
    start: 100,
  },
];

const PLAIN = [
  { name: MODEL.Company, schema: CompanySchema },
  { name: MODEL.Maintenance, schema: MaintenanceSchema },
  { name: MODEL.ServiceCenter, schema: ServiceCenterSchema },
  { name: MODEL.Load, schema: LoadSchema },
  { name: MODEL.Setting, schema: SettingSchema },
  { name: MODEL.JobApplication, schema: JobApplicationSchema },
  { name: MODEL.Palette, schema: PaletteSchema },
  { name: MODEL.Notification, schema: NotificationSchema },
  { name: MODEL.Conversation, schema: ConversationSchema },
  { name: MODEL.Message, schema: MessageSchema },
  { name: MODEL.Presence, schema: PresenceSchema },
];

const models = MongooseModule.forFeatureAsync([
  ...PLAIN.map(({ name, schema }) => ({ name, useFactory: () => schema })),
  ...SEQUENCES.map(({ name, schema, field, start }) => ({
    name,
    inject: [getConnectionToken()],
    useFactory: (connection: Connection) => {
      schema.plugin(AutoIncrementFactory(connection), {
        inc_field: field,
        start_seq: start,
      });
      return schema;
    },
  })),
]);

/**
 * The MongoDB connection and every model, registered once here: `mongoose-sequence` must be applied once per schema,
 * so the models cannot be registered again in each feature module. Feature modules inject them with `@InjectModel()`.
 */
@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const ca = config.get('MONGODB_TLS_CA', { infer: true });
        const tls = config.get('MONGODB_TLS', { infer: true });
        return {
          uri: config.get('MONGODB_URI', { infer: true }),
          ...(tls !== undefined ? { tls } : {}),
          ...(ca ? { ca: ca.replace(/\\n/g, '\n') } : {}),
          serverSelectionTimeoutMS: 10_000,
        };
      },
    }),
    models,
  ],
  providers: [TransactionService],
  exports: [models, TransactionService],
})
export class DatabaseModule {}
