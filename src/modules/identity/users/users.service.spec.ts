import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  double,
  hex,
  oid,
  passThroughCache,
  record,
} from '../../../../test/support/unit.js';
import type { AuthUser } from '../../../common/interfaces/user.interface.js';
import type { EmailService } from '../../../shared/email/email.service.js';
import { DriversRepository } from '../../fleet/drivers/repository/drivers.repository.js';
import { CompaniesRepository } from '../companies/repository/companies.repository.js';
import type { User } from '../entities/user.schema.js';
import { UsersRepository } from './repository/users.repository.js';
import { UsersService } from './users.service.js';

const admin: AuthUser = {
  id: hex(),
  name: 'Admin',
  email: 'a@x.test',
  role: 'admin',
  companyId: hex(),
};
const root: AuthUser = {
  id: hex(),
  name: 'Root',
  email: 'r@x.test',
  role: 'super-admin',
  companyId: null,
};
const newUser = {
  name: 'New',
  email: 'new@x.test',
  phone: '1',
  password: 'Secret123',
  passwordConfirmation: 'Secret123',
};

describe('UsersService', () => {
  let users: ReturnType<typeof double<UsersRepository>>;
  let companies: ReturnType<typeof double<CompaniesRepository>>;
  let drivers: ReturnType<typeof double<DriversRepository>>;
  let email: ReturnType<typeof double<EmailService>>;
  let cache: ReturnType<typeof passThroughCache>;
  let service: UsersService;

  beforeEach(() => {
    users = double<UsersRepository>({
      emailTaken: vi.fn(async () => false),
      create: vi.fn(async (data) =>
        record<User>({ ...data, _id: oid(), password: 'hash' }),
      ),
    });
    companies = double<CompaniesRepository>();
    drivers = double<DriversRepository>();
    email = double<EmailService>({ sendInBackground: vi.fn() });
    cache = passThroughCache();
    service = new UsersService(users, companies, drivers, email, cache);
  });

  describe('create', () => {
    it("puts an admin's user in the admin's company, whatever the body says, and never returns the password", async () => {
      const result = await service.create(admin, {
        ...newUser,
        companyId: hex(),
      });
      expect(String(users.create.mock.calls[0]?.[0].companyId)).toBe(
        admin.companyId,
      );
      expect(result).not.toHaveProperty('password');
      expect(email.sendInBackground).toHaveBeenCalledWith(
        'new@x.test',
        'Welcome to Logistics System',
        expect.any(String),
      );
    });

    it('refuses the super-admin role', async () => {
      await expect(
        service.create(admin, { ...newUser, role: 'super-admin' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(users.create).not.toHaveBeenCalled();
    });

    it('a super-admin must name an active company', async () => {
      await expect(service.create(root, newUser)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      companies.existsActive = vi.fn(async () => false);
      await expect(
        service.create(root, { ...newUser, companyId: hex() }),
      ).rejects.toBeInstanceOf(NotFoundException);
      companies.existsActive = vi.fn(async () => true);
      const companyId = hex();
      await service.create(root, { ...newUser, companyId });
      expect(String(users.create.mock.calls[0]?.[0].companyId)).toBe(companyId);
    });

    it('refuses an email in use (409)', async () => {
      users.emailTaken = vi.fn(async () => true);
      await expect(service.create(admin, newUser)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  it('a caller without a company is refused', async () => {
    users.findInCompany = vi.fn();
    await expect(
      service.list({ ...admin, companyId: null }, {}),
    ).rejects.toThrow('Company context is missing');
    await expect(
      service.findOne({ ...admin, companyId: null }, hex()),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reads and changes users only within the caller company', async () => {
    users.findInCompany = vi.fn(async () => null);
    const id = hex();
    await expect(service.findOne(admin, id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(users.findInCompany).toHaveBeenCalledWith(id, admin.companyId);

    users.updateRole = vi.fn(async () => null);
    await expect(
      service.updateRole(admin, id, { role: 'employee' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(users.updateRole).toHaveBeenCalledWith(id, admin.companyId, {
      role: 'employee',
    });
  });

  it('deactivating a driver user also takes the driver off duty', async () => {
    const user = record<User>({ _id: oid(), role: 'driver' });
    users.setActive = vi.fn(async () => user);
    drivers.setStatusForUser = vi.fn(async () => undefined);
    await service.setActive(admin, String(user._id), false);
    expect(drivers.setStatusForUser).toHaveBeenCalledWith(
      user._id,
      admin.companyId,
      'inactive',
    );
    expect(cache.invalidate).toHaveBeenCalledWith(admin.companyId, 'drivers');
  });

  it('activating a non-driver leaves drivers alone; an unknown user is a 404', async () => {
    users.setActive = vi.fn(async () =>
      record<User>({ _id: oid(), role: 'employee' }),
    );
    await service.setActive(admin, hex(), true);
    users.setActive = vi.fn(async () => null);
    await expect(service.setActive(admin, hex(), true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('updateMe refuses an email another user has and drops undefined fields', async () => {
    users.emailTaken = vi.fn(async () => true);
    await expect(
      service.updateMe(hex(), { email: 'taken@x.test' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    users.emailTaken = vi.fn(async () => false);
    users.updateProfile = vi.fn(async () =>
      record<User>({ _id: oid(), name: 'Me' }),
    );
    await service.updateMe('me', { name: 'Me', phone: undefined });
    expect(users.updateProfile).toHaveBeenCalledWith('me', { name: 'Me' });
  });

  it('me answers 404 for a deleted user', async () => {
    users.findById = vi.fn(async () => null);
    await expect(service.me(hex())).rejects.toBeInstanceOf(NotFoundException);
  });
});
