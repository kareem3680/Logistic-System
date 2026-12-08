import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { User } from '../../entities/user.schema.js';

const RESET_FIELDS =
  '+passwordResetCode +passwordResetCodeExpiresAt +passwordResetCodeVerified +passwordResetAttempts +lastResetCodeSentAt +resetCodeRequests';

const RESET_STATE = [
  'passwordResetCode',
  'passwordResetCodeExpiresAt',
  'passwordResetCodeVerified',
  'passwordResetAttempts',
] as const;

const USER_LIST: ListSpec = {
  filters: {
    role: 'string',
    active: 'boolean',
    position: 'string',
    name: 'string',
    email: 'string',
    phone: 'string',
    jobId: 'number',
    hireDate: 'date',
  },
  search: ['name', 'email', 'phone', 'position'],
  select: [
    'name',
    'email',
    'phone',
    'role',
    'active',
    'position',
    'jobId',
    'hireDate',
  ],
};

export type NewUser = Pick<User, 'name' | 'email' | 'role'> &
  Partial<Pick<User, 'phone' | 'position' | 'hireDate' | 'companyId'>> & {
    password: string;
  };

export interface ResetCodeState {
  passwordResetCode: string;
  passwordResetCodeExpiresAt: Date;
  lastResetCodeSentAt: Date;
  resetCodeRequests: Date[];
}

const oid = (id: string) => new Types.ObjectId(id);

/** Devices kept per user for push; the oldest token goes first. */
const MAX_FCM_TOKENS = 10;

/** All access to the `users` collection. Methods return plain records, never Mongoose documents. */
@Injectable()
export class UsersRepository {
  constructor(@InjectModel(MODEL.User) private readonly users: Model<User>) {}

  async findById(id: string) {
    return this.users.findById(id).lean<User>();
  }

  async findInCompany(id: string, companyId: string) {
    return this.users
      .findOne({ _id: id, companyId: oid(companyId) })
      .lean<User>();
  }

  /** The fields the token check needs, loaded on every authenticated request. */
  async findAuthState(id: string) {
    return this.users
      .findById(id)
      .select('name email role companyId active changedPasswordAt jobId')
      .lean<User>();
  }

  async findWithPassword(email: string) {
    return this.users.findOne({ email }).select('+password').lean<User>();
  }

  async findPasswordHash(id: string) {
    return this.users.findById(id).select('+password').lean<User>();
  }

  async findWithResetState(email: string) {
    return this.users.findOne({ email }).select(RESET_FIELDS).lean<User>();
  }

  async emailTaken(email: string, exceptId?: string): Promise<boolean> {
    const filter = exceptId
      ? { email, _id: { $ne: oid(exceptId) } }
      : { email };
    return !!(await this.users.exists(filter));
  }

  async superAdminExists(): Promise<boolean> {
    return !!(await this.users.exists({ role: 'super-admin' }));
  }

  /** Creates a user through `save()`, so the password hook and the jobId sequence run. */
  async create(data: NewUser): Promise<User> {
    const user = await this.users.create(data);
    return user.toObject();
  }

  /**
   * Replaces the password through `save()` (the schema hook hashes it). With `changedAt`, tokens issued before
   * that time stop working; `clearReset` drops any pending reset code.
   */
  async setPassword(
    id: string,
    password: string,
    options: { changedAt?: Date; clearReset?: boolean } = {},
  ): Promise<User | null> {
    const user = await this.users
      .findById(id)
      .select(`+password ${RESET_FIELDS}`);
    if (!user) return null;
    user.password = password;
    if (options.changedAt) user.changedPasswordAt = options.changedAt;
    if (options.clearReset)
      for (const field of RESET_STATE) user.set(field, undefined);
    await user.save();
    return user.toObject();
  }

  async saveResetCode(
    id: Types.ObjectId,
    state: ResetCodeState,
  ): Promise<void> {
    await this.users.updateOne(
      { _id: id },
      {
        $set: {
          ...state,
          passwordResetCodeVerified: false,
          passwordResetAttempts: 0,
        },
      },
    );
  }

  async clearResetCode(id: Types.ObjectId): Promise<void> {
    await this.users.updateOne(
      { _id: id },
      { $unset: Object.fromEntries(RESET_STATE.map((field) => [field, 1])) },
    );
  }

