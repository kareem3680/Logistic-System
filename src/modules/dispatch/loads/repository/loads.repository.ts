import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type ClientSession, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { StoredDocument } from '../../../../shared/storage/google-drive.service.js';
import {
  LOAD_STATUSES,
  type Load,
  type LoadStatus,
} from '../../entities/load.schema.js';

const LOAD_LIST: ListSpec = {
  filters: {
    loadId: 'string',
    status: 'string',
    driverId: 'objectId',
    truckId: 'objectId',
    truckType: 'string',
    currency: 'string',
    feesNumber: 'string',
    distanceMiles: 'number',
    totalPrice: 'number',
    pricePerMile: 'number',
    pickupAt: 'date',
    completedAt: 'date',
    deliveredAt: 'date',
    createdAt: 'date',
  },
  search: [
    'loadId',
    'truckType',
    'reason',
    'feesNumber',
    'currency',
    'status',
    'origin.address',
    'DHO.address',
    'destination.address',
  ],
};

export const LOAD_POPULATE = [
  { path: 'driverId', select: 'driverId name phone user' },
  { path: 'truckId', select: 'truckId model plateNumber' },
  { path: 'createdBy', select: 'name jobId' },
  { path: 'updatedBy', select: 'name jobId' },
  { path: 'comments.addedBy', select: 'name jobId' },
  { path: 'comments.updatedBy', select: 'name jobId' },
];

export type LoadFields = Partial<
  Pick<
    Load,
    | 'origin'
    | 'DHO'
    | 'pickupAt'
    | 'completedAt'
    | 'arrivalAtShipper'
    | 'leftShipper'
    | 'arrivalAtReceiver'
    | 'leftReceiver'
    | 'loadId'
    | 'truckType'
    | 'truckTemp'
    | 'distanceMiles'
    | 'pricePerMile'
    | 'totalPrice'
    | 'bonus'
    | 'detention'
    | 'deduction'
    | 'reason'
    | 'currency'
    | 'feesNumber'
  >
> & { destination?: { address: string }[] };

/** The load's assignment, read inside a status change. */
export interface LoadAssignment {
  _id: Types.ObjectId;
  loadId: string;
  status: LoadStatus;
  distanceMiles: number;
  driverId: Types.ObjectId;
  truckId: Types.ObjectId;
}

export type AppointmentChanges = Partial<
  Pick<
    Load,
    'arrivalAtShipper' | 'leftShipper' | 'arrivalAtReceiver' | 'leftReceiver'
  >
>;

const oid = (id: string) => new Types.ObjectId(id);

/** All access to the `loads` collection, always within one company. Methods return plain records. */
@Injectable()
export class LoadsRepository {
  constructor(@InjectModel(MODEL.Load) private readonly loads: Model<Load>) {}

  /** `from`/`to` filter `createdAt`, `to` up to the end of that day, as the legacy list did. */
  async list(companyId: string, query: ListQuery) {
    const result = await findPaginated<Load>(
      this.loads,
      query,
      LOAD_LIST,
      { companyId: oid(companyId) },
      { populate: LOAD_POPULATE, endOfDayTo: true },
    );
    const counts = await Promise.all([
      this.loads.countDocuments(result.filter),
      ...LOAD_STATUSES.map((status) =>
        this.loads.countDocuments({ $and: [result.filter, { status }] }),
      ),
    ]);
    const [total, pending = 0, inTransit = 0, delivered = 0, cancelled = 0] =
      counts;
    return {
      ...result,
      stats: { total, pending, inTransit, delivered, cancelled },
    };
  }

  async findInCompany(id: Types.ObjectId | string, companyId: string) {
    return this.loads
      .findOne({
        _id: typeof id === 'string' ? oid(id) : id,
        companyId: oid(companyId),
      })
      .populate(LOAD_POPULATE)
      .lean<Load>();
  }

