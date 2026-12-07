import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { Customer } from '../../entities/customer.schema.js';

const CUSTOMER_LIST: ListSpec = {
  filters: {
    name: 'string',
    phone: 'string',
    email: 'string',
    address: 'string',
    type: 'string',
    customerId: 'number',
    createdAt: 'date',
  },
  search: ['name', 'phone', 'email', 'address', 'type', 'feedback'],
};

const AUDIT = [
  { path: 'createdBy', select: 'name' },
  { path: 'updatedBy', select: 'name' },
];

export type CustomerChanges = Partial<
  Pick<Customer, 'name' | 'phone' | 'email' | 'address' | 'type' | 'feedback'>
>;

const oid = (id: string) => new Types.ObjectId(id);

/** All access to the `customers` collection, always within one company. Methods return plain records. */
@Injectable()
export class CustomersRepository {
  constructor(
    @InjectModel(MODEL.Customer) private readonly customers: Model<Customer>,
  ) {}

  async list(companyId: string, query: ListQuery) {
    return findPaginated<Customer>(
      this.customers,
      query,
      CUSTOMER_LIST,
      { companyId: oid(companyId) },
      { populate: AUDIT },
    );
  }

  async typeStats(companyId: string) {
    const scope = { companyId: oid(companyId) };
    const [total, shipper, receiver] = await Promise.all([
      this.customers.countDocuments(scope),
      this.customers.countDocuments({ ...scope, type: 'shipper' }),
      this.customers.countDocuments({ ...scope, type: 'receiver' }),
    ]);
    return { total, shipper, receiver };
  }

  async findInCompany(id: string, companyId: string) {
    return this.customers
      .findOne({ _id: id, companyId: oid(companyId) })
      .populate(AUDIT)
      .lean<Customer>();
  }

  async exists(id: string, companyId: string): Promise<boolean> {
    return !!(await this.customers.exists({
      _id: id,
      companyId: oid(companyId),
    }));
  }

  async emailTaken(
    email: string,
    companyId: string,
    exceptId?: string,
  ): Promise<boolean> {
    const filter = {
      email,
      companyId: oid(companyId),
      ...(exceptId ? { _id: { $ne: oid(exceptId) } } : {}),
    };
    return !!(await this.customers.exists(filter));
  }

  async create(
    data: CustomerChanges,
    companyId: string,
    createdBy: string,
  ): Promise<Customer> {
    const customer = await this.customers.create({
      ...data,
      companyId: oid(companyId),
      createdBy: oid(createdBy),
    });
    return customer.toObject();
  }

  async update(
    id: string,
    companyId: string,
    changes: CustomerChanges,
    updatedBy: string,
  ) {
    return this.customers
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId) },
        { $set: { ...changes, updatedBy: oid(updatedBy) } },
        { new: true, runValidators: true },
      )
      .lean<Customer>();
  }

  async delete(id: string, companyId: string): Promise<boolean> {
    return !!(await this.customers
      .findOneAndDelete({ _id: id, companyId: oid(companyId) })
      .lean());
  }
}
