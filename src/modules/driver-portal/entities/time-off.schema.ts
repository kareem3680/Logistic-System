import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';

export const TimeOffSchema = new Schema(
  {
    requestId: { type: Number, unique: true },
    driver: { type: Schema.Types.ObjectId, ref: 'Driver', required: true },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    reason: { type: String, trim: true, required: true },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'cancelled'],
      default: 'pending',
    },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    rejectedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    adminNote: { type: String, trim: true },
    cancelledAt: { type: Date },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);
TimeOffSchema.index({ companyId: 1, driver: 1 });
TimeOffSchema.index({ companyId: 1, status: 1 });
TimeOffSchema.index({ companyId: 1, from: 1, to: 1 });

export type TimeOff = InferSchemaType<typeof TimeOffSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type TimeOffDocument = HydratedDocument<TimeOff>;
