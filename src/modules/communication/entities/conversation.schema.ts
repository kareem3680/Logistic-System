import { Schema, Types, type InferSchemaType } from 'mongoose';

export const ConversationSchema = new Schema(
  {
    members: {
      type: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
      validate: {
        validator: (v: unknown[]) => Array.isArray(v) && v.length >= 2,
        message: 'Conversation must have at least 2 members',
      },
      index: true,
    },
    lastMessage: {
      text: String,
      sender: { type: Schema.Types.ObjectId, ref: 'User' },
      createdAt: Date,
    },
    messageSequence: { type: Number, default: 0 },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);
ConversationSchema.index({ members: 1, companyId: 1, updatedAt: -1 });

export type Conversation = InferSchemaType<typeof ConversationSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
