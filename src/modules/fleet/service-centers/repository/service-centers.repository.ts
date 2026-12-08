import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { ServiceCenter } from '../../entities/service-center.schema.js';

const SERVICE_CENTER_LIST: ListSpec = {
  filters: {
    name: 'string',
    city: 'string',
    state: 'string',
    phone: 'string',
    email: 'string',
    active: 'boolean',
    services: 'string',
    createdAt: 'date',
  },
  search: [
    'name',
    'city',
    'state',
    'address',
    'phone',
    'email',
    'availability',
    'notes',
  ],
};

const AUDIT = [
  { path: 'createdBy', select: 'name' },
  { path: 'updatedBy', select: 'name' },
];

export type ServiceCenterChanges = Partial<
  Pick<
    ServiceCenter,
    | 'name'
    | 'city'
    | 'state'
    | 'address'
    | 'phone'
    | 'email'
    | 'active'
    | 'availability'
    | 'services'
    | 'notes'
  > & { location: { type: 'Point'; coordinates: [number, number] } }
>;

export interface ServiceCenterStats {
  total: number;
  active: number;
  inactive: number;
  uniqueCities: number;
  avgServicesPerCenter: number;
}

const oid = (id: string) => new Types.ObjectId(id);

/** All access to the `servicecenters` collection, always within one company. Methods return plain records. */
@Injectable()
export class ServiceCentersRepository {
  constructor(
    @InjectModel(MODEL.ServiceCenter)
    private readonly centers: Model<ServiceCenter>,
  ) {}

  async list(companyId: string, query: ListQuery) {
    return findPaginated<ServiceCenter>(
      this.centers,
      query,
      SERVICE_CENTER_LIST,
      { companyId: oid(companyId) },
      { populate: AUDIT },
    );
  }

  async activeStats(companyId: string) {
    const scope = { companyId: oid(companyId) };
    const [total, active, inactive] = await Promise.all([
      this.centers.countDocuments(scope),
      this.centers.countDocuments({ ...scope, active: true }),
      this.centers.countDocuments({ ...scope, active: false }),
    ]);
    return { total, active, inactive };
  }

  /** The legacy `/stats` aggregate, for one company. */
  async stats(companyId: string): Promise<ServiceCenterStats> {
    const [stats] = await this.centers.aggregate<ServiceCenterStats>([
      { $match: { companyId: oid(companyId) } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ['$active', true] }, 1, 0] } },
          inactive: { $sum: { $cond: [{ $eq: ['$active', false] }, 1, 0] } },
          byCity: { $push: '$city' },
          servicesCount: { $sum: { $size: { $ifNull: ['$services', []] } } },
        },
      },
      {
        $project: {
          _id: 0,
          total: 1,
          active: 1,
          inactive: 1,
          uniqueCities: { $size: { $setUnion: ['$byCity', []] } },
          avgServicesPerCenter: {
            $cond: [
              { $eq: ['$total', 0] },
              0,
              { $divide: ['$servicesCount', '$total'] },
            ],
          },
        },
      },
    ]);
    return (
      stats ?? {
        total: 0,
        active: 0,
        inactive: 0,
        uniqueCities: 0,
        avgServicesPerCenter: 0,
      }
    );
  }

  async findInCompany(id: string, companyId: string) {
    return this.centers
      .findOne({ _id: id, companyId: oid(companyId) })
      .populate(AUDIT)
      .lean<ServiceCenter>();
  }

  async exists(id: string, companyId: string): Promise<boolean> {
    return !!(await this.centers.exists({
      _id: id,
      companyId: oid(companyId),
    }));
  }

  async create(
    data: ServiceCenterChanges,
    companyId: string,
    createdBy: string,
  ): Promise<ServiceCenter> {
    const created = await this.centers.create({
      ...data,
      companyId: oid(companyId),
      createdBy: oid(createdBy),
    });
    return (
      (await this.findInCompany(String(created._id), companyId)) ??
      created.toObject()
    );
  }

  async update(
    id: string,
    companyId: string,
    changes: ServiceCenterChanges,
    updatedBy: string,
  ) {
    return this.centers
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId) },
        { $set: { ...changes, updatedBy: oid(updatedBy) } },
        { new: true, runValidators: true },
      )
      .populate(AUDIT)
      .lean<ServiceCenter>();
  }

  async delete(id: string, companyId: string): Promise<boolean> {
    return !!(await this.centers
      .findOneAndDelete({ _id: id, companyId: oid(companyId) })
      .lean());
  }
}