  /** The user behind the load's driver, for notifications. */
  async driverUserOf(
    id: Types.ObjectId | string,
    companyId: string,
  ): Promise<string | undefined> {
    const load = await this.loads
      .findOne({
        _id: typeof id === 'string' ? oid(id) : id,
        companyId: oid(companyId),
      })
      .select('driverId')
      .populate<{ driverId: { user?: Types.ObjectId } | null }>({
        path: 'driverId',
        select: 'user',
      })
      .lean();
    const user = load?.driverId?.user;
    return user ? String(user) : undefined;
  }

  async loadIdTaken(
    loadId: string,
    companyId: string,
    session?: ClientSession,
  ): Promise<boolean> {
    return !!(await this.loads
      .exists({ loadId, companyId: oid(companyId) })
      .session(session ?? null));
  }

  async create(
    data: LoadFields & {
      driverId: Types.ObjectId;
      truckId: Types.ObjectId;
      documents: StoredDocument[];
    },
    companyId: string,
    createdBy: string,
    session: ClientSession,
  ): Promise<Load> {
    const [load] = await this.loads.create(
      [{ ...data, createdBy: oid(createdBy), companyId: oid(companyId) }],
      {
        session,
      },
    );
    if (!load) throw new Error('Load was not created');
    return load.toObject();
  }

  async update(
    id: string,
    companyId: string,
    changes: LoadFields,
    documents: StoredDocument[],
    updatedBy: string,
  ) {
    return this.loads
      .findOneAndUpdate(
        { _id: oid(id), companyId: oid(companyId) },
        {
          $set: { ...changes, updatedBy: oid(updatedBy) },
          ...(documents.length
            ? { $push: { documents: { $each: documents } } }
            : {}),
        },
        { new: true, runValidators: true },
      )
      .lean<Load>();
  }

  /** A driver's open loads, and their delivered or cancelled ones created in the window. */
  async listForDriver(
    companyId: string,
    driverId: Types.ObjectId,
    query: ListQuery,
    closedWindow: { from: Date; to: Date },
  ) {
    return findPaginated<Load>(
      this.loads,
      query,
      LOAD_LIST,
      {
        companyId: oid(companyId),
        driverId,
        $or: [
          { status: { $nin: ['delivered', 'cancelled'] } },
          {
            status: { $in: ['delivered', 'cancelled'] },
            createdAt: { $gte: closedWindow.from, $lte: closedWindow.to },
          },
        ],
      },
      {
        populate: [{ path: 'truckId', select: 'type model' }],
        endOfDayTo: true,
      },
    );
  }

  /** Loads in the company that point at this driver or truck, whatever their status. */
  async countReferencing(
    field: 'driverId' | 'truckId',
    id: string,
    companyId: string,
  ): Promise<number> {
    return this.loads.countDocuments({
      [field]: new Types.ObjectId(id),
      companyId: new Types.ObjectId(companyId),
    });
  }

  async isAssignedTo(
    id: string,
    companyId: string,
    driverId: Types.ObjectId,
  ): Promise<boolean> {
    return !!(await this.loads.exists({
      _id: oid(id),
      companyId: oid(companyId),
      driverId,
    }));
  }

  /** Appends documents the driver uploaded; only on a load assigned to that driver. */
  async addDriverDocuments(
    id: string,
    companyId: string,
    driverId: Types.ObjectId,
    documents: StoredDocument[],
    updatedBy: string,
  ) {
    return this.loads
      .findOneAndUpdate(
        { _id: oid(id), companyId: oid(companyId), driverId },
        {
          $set: { updatedBy: oid(updatedBy) },
          $push: { documentsForDriver: { $each: documents } },
        },
        { new: true, runValidators: true },
      )
      .populate({ path: 'truckId', select: 'type model' })
      .lean<Load>();
  }

  /** The driver's appointment times; only on a load assigned to that driver. */
  async setAppointment(
    id: string,
    companyId: string,
    driverId: Types.ObjectId,
    changes: AppointmentChanges,
    updatedBy: string,
  ) {
    return this.loads
      .findOneAndUpdate(
        { _id: oid(id), companyId: oid(companyId), driverId },
        { $set: { ...changes, updatedBy: oid(updatedBy) } },
        { new: true, runValidators: true },
      )
      .lean<Load>();
  }

