import { BadRequestException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  double,
  oid,
  passThroughCache,
} from '../../../../test/support/unit.js';
import { UsersRepository } from '../users/repository/users.repository.js';
import { CompaniesService } from './companies.service.js';
import {
  CompaniesRepository,
  type CompanyRecord,
} from './repository/companies.repository.js';

const company = (over: Partial<CompanyRecord> = {}): CompanyRecord =>
  ({
    _id: oid(),
    name: 'Acme',
    email: 'a@acme.test',
    phone: '1',
    active: true,
    ...over,
  }) as CompanyRecord;

describe('CompaniesService', () => {
  let companies: ReturnType<typeof double<CompaniesRepository>>;
  let users: ReturnType<typeof double<UsersRepository>>;
  let cache: ReturnType<typeof passThroughCache>;
  let service: CompaniesService;

  beforeEach(() => {
    companies = double<CompaniesRepository>();
    users = double<UsersRepository>();
    cache = passThroughCache();
    service = new CompaniesService(companies, users, cache);
  });

  it('lists companies with their user counts and the total', async () => {
    const a = company();
    const b = company({ name: 'Beta' });
    companies.list = vi.fn(async () => ({
      results: 2,
      data: [a, b],
      paginationResult: {
        currentPage: 1,
        limit: 10,
        totalDocs: 2,
        totalPages: 1,
      },
      filter: {},
    }));
    users.countByCompany = vi.fn(async () => new Map([[String(a._id), 3]]));
    const result = await service.list({});
    expect(result.totalUsers).toBe(3);
    expect(result.data.map((c) => c.usersCount)).toEqual([3, 0]);
  });

  it('findOne answers 404 for an unknown company', async () => {
    companies.findById = vi.fn(async () => null);
    await expect(service.findOne(String(oid()))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('update refuses a name another company has and changes nothing', async () => {
    const current = company();
    companies.findById = vi.fn(async () => current);
    companies.isTaken = vi.fn(async () => true);
    companies.update = vi.fn();
    await expect(
      service.update('actor', String(current._id), { name: 'Taken' }),
    ).rejects.toThrow('Company name already exists');
    expect(companies.update).not.toHaveBeenCalled();
  });

  it('update without real changes writes nothing and keeps the cache', async () => {
    const current = company();
    companies.findById = vi.fn(async () => current);
    companies.update = vi.fn();
    await service.update('actor', String(current._id), {
      name: 'Acme',
      phone: '1',
    });
    expect(companies.update).not.toHaveBeenCalled();
    expect(cache.invalidate).not.toHaveBeenCalled();
  });

  it('update writes only the changed fields and invalidates the platform cache', async () => {
    const current = company();
    companies.findById = vi.fn(async () => current);
    companies.isTaken = vi.fn(async () => false);
    companies.update = vi.fn(async () => company({ email: 'new@acme.test' }));
    await service.update('actor', String(current._id), {
      name: 'Acme',
      email: 'new@acme.test',
    });
    expect(companies.update).toHaveBeenCalledWith(
      String(current._id),
      { email: 'new@acme.test' },
      'actor',
    );
    expect(cache.invalidate).toHaveBeenCalled();
  });

  it('setActive cascades to the users, and refuses a no-op', async () => {
    const current = company();
    companies.exists = vi.fn(async () => true);
    const { createdBy: _c, updatedBy: _u, ...stored } = current;
    companies.setActive = vi.fn(async () => stored);
    users.setActiveForCompany = vi.fn(async () => undefined);
    await service.setActive(String(current._id), false);
    expect(users.setActiveForCompany).toHaveBeenCalledWith(current._id, false);

    companies.setActive = vi.fn(async () => null);
    await expect(
      service.setActive(String(current._id), true),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('setActive answers 404 for an unknown company', async () => {
    companies.exists = vi.fn(async () => false);
    await expect(service.setActive(String(oid()), true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
