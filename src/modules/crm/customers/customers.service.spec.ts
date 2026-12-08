import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  double,
  hex,
  oid,
  passThroughCache,
  record,
  tenantOf,
} from '../../../../test/support/unit.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import type { Customer } from '../entities/customer.schema.js';
import { CustomersService } from './customers.service.js';
import type { CreateCustomerDto } from './dto/customer.dto.js';
import { CustomersRepository } from './repository/customers.repository.js';

const customer = (over: Partial<Customer> = {}) =>
  record<Customer>({ _id: oid(), name: 'Shipper Co', ...over });

const body: CreateCustomerDto = {
  name: 'Shipper Co',
  phone: '1',
  email: 'c@shipper.test',
  address: 'Main St',
  type: 'shipper',
};

describe('CustomersService', () => {
  let customers: ReturnType<typeof double<CustomersRepository>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let service: CustomersService;

  beforeEach(() => {
    customers = double<CustomersRepository>();
    cache = passThroughCache();
    tenant = tenantOf({ role: 'admin' });
    companyId = tenant.companyId();
    service = new CustomersService(customers, cache, tenant);
  });

  it('lists the caller company customers with their type stats', async () => {
    customers.list = vi.fn(async () => ({
      results: 1,
      data: [customer()],
      paginationResult: {
        currentPage: 1,
        limit: 10,
        totalDocs: 1,
        totalPages: 1,
      },
      filter: {},
    }));
    customers.typeStats = vi.fn(async () => ({
      total: 1,
      shipper: 1,
      receiver: 0,
    }));
    const result = await service.list({});
    expect(customers.list).toHaveBeenCalledWith(companyId, {});
    expect(result.data).toHaveLength(1);
    expect(cache.wrap.mock.calls[0]?.slice(0, 2)).toEqual([
      CACHE.customers,
      companyId,
    ]);
  });

  it('findOne answers 404 for a customer outside the company', async () => {
    const id = hex();
    customers.findInCompany = vi.fn(async () => null);
    await expect(service.findOne(id)).rejects.toBeInstanceOf(NotFoundException);
    expect(customers.findInCompany).toHaveBeenCalledWith(id, companyId);
  });

  it('create refuses an email taken in the company', async () => {
    customers.emailTaken = vi.fn(async () => true);
    customers.create = vi.fn();
    await expect(service.create(body)).rejects.toThrow('Email already exists');
    expect(customers.emailTaken).toHaveBeenCalledWith(body.email, companyId);
    expect(customers.create).not.toHaveBeenCalled();
  });

  it('create stores the customer in the caller company and clears the cache', async () => {
    customers.emailTaken = vi.fn(async () => false);
    customers.create = vi.fn(async () => customer());
    await service.create(body);
    expect(customers.create).toHaveBeenCalledWith(
      body,
      companyId,
      tenant.user().id,
    );
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.customers);
  });

  it('create without an email skips the uniqueness check', async () => {
    customers.create = vi.fn(async () => customer());
    await service.create({ ...body, email: undefined });
    expect(customers.create).toHaveBeenCalled();
  });

  it('update answers 404 for a customer outside the company', async () => {
    const id = hex();
    customers.exists = vi.fn(async () => false);
    await expect(service.update(id, {})).rejects.toThrow(
      `Cannot update. No customer found with ID: ${id}`,
    );
  });

  it('update excludes the customer itself from the email check and drops undefined fields', async () => {
    const id = hex();
    customers.exists = vi.fn(async () => true);
    customers.emailTaken = vi.fn(async () => false);
    customers.update = vi.fn(async () => customer());
    await service.update(id, { email: 'n@x.test', name: undefined });
    expect(customers.emailTaken).toHaveBeenCalledWith(
      'n@x.test',
      companyId,
      id,
    );
    expect(customers.update.mock.calls[0]?.[2]).toEqual({ email: 'n@x.test' });
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.customers);
  });

  it('update refuses an email another customer has', async () => {
    customers.exists = vi.fn(async () => true);
    customers.emailTaken = vi.fn(async () => true);
    await expect(service.update(hex(), { email: 'n@x.test' })).rejects.toThrow(
      'Email already exists',
    );
  });

  it('remove answers 404 for a customer outside the company and keeps the cache', async () => {
    customers.delete = vi.fn(async () => false);
    await expect(service.remove(hex())).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(cache.invalidate).not.toHaveBeenCalled();
  });
});
