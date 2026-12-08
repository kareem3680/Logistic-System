import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type FilterQuery, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { Notification } from '../../entities/notification.schema.js';

const NOTIFICATION_LIST: ListSpec = {
  filters: {
    title: 'string',
    module: 'string',
    importance: 'string',
    refId: 'objectId',
    createdAt: 'date',
  },
  search: ['title', 'message'],
};

const PEOPLE = [
  { path: 'toUser', select: 'name jobId' },
  { path: 'from', select: 'name jobId' },
];

export interface Reader {
  id: string;
  role: string;
  companyId: string;
}

export type NewNotification = Pick<Notification, 'title' | 'message'> &
  Partial<Pick<Notification, 'module' | 'importance' | 'toRole'>> & {
    refId?: string;
    toUser?: readonly string[];
    from?: string;
  };

const oid = (id: string) => new Types.ObjectId(id);

/** Notifications addressed to the reader, by id or by role, in the reader's company. */
const addressedTo = (reader: Reader): FilterQuery<Notification> => ({
  companyId: oid(reader.companyId),
  $or: [{ toUser: oid(reader.id) }, { toRole: reader.role }],
});

/** Read for this reader: marked by them, or marked with the shared `status` before per-reader state existed. */
const readBy = (reader: Reader): FilterQuery<Notification> => ({
  $or: [{ status: 'read' }, { readBy: oid(reader.id) }],
});
const unreadBy = (reader: Reader): FilterQuery<Notification> => ({
  status: { $ne: 'read' },
  readBy: { $ne: oid(reader.id) },
});

/** All access to the `notifications` collection. Reads are always limited to what the reader was sent. */
@Injectable()
export class NotificationsRepository {
  constructor(
    @InjectModel(MODEL.Notification)
    private readonly notifications: Model<Notification>,
  ) {}

  async create(
    data: NewNotification,
    companyId: string,
  ): Promise<Notification> {
    const notification = await this.notifications.create({
      ...data,
      refId: data.refId ? oid(data.refId) : undefined,
      toUser: data.toUser?.map(oid),
      from: data.from ? oid(data.from) : undefined,
      companyId: oid(companyId),
    });
    return notification.toObject();
  }

  async findPopulated(id: Types.ObjectId | string) {
    return this.notifications
      .findById(id)
      .populate(PEOPLE)
      .lean<Notification>();
  }

  /** `status=read|unread` is answered per reader; every other filter comes from the list spec. */
  async list(reader: Reader, query: ListQuery) {
    const { status, ...rest } = query;
    const wanted = Array.isArray(status) ? status[0] : status;
    const scope: FilterQuery<Notification> =
      wanted === 'read'
        ? { $and: [addressedTo(reader), readBy(reader)] }
        : wanted === 'unread'
          ? { $and: [addressedTo(reader), unreadBy(reader)] }
          : addressedTo(reader);
    return findPaginated<Notification>(
      this.notifications,
      rest,
      NOTIFICATION_LIST,
      scope,
      { populate: PEOPLE },
    );
  }

  async markRead(id: string, reader: Reader) {
    return this.notifications
      .findOneAndUpdate(
        { $and: [{ _id: oid(id) }, addressedTo(reader)] },
        { $addToSet: { readBy: oid(reader.id) } },
        { new: true },
      )
      .populate(PEOPLE)
      .lean<Notification>();
  }

  async markAllRead(reader: Reader): Promise<number> {
    const result = await this.notifications.updateMany(
      { $and: [addressedTo(reader), unreadBy(reader)] },
      { $addToSet: { readBy: oid(reader.id) } },
    );
    return result.modifiedCount;
  }

  /**
   * Retention: deletes up to `limit` notifications created before `cutoff`, in every company, oldest first. Returns
   * how many were deleted; fewer than `limit` means none are left.
   */
  async deleteCreatedBefore(cutoff: Date, limit: number): Promise<number> {
    const batch = await this.notifications
      .find({ createdAt: { $lt: cutoff } })
      .sort({ createdAt: 1 })
      .limit(limit)
      .select('_id')
      .lean<{ _id: Types.ObjectId }[]>();
    if (!batch.length) return 0;
    const result = await this.notifications.deleteMany({
      _id: { $in: batch.map((n) => n._id) },
      createdAt: { $lt: cutoff },
    });
    return result.deletedCount;
  }
}
