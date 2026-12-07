import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { Company } from '../../entities/company.schema.js';

const COMPANY_LIST: ListSpec = {
  filters: {
    name: 'string',
    email: 'string',
    phone: 'string',
    active: 'boolean',
  },
  search: ['name', 'email', 'phone'],
};

const AUDIT_FIELDS = [
  { path: 'createdBy', select: 'name' },
  { path: 'updatedBy', select: 'name' },
];

interface NamedRef {
  _id: Types.ObjectId;
  name?: string;
}

/** A company with `createdBy`/`updatedBy` populated to the user's name. */
export type CompanyRecord = Omit<Company, 'createdBy' | 'updatedBy'> & {
  createdBy?: NamedRef | null;
  updatedBy?: NamedRef | null;
};

/** All access to the `companies` collection. Methods return plain records, never Mongoose documents. */
@Injectable()
export class CompaniesRepository {
  constructor(
    @InjectModel(MODEL.Company) private readonly companies: Model<Company>,
  ) {}

  async create(
    data: Pick<Company, 'name' | 'email'> & Partial<Pick<Company, 'phone'>>,
    createdBy: string,
  ) {
    const company = await this.companies.create({
      ...data,
      createdBy: new Types.ObjectId(createdBy),
    });
    return this.findById(String(company._id));
  }

  async findById(id: string) {
    return this.companies
      .findById(id)
      .populate(AUDIT_FIELDS)
      .lean<CompanyRecord>();
  }

  async list(query: ListQuery) {
    return findPaginated<Company, CompanyRecord>(
      this.companies,
      query,
      COMPANY_LIST,
      {},
      { populate: AUDIT_FIELDS },
    );
  }

  async existsActive(id: string): Promise<boolean> {
    return !!(await this.companies.exists({ _id: id, active: true }));
  }

  async isTaken(
    field: 'name' | 'email',
    value: string,
    exceptId: string,
  ): Promise<boolean> {
    return !!(await this.companies.exists({
      [field]: value,
      _id: { $ne: new Types.ObjectId(exceptId) },
    }));
  }

  async update(
    id: string,
    changes: Partial<Pick<Company, 'name' | 'email' | 'phone'>>,
    updatedBy: string,
  ) {
    return this.companies
      .findByIdAndUpdate(
        id,
        { $set: { ...changes, updatedBy: new Types.ObjectId(updatedBy) } },
        { new: true, runValidators: true },
      )
      .populate(AUDIT_FIELDS)
      .lean<CompanyRecord>();
  }

  /** Sets `active` only when it differs; null when the company is missing or already in that state. */
  async setActive(id: string, active: boolean) {
    return this.companies
      .findOneAndUpdate(
        { _id: id, active: { $ne: active } },
        { $set: { active } },
        { new: true },
      )
      .lean<Company>();
  }

  async exists(id: string): Promise<boolean> {
    return !!(await this.companies.exists({ _id: id }));
  }
}
