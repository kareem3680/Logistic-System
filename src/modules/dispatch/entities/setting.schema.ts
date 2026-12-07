import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';

export const SettingSchema = new Schema(
  {
    key: { type: String, required: true, trim: true },
    value: { type: Number, required: true },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);
SettingSchema.index({ key: 1, companyId: 1 }, { unique: true });

export type Setting = InferSchemaType<typeof SettingSchema> & {
  _id: Types.ObjectId;
};
export type SettingDocument = HydratedDocument<Setting>;
