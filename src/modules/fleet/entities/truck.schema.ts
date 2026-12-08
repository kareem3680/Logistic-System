import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';

export const TRUCK_TYPES = ['van', 'reefer'] as const;
export const TRUCK_SOURCES = ['company', 'other'] as const;

export const TruckSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    plateNumber: {
      type: String,
      required: [true, 'Truck plate number is required'],
      unique: true,
      trim: true,
    },
    model: {
      type: String,
      required: [true, 'Truck model is required'],
      trim: true,
    },
    source: {
      type: String,
      required: [true, 'Truck source is required'],
      enum: TRUCK_SOURCES,
      lowercase: true,
      trim: true,
    },
    type: {
      type: String,
      required: [true, 'Truck type is required'],
      enum: TRUCK_TYPES,
      lowercase: true,
      trim: true,
    },
    year: {
      type: Number,
      required: [true, 'Truck manufacturing year is required'],
      min: [2010, 'Year must be after 2010'],
      max: [
        new Date().getFullYear() + 1,
        'Year must be a between 2010 and next year',
      ],
    },
    capacity: { type: Number, required: [true, 'Truck capacity is required'] },
    fuelPerMile: { type: Number, required: [true, 'fuelPerMile is required'] },
    totalMileage: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['available', 'inactive', 'busy'],
      default: 'available',
    },
    assignedDriver: { type: Schema.Types.ObjectId, ref: 'Driver' },
    truckId: { type: Number, unique: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

TruckSchema.index({ companyId: 1, createdAt: -1 });

export type Truck = InferSchemaType<typeof TruckSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type TruckDocument = HydratedDocument<Truck>;
