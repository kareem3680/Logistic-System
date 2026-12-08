import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';
import { CURRENCIES } from '../../../common/constants/index.js';

export const LOAD_STATUSES = [
  'pending',
  'in_transit',
  'delivered',
  'cancelled',
] as const;
export type LoadStatus = (typeof LOAD_STATUSES)[number];

export const CommentSchema = new Schema(
  {
    text: { type: String, required: true, trim: true },
    type: { type: String, enum: ['dispatcher', 'driver'], required: true },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
CommentSchema.index({ createdAt: -1 });

const LinkSchema = new Schema({
  fileId: String,
  viewLink: String,
  downloadLink: String,
});

export const LoadSchema = new Schema(
  {
    origin: { address: { type: String, required: true, trim: true } },
    DHO: { address: { type: String, required: true, trim: true } },
    destination: [{ address: { type: String, required: true, trim: true } }],
    pickupAt: { type: Date, required: [true, 'pickupAt is required'] },
    completedAt: { type: Date, required: [true, 'completedAt is required'] },
    arrivalAtShipper: { type: Date },
    arrivalAtReceiver: { type: Date },
    leftShipper: { type: Date },
    leftReceiver: { type: Date },
    deliveredAt: { type: Date },
    cancelledAt: { type: Date },
    documents: [LinkSchema],
    documentsForDriver: [LinkSchema],
    loadId: {
      type: String,
      unique: true,
      required: [true, 'loadId is required'],
    },
    driverId: { type: Schema.Types.ObjectId, ref: 'Driver', required: true },
    truckId: { type: Schema.Types.ObjectId, ref: 'Truck', required: true },
    truckType: {
      type: String,
      required: [true, 'Truck type is required'],
      enum: ['van', 'reefer'],
      lowercase: true,
      trim: true,
    },
    truckTemp: { type: Number, default: null },
    distanceMiles: {
      type: Number,
      required: true,
      min: [0, 'Distance must be positive'],
    },
    pricePerMile: {
      type: Number,
      required: true,
      min: [0.01, 'Price per mile must be positive'],
    },
    totalPrice: {
      type: Number,
      required: true,
      min: [0, 'Total price must be positive'],
    },
    bonus: { type: Number, default: 0 },
    detention: { type: Number, default: 0 },
    deduction: { type: Number, default: 0 },
    reason: { type: String },
    currency: { type: String, enum: CURRENCIES, default: 'USD' },
    feesNumber: { type: String },
    status: { type: String, enum: LOAD_STATUSES, default: 'pending' },
    comments: [CommentSchema],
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

LoadSchema.index({ loadId: 1, companyId: 1 }, { unique: true });
LoadSchema.index({ driverId: 1, companyId: 1 });
LoadSchema.index({ truckId: 1, companyId: 1 });
LoadSchema.index({ status: 1, companyId: 1 });
LoadSchema.index({ createdAt: -1, companyId: 1 });
LoadSchema.index({ companyId: 1, createdAt: -1 });

export type Load = InferSchemaType<typeof LoadSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type LoadDocument = HydratedDocument<Load>;