  async setResetAttempts(id: Types.ObjectId, attempts: number): Promise<void> {
    await this.users.updateOne(
      { _id: id },
      { $set: { passwordResetAttempts: attempts } },
    );
  }

  async markResetVerified(id: Types.ObjectId): Promise<void> {
    await this.users.updateOne(
      { _id: id },
      { $set: { passwordResetCodeVerified: true } },
    );
  }

  /** Changes a company user's role; super-admins are never matched. */
  async updateRole(
    id: string,
    companyId: string,
    changes: Pick<User, 'role'> & Partial<Pick<User, 'position'>>,
  ) {
    return this.users
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId), role: { $ne: 'super-admin' } },
        { $set: changes },
        { new: true, runValidators: true },
      )
      .lean<User>();
  }

  async setActive(id: string, companyId: string, active: boolean) {
    return this.users
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId) },
        { $set: { active } },
        { new: true },
      )
      .lean<User>();
  }

  async updateProfile(
    id: string,
    changes: Partial<Pick<User, 'name' | 'email' | 'phone'>>,
  ) {
    return this.users
      .findByIdAndUpdate(
        id,
        { $set: changes },
        { new: true, runValidators: true },
      )
      .lean<User>();
  }

  async list(companyId: string, query: ListQuery) {
    return findPaginated<User>(this.users, query, USER_LIST, {
      companyId: oid(companyId),
    });
  }

  async roleStats(companyId: string) {
    const scope = { companyId: oid(companyId) };
    const [total, drivers, admins, employee] = await Promise.all([
      this.users.countDocuments(scope),
      this.users.countDocuments({ ...scope, role: 'driver' }),
      this.users.countDocuments({ ...scope, role: 'admin' }),
      this.users.countDocuments({ ...scope, role: 'employee' }),
    ]);
    return { total, drivers, admins, employee };
  }

  async countInCompany(companyId: Types.ObjectId): Promise<number> {
    return this.users.countDocuments({ companyId });
  }

  /** User counts for each of the given companies. */
  async countByCompany(
    companyIds: Types.ObjectId[],
  ): Promise<Map<string, number>> {
    const rows = await this.users.aggregate<{
      _id: Types.ObjectId;
      usersCount: number;
    }>([
      { $match: { companyId: { $in: companyIds } } },
      { $group: { _id: '$companyId', usersCount: { $sum: 1 } } },
    ]);
    return new Map(rows.map((row) => [String(row._id), row.usersCount]));
  }

  async setActiveForCompany(
    companyId: Types.ObjectId,
    active: boolean,
  ): Promise<void> {
    await this.users.updateMany({ companyId }, { $set: { active } });
  }

  /** How many of these ids are users of the company. */
  async countInCompanyByIds(
    ids: readonly string[],
    companyId: string,
  ): Promise<number> {
    return this.users.countDocuments({
      _id: { $in: ids.map(oid) },
      companyId: oid(companyId),
    });
  }

  /** The company's active users addressed by id or by role, with their push tokens. */
  async recipients(
    companyId: string,
    ids: readonly string[],
    roles: readonly string[],
  ) {
    return this.users
      .find({
        companyId: oid(companyId),
        active: true,
        $or: [{ _id: { $in: ids.map(oid) } }, { role: { $in: roles } }],
      })
      .select('_id +fcmTokens')
      .lean<{ _id: Types.ObjectId; fcmTokens?: string[] }[]>();
  }

  /**
   * Registers a device token for this user only: a device belongs to whoever signed in on it last, so the token is
   * taken off every other account (their pushes would otherwise reach this device). Keeps the newest tokens.
   */
  async addFcmToken(userId: string, token: string): Promise<string[]> {
    await this.users.updateMany(
      { fcmTokens: token },
      { $pull: { fcmTokens: token } },
    );
    const user = await this.users
      .findByIdAndUpdate(
        oid(userId),
        {
          $push: {
            fcmTokens: { $each: [token], $slice: -MAX_FCM_TOKENS },
          },
        },
        { new: true },
      )
      .select('+fcmTokens')
      .lean<Pick<User, 'fcmTokens'>>();
    return user?.fcmTokens ?? [];
  }

  async removeFcmTokens(tokens: readonly string[]): Promise<void> {
    if (!tokens.length) return;
    await this.users.updateMany(
      { fcmTokens: { $in: tokens } },
      { $pull: { fcmTokens: { $in: tokens } } },
    );
  }
}
