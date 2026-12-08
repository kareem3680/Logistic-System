import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { Maintenance } from '../../entities/maintenance.schema.js';

const MAINTENANCE_LIST: ListSpec = {
  filters: {
    type: 'string',
    repeatBy: 'string',
    serviceCenter: 'objectId',
    intervalDays: 'number',
    intervalMile: 'number',
    cost: 'number',
    createdAt: 'date',
  },
  search: ['type', 'description', 'notes'],
};

const POPULATE = [
  { path: 'statusPerTruck.truck', select: 'plateNumber totalMileage' },
  { path: 'serviceCenter', select: 'name' },
  { path: 'createdBy', select: 'name' },
  { path: 'updatedBy', select: 'name' },
];

export type TruckEntry = Maintenance['statusPerTruck'][number];

/** A schedule entry before it is stored: the subdocument id is assigned by MongoDB. */
export type NewTruckEntry = Pick<
  TruckEntry,
  | 'truck'
  | 'status'
  | 'lastDoneAt'
  | 'lastDoneMile'
  | 'nextDueDate'
  | 'nextDueMile'
> &
  Partial<Pick<TruckEntry, 'lastReminderAt' | 'lastReminderMile'>> & {
    _id?: Types.ObjectId;
  };

export type MaintenanceFields = Partial<
  Pick<
    Maintenance,
    | 'type'
    | 'description'
    | 'repeatBy'
    | 'intervalDays'
    | 'remindBeforeDays'
    | 'intervalMile'
    | 'remindBeforeMile'
    | 'cost'
    | 'notes'
  >
> & {
  serviceCenter?: Types.ObjectId | null;
  statusPerTruck?: NewTruckEntry[];
};

/** A maintenance with each truck's plate and mileage, as the reminder job reads it (across companies). */
export type DueMaintenance = Omit<Maintenance, 'statusPerTruck'> & {
  statusPerTruck: Array<
    Omit<TruckEntry, 'truck'> & {
      _id: Types.ObjectId;
      truck: {
        _id: Types.ObjectId;
        plateNumber?: string;
        totalMileage?: number;
      } | null;
    }
  >;
};

export type EntryMarks = Partial<
  Pick<TruckEntry, 'status' | 'lastReminderAt' | 'lastReminderMile'>
>;

const oid = (id: string) => new Types.ObjectId(id);
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** All access to the `maintenances` collection. Request-path methods are always scoped to one company. */
@Injectable()
export class MaintenancesRepository {
  constructor(
    @InjectModel(MODEL.Maintenance)
    private readonly maintenances: Model<Maintenance>,
  ) {}

  async list(companyId: string, query: ListQuery) {
    return findPaginated<Maintenance>(
      this.maintenances,
      query,
      MAINTENANCE_LIST,
      { companyId: oid(companyId) },
      { populate: POPULATE },
    );
  }

  /** Truck schedules across the company's maintenances, by status. */
  async truckStats(companyId: string) {
    const [stats] = await this.maintenances.aggregate<{
      total: number;
      upcoming: number;
      overdue: number;
    }>([
      { $match: { companyId: oid(companyId) } },
      { $unwind: '$statusPerTruck' },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          upcoming: {
            $sum: {
              $cond: [{ $eq: ['$statusPerTruck.status', 'upcoming'] }, 1, 0],
            },
          },
          overdue: {
            $sum: {
              $cond: [{ $eq: ['$statusPerTruck.status', 'overdue'] }, 1, 0],
            },
          },
        },
      },
      { $project: { _id: 0, total: 1, upcoming: 1, overdue: 1 } },
    ]);
    return stats ?? { total: 0, upcoming: 0, overdue: 0 };
  }

  async findInCompany(id: string, companyId: string) {
    return this.maintenances
      .findOne({ _id: id, companyId: oid(companyId) })
      .populate(POPULATE)
      .lean<Maintenance>();
  }

  /** The stored record, unpopulated, with its version, for computing an update. */
  async findRaw(id: string, companyId: string) {
    return this.maintenances
      .findOne({ _id: id, companyId: oid(companyId) })
      .lean<Maintenance & { __v?: number }>();
  }

  async create(
    data: MaintenanceFields,
    companyId: string,
    createdBy: string,
  ): Promise<Maintenance> {
    const created = await this.maintenances.create({
      ...data,
      companyId: oid(companyId),
      createdBy: oid(createdBy),
    });
    return (
      (await this.findInCompany(String(created._id), companyId)) ??
      created.toObject()
    );
  }

  /**
   * Writes a computed update only if the record still has the version it was read at, and moves the version on;
   * null when it changed or is gone (the caller tells which).
   */
  async replace(
    id: string,
    companyId: string,
    version: number | undefined,
    fields: MaintenanceFields,
    updatedBy: string,
  ) {
    return this.maintenances
      .findOneAndUpdate(
        {
          _id: id,
          companyId: oid(companyId),
          __v: version ?? { $exists: false },
        },
        { $set: { ...fields, updatedBy: oid(updatedBy) }, $inc: { __v: 1 } },
        { new: true, runValidators: true },
      )
      .populate(POPULATE)
      .lean<Maintenance>();
  }

  async delete(id: string, companyId: string): Promise<boolean> {
    return !!(await this.maintenances
      .findOneAndDelete({ _id: id, companyId: oid(companyId) })
      .lean());
  }

  /**
   * Maintenances with a due date within a year or a due mileage, in every company, streamed: used only by the
   * reminder job, which notifies each maintenance's own company.
   */
  due(now: Date): AsyncIterable<DueMaintenance> {
    return this.maintenances
      .find({
        $or: [
          {
            repeatBy: 'time',
            'statusPerTruck.nextDueDate': {
              $lte: new Date(now.getTime() + YEAR_MS),
            },
          },
          {
            repeatBy: 'mile',
            'statusPerTruck.nextDueMile': { $exists: true, $ne: null },
          },
        ],
      })
      .populate({
        path: 'statusPerTruck.truck',
        select: 'plateNumber totalMileage',
      })
      .lean<DueMaintenance[]>()
      .cursor({ batchSize: 100 });
  }

  /** Reminder bookkeeping on one truck entry; leaves the version and `updatedAt` alone so it never conflicts with an edit. */
  async markEntry(
    maintenanceId: Types.ObjectId,
    entryId: Types.ObjectId,
    marks: EntryMarks,
  ): Promise<void> {
    await this.maintenances.updateOne(
      { _id: maintenanceId, 'statusPerTruck._id': entryId },
      {
        $set: Object.fromEntries(
          Object.entries(marks).map(([key, value]) => [
            `statusPerTruck.$.${key}`,
            value,
          ]),
        ),
      },
      { timestamps: false },
    );
  }
}
