import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type ClientSession, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { Truck } from '../../entities/truck.schema.js';

const TRUCK_LIST: ListSpec = {
  filters: {
    plateNumber: 'string',
    model: 'string',
    source: 'string',
    type: 'string',
    year: 'number',
    capacity: 'number',
    fuelPerMile: 'number',
    totalMileage: 'number',
    status: 'string',
    assignedDriver: 'objectId',
    truckId: 'number',
    createdAt: 'date',
  },
  search: ['plateNumber', 'model', 'source', 'type', 'status'],
};

const POPULATE = [
  { path: 'assignedDriver', select: 'name driverId' },
  { path: 'createdBy', select: 'name' },
  { path: 'updatedBy', select: 'name' },
];

export type TruckChanges = Partial<
  Pick<
    Truck,
    | 'plateNumber'
    | 'model'
    | 'type'
    | 'source'
    | 'year'
    | 'totalMileage'
    | 'capacity'
    | 'fuelPerMile'
    | 'status'
  >
> & { assignedDriver?: Types.ObjectId };

const oid = (id: string) => new Types.ObjectId(id);

/** All access to the `trucks` collection, always within one company. Methods return plain records. */
@Injectable()
export class TrucksRepository {
  constructor(
    @InjectModel(MODEL.Truck) private readonly trucks: Model<Truck>,
  ) {}

  async list(companyId: string, query: ListQuery) {
    return findPaginated<Truck>(
      this.trucks,
      query,
      TRUCK_LIST,
      { companyId: oid(companyId) },
      { populate: POPULATE },
    );
  }

  async statusStats(companyId: string) {
    const scope = { companyId: oid(companyId) };
    const [total, available, busy, inactive] = await Promise.all([
      this.trucks.countDocuments(scope),
      this.trucks.countDocuments({ ...scope, status: 'available' }),
      this.trucks.countDocuments({ ...scope, status: 'busy' }),
      this.trucks.countDocuments({ ...scope, status: 'inactive' }),
    ]);
    return { total, available, busy, inactive };
  }

  async findInCompany(id: string, companyId: string) {
    return this.trucks
      .findOne({ _id: id, companyId: oid(companyId) })
      .populate(POPULATE)
      .lean<Truck>();
  }

  /** Plate numbers of the given trucks that belong to the company, by truck id; trucks elsewhere are left out. */
  async platesInCompany(
    ids: readonly string[],
    companyId: string,
  ): Promise<Map<string, string>> {
    const trucks = await this.trucks
      .find({
        _id: { $in: ids.map(oid) },
        companyId: oid(companyId),
      })
      .select('plateNumber')
      .lean<Pick<Truck, '_id' | 'plateNumber'>[]>();
    return new Map(trucks.map((t) => [String(t._id), t.plateNumber]));
  }

  /** The truck's status, or null when it is not in the company. */
  async statusOf(
    id: string,
    companyId: string,
  ): Promise<Truck['status'] | null> {
    const truck = await this.trucks
      .findOne({ _id: id, companyId: oid(companyId) })
      .select('status')
      .lean<Truck>();
    return truck ? truck.status : null;
  }

  async plateTaken(
    plateNumber: string,
    companyId: string,
    exceptId?: string,
  ): Promise<boolean> {
    const filter = {
      plateNumber,
      companyId: oid(companyId),
      ...(exceptId ? { _id: { $ne: oid(exceptId) } } : {}),
    };
    return !!(await this.trucks.exists(filter));
  }

  async create(
    data: TruckChanges,
    companyId: string,
    createdBy: string,
  ): Promise<Truck> {
    const truck = await this.trucks.create({
      ...data,
      companyId: oid(companyId),
      createdBy: oid(createdBy),
    });
    return truck.toObject();
  }

  async update(
    id: string,
    companyId: string,
    changes: TruckChanges,
    updatedBy: string,
  ) {
    return this.trucks
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId) },
        { $set: { ...changes, updatedBy: oid(updatedBy) } },
        { new: true, runValidators: true },
      )
      .lean<Truck>();
  }

  async delete(id: string, companyId: string): Promise<boolean> {
    return !!(await this.trucks
      .findOneAndDelete({ _id: id, companyId: oid(companyId) })
      .lean());
  }

  /** Marks an available truck busy with a driver, atomically; null when the truck is not available in the company. */
  async claim(
    id: string,
    companyId: string,
    driverId: string,
    by: string,
    session: ClientSession,
  ) {
    return this.trucks
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(id),
          companyId: new Types.ObjectId(companyId),
          status: 'available',
        },
        {
          $set: {
            status: 'busy',
            assignedDriver: new Types.ObjectId(driverId),
            updatedBy: new Types.ObjectId(by),
          },
        },
        { new: true, session },
      )
      .lean<Truck>();
  }

  /** Frees the truck; a delivered load adds its miles to the truck's mileage. */
  async release(
    id: Types.ObjectId,
    companyId: string,
    by: string,
    addMiles: number,
    session: ClientSession,
  ): Promise<void> {
    await this.trucks.updateOne(
      { _id: id, companyId: new Types.ObjectId(companyId) },
      {
        $set: {
          status: 'available',
          assignedDriver: null,
          updatedBy: new Types.ObjectId(by),
        },
        ...(addMiles ? { $inc: { totalMileage: addMiles } } : {}),
      },
      { session },
    );
  }

  /** The truck with its driver's pay details, for the truck summary. */
  async findForSummary(id: string, companyId: string) {
    return this.trucks
      .findOne({ _id: oid(id), companyId: oid(companyId) })
      .populate({
        path: 'assignedDriver',
        select: 'driverId name phone pricePerMile capacity year',
      })
      .lean<Truck>();
  }

  async listForSummary(companyId: string) {
    return this.trucks
      .find({ companyId: oid(companyId) })
      .select('truckId plateNumber fuelPerMile source')
      .lean<
        Pick<
          Truck,
          '_id' | 'truckId' | 'plateNumber' | 'fuelPerMile' | 'source'
        >[]
      >();
  }
}
