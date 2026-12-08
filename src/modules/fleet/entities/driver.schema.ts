import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';
import { CURRENCIES } from '../../../common/constants/index.js';

export const DocumentLinkSchema = new Schema({
  fileId: String,
  viewLink: String,
  downloadLink: String,
  uploadedAt: Date,
});

export const DRIVER_STATUSES = ['available', 'inactive', 'busy'] as const;

export const DriverSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 30,
    },
    email: { type: String, lowercase: true, unique: true },
    phone: { type: String, required: true },
    licenseNumber: { type: String, required: true, unique: true },
    status: { type: String, enum: DRIVER_STATUSES, default: 'available' },
    toggle: { type: Boolean, default: false },
    pricePerMile: { type: Number, required: true, min: 0.01 },
    currency: { type: String, enum: CURRENCIES, default: 'USD' },
    documents: [DocumentLinkSchema],
    assignedTruck: { type: Schema.Types.ObjectId, ref: 'Truck' },
    driverId: { type: Number, unique: true },
    hireDate: { type: Date, default: Date.now },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
  },
  { timestamps: true },
);

DriverSchema.index({ companyId: 1, createdAt: -1 });
DriverSchema.index({ user: 1, companyId: 1 });

export type Driver = InferSchemaType<typeof DriverSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type DriverDocument = HydratedDocument<Driver>;
