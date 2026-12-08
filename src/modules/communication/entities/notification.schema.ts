import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';

export const NOTIFICATION_MODULES = [
  'system',
  'loads',
  'trucks',
  'drivers',
  'identity',
  'maintenance',
  'chat',
  'service-center',
] as const;
export type NotificationModuleName = (typeof NOTIFICATION_MODULES)[number];
export const IMPORTANCE = ['low', 'medium', 'high'] as const;

export const NotificationSchema = new Schema(
  {
    title: {
      type: String,
      required: [true, 'Notification title is required'],
      trim: true,
    },
    refId: { type: Schema.Types.ObjectId },
    message: {
      type: String,
      required: [true, 'Notification message is required'],
    },
    module: { type: String, enum: NOTIFICATION_MODULES, default: 'system' },
    importance: { type: String, enum: IMPORTANCE, default: 'low' },
    from: { type: Schema.Types.ObjectId, ref: 'User' },
    toRole: { type: [String] },
    toUser: { type: [Schema.Types.ObjectId], ref: 'User' },
    status: { type: String, enum: ['unread', 'read'], default: 'unread' },
    // Per-recipient read state; `status` is kept for documents written before it existed.
    readBy: { type: [Schema.Types.ObjectId], default: undefined },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);
NotificationSchema.index({ companyId: 1, createdAt: -1 });
// For the retention purge, which reads across companies by age.
NotificationSchema.index({ createdAt: 1 });

export type Notification = InferSchemaType<typeof NotificationSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type NotificationDocument = HydratedDocument<Notification>;
