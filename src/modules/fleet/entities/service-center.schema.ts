import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';

export const ServiceCenterSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 100,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    state: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    address: { type: String, trim: true, minlength: 5, maxlength: 200 },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: { type: [Number], required: true },
    },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true },
    active: { type: Boolean, default: true },
    availability: { type: String, trim: true, maxlength: 200 },
    services: { type: [String], default: [] },
    notes: { type: String, trim: true, maxlength: 500 },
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

ServiceCenterSchema.index({ name: 1, companyId: 1 });
ServiceCenterSchema.index({ city: 1, state: 1, companyId: 1 });
ServiceCenterSchema.index({ active: 1, companyId: 1 });
ServiceCenterSchema.index({ services: 1, companyId: 1 });
ServiceCenterSchema.index({ location: '2dsphere' });

export type ServiceCenter = InferSchemaType<typeof ServiceCenterSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type ServiceCenterDocument = HydratedDocument<ServiceCenter>;
