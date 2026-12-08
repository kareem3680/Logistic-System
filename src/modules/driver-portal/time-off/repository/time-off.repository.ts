import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type FilterQuery, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { TimeOff } from '../../entities/time-off.schema.js';

const TIME_OFF_LIST: ListSpec = {
  filters: {
    status: 'string',
    driver: 'objectId',
    requestId: 'number',
    createdAt: 'date',
  },
  search: ['reason', 'status', 'adminNote'],
  sort: ['from', 'to'],
};

const POPULATE = [
  { path: 'driver', select: 'driverId name phone user' },
  { path: 'approvedBy', select: 'jobId name' },
  { path: 'rejectedBy', select: 'jobId name' },
];

export const TIME_OFF_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const;
export type TimeOffStatus = (typeof TIME_OFF_STATUSES)[number];
export type TimeOffDecision = Extract<TimeOffStatus, 'approved' | 'rejected'>;

export interface TimeOffFilter {
  status?: string;
  driver?: Types.ObjectId;
}

/** An approved time off, with the driver's name, as the reminder job reads it (across companies). */
export type EndingTimeOff = Omit<TimeOff, 'driver'> & {
  driver: { _id: Types.ObjectId; name?: string; driverId?: number } | null;
};

const oid = (id: string) => new Types.ObjectId(id);

/** All access to the `timeoffs` collection. Request-path methods are always scoped to one company. */
@Injectable()
export class TimeOffRepository {
  constructor(
    @InjectModel(MODEL.TimeOff) private readonly timeOffs: Model<TimeOff>,
  ) {}

  async create(
    data: Pick<TimeOff, 'from' | 'to' | 'reason'>,
    driver: Types.ObjectId,
    companyId: string,
  ): Promise<TimeOff> {
    const created = await this.timeOffs.create({
      ...data,
      driver,
      companyId: oid(companyId),
    });
    return (
      (await this.findInCompany(String(created._id), companyId)) ??
      created.toObject()
    );
  }

  async list(companyId: string, query: ListQuery) {
    return findPaginated<TimeOff>(
      this.timeOffs,
      query,
      TIME_OFF_LIST,
      { companyId: oid(companyId) },
      { populate: POPULATE },
    );
  }

  /** A driver's own requests, cancelled ones left out. */
  async listForDriver(
    companyId: string,
    driver: Types.ObjectId,
    query: ListQuery,
  ) {
    return findPaginated<TimeOff>(
      this.timeOffs,
      query,
      TIME_OFF_LIST,
      { companyId: oid(companyId), driver, status: { $ne: 'cancelled' } },
      { populate: POPULATE },
    );
  }

  /** Counts per status, narrowed by the same status and driver filters as the list (the legacy stats). */
  async statusStats(companyId: string, scope: TimeOffFilter = {}) {
    const base: FilterQuery<TimeOff> = {
      companyId: oid(companyId),
      ...(scope.driver ? { driver: scope.driver } : {}),
    };
    const count = (status?: string) => {
      if (scope.status && status && scope.status !== status)
        return Promise.resolve(0);
      const wanted = status ?? scope.status;
      return this.timeOffs.countDocuments(
        wanted ? { ...base, status: wanted } : base,
      );
    };
    const [total, pending, approved, rejected, cancelled] = await Promise.all([
      count(),
      ...TIME_OFF_STATUSES.map((status) => count(status)),
    ]);
    return { total, pending, approved, rejected, cancelled };
  }

  async findInCompany(id: string, companyId: string) {
    return this.timeOffs
      .findOne({ _id: id, companyId: oid(companyId) })
      .populate(POPULATE)
      .lean<TimeOff>();
  }

  async ownerOf(id: string, companyId: string) {
    return this.timeOffs
      .findOne({ _id: id, companyId: oid(companyId) })
      .select('driver status')
      .lean<Pick<TimeOff, '_id' | 'driver' | 'status'>>();
  }

  /** Approve or reject; a cancelled request is never changed, also when the cancel lands in between. */
  async decide(
    id: string,
    companyId: string,
    status: TimeOffDecision,
    adminNote: string | undefined,
    decidedBy: string,
  ) {
    const by = status === 'approved' ? 'approvedBy' : 'rejectedBy';
    return this.timeOffs
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId), status: { $ne: 'cancelled' } },
        adminNote === undefined
          ? { $set: { status, [by]: oid(decidedBy) }, $unset: { adminNote: 1 } }
          : { $set: { status, [by]: oid(decidedBy), adminNote } },
        { new: true, runValidators: true },
      )
      .populate(POPULATE)
      .lean<TimeOff>();
  }

  /** Cancels the driver's request only while it is still pending. */
  async cancel(id: string, companyId: string, driver: Types.ObjectId) {
    return this.timeOffs
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId), driver, status: 'pending' },
        { $set: { status: 'cancelled', cancelledAt: new Date() } },
        { new: true },
      )
      .populate(POPULATE)
      .lean<TimeOff>();
  }

  /**
   * Approved requests whose last day falls in `[from, to]`, in every company: used only by the reminder job, which
   * notifies each request's own company.
   */
  async approvedEndingBetween(from: Date, to: Date): Promise<EndingTimeOff[]> {
    return this.timeOffs
      .find({ status: 'approved', to: { $gte: from, $lte: to } })
      .populate({ path: 'driver', select: 'name driverId' })
      .lean<EndingTimeOff[]>();
  }
}
