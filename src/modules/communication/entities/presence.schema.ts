import { Schema, Types, type InferSchemaType } from 'mongoose';

export const PresenceSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      unique: true,
      required: true,
      index: true,
    },
    online: { type: Boolean, default: false, index: true },
    lastSeen: { type: Date, index: true },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);
PresenceSchema.index({ companyId: 1, online: 1, lastSeen: -1 });

export type Presence = InferSchemaType<typeof PresenceSchema> & {
  _id: Types.ObjectId;
};