  async findAssignment(id: string, companyId: string, session: ClientSession) {
    return this.loads
      .findOne({ _id: oid(id), companyId: oid(companyId) })
      .select('loadId status distanceMiles driverId truckId')
      .session(session)
      .lean<LoadAssignment>();
  }

  async setStatus(
    id: Types.ObjectId,
    companyId: string,
    changes: {
      status: LoadStatus;
      deliveredAt: Date | null;
      cancelledAt: Date | null;
    },
    updatedBy: string,
    session: ClientSession,
  ): Promise<void> {
    await this.loads.updateOne(
      { _id: id, companyId: oid(companyId) },
      { $set: { ...changes, updatedBy: oid(updatedBy) } },
      { session },
    );
  }

  /** What comment checks need: the load's driver and each comment's author. */
  async commentContext(id: string, companyId: string) {
    return this.loads
      .findOne({ _id: oid(id), companyId: oid(companyId) })
      .select('loadId driverId comments._id comments.addedBy')
      .lean<{
        _id: Types.ObjectId;
        loadId: string;
        driverId?: Types.ObjectId;
        comments: { _id: Types.ObjectId; addedBy: Types.ObjectId }[];
      }>();
  }

  async findComments(id: string, companyId: string) {
    return this.loads
      .findOne({ _id: oid(id), companyId: oid(companyId) })
      .select('comments')
      .populate([
        { path: 'comments.addedBy', select: 'name jobId' },
        { path: 'comments.updatedBy', select: 'name jobId' },
      ])
      .lean<Pick<Load, '_id' | 'comments'>>();
  }

  async addComment(
    id: Types.ObjectId,
    companyId: string,
    comment: { text: string; type: 'dispatcher' | 'driver'; addedBy: string },
  ): Promise<boolean> {
    const result = await this.loads.updateOne(
      { _id: id, companyId: oid(companyId) },
      { $push: { comments: { ...comment, addedBy: oid(comment.addedBy) } } },
      { runValidators: true },
    );
    return result.matchedCount === 1;
  }

  async updateComment(
    id: Types.ObjectId,
    companyId: string,
    commentId: string,
    changes: { text: string; type?: 'dispatcher' | 'driver' },
    updatedBy: string,
  ): Promise<boolean> {
    const result = await this.loads.updateOne(
      { _id: id, companyId: oid(companyId), 'comments._id': oid(commentId) },
      {
        $set: {
          'comments.$.text': changes.text,
          ...(changes.type ? { 'comments.$.type': changes.type } : {}),
          'comments.$.updatedBy': oid(updatedBy),
          'comments.$.updatedAt': new Date(),
        },
      },
    );
    return result.matchedCount === 1;
  }

  async deleteComment(
    id: Types.ObjectId,
    companyId: string,
    commentId: string,
  ): Promise<boolean> {
    const result = await this.loads.updateOne(
      { _id: id, companyId: oid(companyId), 'comments._id': oid(commentId) },
      { $pull: { comments: { _id: oid(commentId) } } },
    );
    return result.modifiedCount === 1;
  }

  /** Delivered loads of the company in a period, by truck or by driver, for the summaries. */
  async delivered(
    companyId: string,
    match: { truckId?: string; driverId?: string },
    period: { field: 'createdAt' | 'deliveredAt'; from: Date; to: Date },
    populate: { driver?: string; truck?: string } = {},
  ) {
    let query = this.loads.find({
      companyId: oid(companyId),
      status: 'delivered',
      ...(match.truckId ? { truckId: oid(match.truckId) } : {}),
      ...(match.driverId ? { driverId: oid(match.driverId) } : {}),
      [period.field]: { $gte: period.from, $lte: period.to },
    });
    if (populate.driver)
      query = query.populate({ path: 'driverId', select: populate.driver });
    if (populate.truck)
      query = query.populate({ path: 'truckId', select: populate.truck });
    return query.lean<Load[]>();
  }
}
