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
import type { Driver } from '../../entities/driver.schema.js';

const DRIVER_LIST: ListSpec = {
  filters: {
    name: 'string',
    email: 'string',
    phone: 'string',
    licenseNumber: 'string',
    status: 'string',
    toggle: 'boolean',
    pricePerMile: 'number',
    currency: 'string',
    assignedTruck: 'objectId',
    driverId: 'number',
    hireDate: 'date',
    user: 'objectId',
    createdAt: 'date',
  },
  search: ['name', 'email', 'phone', 'licenseNumber', 'status', 'currency'],
};

const POPULATE = [
  { path: 'createdBy', select: 'name' },
  { path: 'updatedBy', select: 'name' },
  { path: 'assignedTruck', select: 'plateNumber' },
];

export type DriverChanges = Partial<
  Pick<
    Driver,
    | 'name'
    | 'email'
    | 'phone'
    | 'licenseNumber'
    | 'status'
    | 'toggle'
    | 'pricePerMile'
    | 'currency'
    | 'hireDate'
  >
> & { assignedTruck?: Types.ObjectId; user?: Types.ObjectId };

const oid = (id: string) => new Types.ObjectId(id);

/** All access to the `drivers` collection, always within one company. Methods return plain records. */
@Injectable()
export class DriversRepository {
  constructor(
    @InjectModel(MODEL.Driver) private readonly drivers: Model<Driver>,
  ) {}

  async list(companyId: string, query: ListQuery) {
    return findPaginated<Driver>(
      this.drivers,
      query,
      DRIVER_LIST,
      { companyId: oid(companyId) },
      { populate: POPULATE },
    );
  }

  async statusStats(companyId: string) {
    const scope = { companyId: oid(companyId) };
    const [total, available, busy, inactive] = await Promise.all([
      this.drivers.countDocuments(scope),
      this.drivers.countDocuments({ ...scope, status: 'available' }),
      this.drivers.countDocuments({ ...scope, status: 'busy' }),
      this.drivers.countDocuments({ ...scope, status: 'inactive' }),
    ]);
    return { total, available, busy, inactive };
  }

  async findInCompany(id: string, companyId: string) {
    return this.drivers
      .findOne({ _id: id, companyId: oid(companyId) })
      .populate(POPULATE)
      .lean<Driver>();
  }

  /** The driver profile of a signed-in user, with the truck the pay check shows. */
  async findByUser(userId: string, companyId: string) {
    return this.drivers
      .findOne({ user: oid(userId), companyId: oid(companyId) })
      .populate({
        path: 'assignedTruck',
        select: 'year capacity plateNumber type',
      })
      .lean<Driver>();
  }

  async exists(id: string, companyId: string): Promise<boolean> {
    return !!(await this.drivers.exists({
      _id: id,
      companyId: oid(companyId),
    }));
  }

  /** The driver's status, or null when it is not in the company. */
  async statusOf(
    id: string,
    companyId: string,
  ): Promise<Driver['status'] | null> {
    const driver = await this.drivers
      .findOne({ _id: id, companyId: oid(companyId) })
      .select('status')
      .lean<Driver>();
    return driver ? driver.status : null;
  }

  /** Whether another driver of the company already has this email, license number or user. */
  async taken(
    field: 'email' | 'licenseNumber' | 'user',
    value: string,
    companyId: string,
    exceptId?: string,
  ) {
    const filter = {
      [field]: field === 'user' ? oid(value) : value,
      companyId: oid(companyId),
      ...(exceptId ? { _id: { $ne: oid(exceptId) } } : {}),
    };
    return !!(await this.drivers.exists(filter));
  }

  async create(
    data: DriverChanges,
    companyId: string,
    createdBy: string,
  ): Promise<Driver> {
    const driver = await this.drivers.create({
      ...data,
      companyId: oid(companyId),
      createdBy: oid(createdBy),
    });
    return driver.toObject();
  }

  /** Applies the changes and appends any new documents, in one atomic update. */
  async update(
    id: string,
    companyId: string,
    changes: DriverChanges,
    updatedBy: string,
    documents: StoredDocument[] = [],
  ) {
    const uploadedAt = new Date();
    return this.drivers
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId) },
        {
          $set: { ...changes, updatedBy: oid(updatedBy) },
          ...(documents.length
            ? {
                $push: {
                  documents: {
                    $each: documents.map((d) => ({ ...d, uploadedAt })),
                  },
                },
              }
            : {}),
        },
        { new: true, runValidators: true },
      )
      .lean<Driver>();
  }

  async delete(id: string, companyId: string): Promise<boolean> {
    return !!(await this.drivers
      .findOneAndDelete({ _id: id, companyId: oid(companyId) })
      .lean());
  }

  async setStatusForUser(
    userId: Types.ObjectId,
    companyId: string,
    status: Driver['status'],
  ): Promise<void> {
    await this.drivers.updateOne(
      { user: userId, companyId: oid(companyId) },
      { $set: { status } },
    );
  }

  /** Marks an available driver busy on a truck, atomically; null when the driver is not available in the company. */
  async claim(
    id: string,
    companyId: string,
    truckId: string,
    by: string,
    session: ClientSession,
  ) {
    return this.drivers
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(id),
          companyId: new Types.ObjectId(companyId),
          status: 'available',
        },
        {
          $set: {
            status: 'busy',
            assignedTruck: new Types.ObjectId(truckId),
            updatedBy: new Types.ObjectId(by),
          },
        },
        { new: true, session },
      )
      .lean<Driver>();
  }

  async release(
    id: Types.ObjectId,
    companyId: string,
    by: string,
    session: ClientSession,
  ): Promise<void> {
    await this.drivers.updateOne(
      { _id: id, companyId: new Types.ObjectId(companyId) },
      {
        $set: {
          status: 'available',
          assignedTruck: null,
          updatedBy: new Types.ObjectId(by),
        },
      },
      { session },
    );
  }

  /** The driver profile of a user of the company, if any. */
  async idOfUser(
    userId: string,
    companyId: string,
  ): Promise<Types.ObjectId | null> {
    const driver = await this.drivers
      .findOne({
        user: new Types.ObjectId(userId),
        companyId: new Types.ObjectId(companyId),
      })
      .select('_id')
      .lean<{ _id: Types.ObjectId }>();
    return driver?._id ?? null;
  }
}
