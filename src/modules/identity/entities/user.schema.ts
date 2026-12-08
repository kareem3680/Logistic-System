import { hash } from 'bcryptjs';
import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';
import { ROLES } from '../../../common/constants/index.js';

export const UserSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'name is required'],
      minlength: [3, 'Too short name'],
      maxlength: [30, 'Too long name'],
    },
    email: {
      type: String,
      required: [true, 'email is required'],
      unique: true,
      lowercase: true,
    },
    phone: { type: String },
    password: {
      type: String,
      minlength: [5, 'Password must be at least 5 character'],
      select: false,
    },
    changedPasswordAt: { type: Date },
    passwordResetCode: { type: String, select: false },
    passwordResetCodeExpiresAt: { type: Date, select: false },
    passwordResetCodeVerified: { type: Boolean, select: false },
    passwordResetAttempts: { type: Number, select: false },
    lastResetCodeSentAt: { type: Date, select: false },
    resetCodeRequests: { type: [{ type: Date }], default: [], select: false },
    active: { type: Boolean, default: true },
    role: { type: String, enum: ROLES, default: 'employee' },
    position: { type: String },
    jobId: { type: Number, unique: true },
    hireDate: { type: Date, default: Date.now },
    fcmTokens: { type: [String], default: [], select: false },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: function (this: { role?: string }) {
        return this.role !== 'super-admin';
      },
    },
  },
  { timestamps: true },
);

UserSchema.index({ companyId: 1, role: 1 });
UserSchema.index({ companyId: 1, createdAt: -1 });

/** bcrypt cost for new hashes; hashes made by the Express app (cost 8) still verify and are upgraded at sign-in. */
export const PASSWORD_COST = 12;

UserSchema.pre('save', async function () {
  if (!this.isModified('password') || !this.password) return;
  this.password = await hash(this.password, PASSWORD_COST);
});

export type User = InferSchemaType<typeof UserSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type UserDocument = HydratedDocument<User>;
