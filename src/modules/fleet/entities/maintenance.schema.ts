import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';

const TruckStatusSchema = new Schema({
  truck: { type: Schema.Types.ObjectId, ref: 'Truck', required: true },
  status: { type: String, enum: ['upcoming', 'overdue'], default: 'upcoming' },
  nextDueDate: { type: Date, default: null },
  nextDueMile: { type: Number, default: null },
  lastDoneAt: { type: Date, default: null },
  lastDoneMile: { type: Number, default: null },
  lastReminderAt: { type: Date, default: null },
  lastReminderMile: { type: Number, default: null },
});

export const MaintenanceSchema = new Schema(
  {
    statusPerTruck: [TruckStatusSchema],
    type: { type: String, required: true, trim: true },
    description: String,
    repeatBy: { type: String, enum: ['time', 'mile'] },
    intervalDays: { type: Number, default: null },
    remindBeforeDays: { type: Number, default: null },
    intervalMile: { type: Number, default: null },
    remindBeforeMile: { type: Number, default: null },
    cost: { type: Number, default: 0 },
    notes: { type: String, trim: true },
    serviceCenter: {
      type: Schema.Types.ObjectId,
      ref: 'ServiceCenter',
      default: null,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);

export type Maintenance = InferSchemaType<typeof MaintenanceSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type MaintenanceDocument = HydratedDocument<Maintenance>;
