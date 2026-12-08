import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotificationsRepository } from '../../src/modules/communication/notifications/repository/notifications.repository.js';
import { CustomersRepository } from '../../src/modules/crm/customers/repository/customers.repository.js';
import { UsersRepository } from '../../src/modules/identity/users/repository/users.repository.js';
import { PalettesRepository } from '../../src/modules/workspace/palettes/repository/palettes.repository.js';
import {
  newId,
  repositoryHarness,
  type RepositoryHarness,
} from '../support/repositories.js';

describe('Company-scoped repositories on MongoDB', () => {
  let h: RepositoryHarness;
  let customers: CustomersRepository;
  let palettes: PalettesRepository;
  let notifications: NotificationsRepository;
  let users: UsersRepository;
  const companyA = newId();
  const companyB = newId();
  const actor = newId();

  beforeAll(async () => {
    h = await repositoryHarness([
      CustomersRepository,
      PalettesRepository,
      NotificationsRepository,
      UsersRepository,
    ]);
    customers = h.get(CustomersRepository);
    palettes = h.get(PalettesRepository);
    notifications = h.get(NotificationsRepository);
    users = h.get(UsersRepository);
  });
  afterAll(() => h.close());

  it('customers are read, changed and deleted only within their company', async () => {
    const customer = await customers.create(
      {
        name: 'Shipper Co',
        phone: '1',
        address: 'A',
        type: 'shipper',
        email: 'c@a.test',
      },
      companyA,
      actor,
    );
    const id = String(customer._id);
    expect(await customers.findInCompany(id, companyB)).toBeNull();
    expect(await customers.exists(id, companyB)).toBe(false);
    expect(
      await customers.update(id, companyB, { name: 'Taken Over' }, actor),
    ).toBeNull();
    expect(await customers.delete(id, companyB)).toBe(false);
    expect(await customers.emailTaken('c@a.test', companyA)).toBe(true);
    expect(await customers.emailTaken('c@a.test', companyA, id)).toBe(false);
    expect(await customers.typeStats(companyB)).toMatchObject({ total: 0 });
    expect(await customers.delete(id, companyA)).toBe(true);
  });

  it('activating a palette deactivates only the others of the same company', async () => {
    const a1 = await palettes.create(
      { mode: 'dark', active: true },
      companyA,
      actor,
    );
    const a2 = await palettes.create({ mode: 'light' }, companyA, actor);
    const b1 = await palettes.create(
      { mode: 'dark', active: true },
      companyB,
      actor,
    );
    await palettes.deactivateOthers(companyA, actor, String(a2._id));
    expect(
      (await palettes.findInCompany(String(a1._id), companyA))?.active,
    ).toBe(false);
    expect(
      (await palettes.findInCompany(String(b1._id), companyB))?.active,
    ).toBe(true);
    expect(await palettes.findInCompany(String(b1._id), companyA)).toBeNull();
  });

  it('notifications reach readers by id or role in their company, with per-reader read state', async () => {
    const reader = { id: newId(), role: 'driver', companyId: companyA };
    const other = { id: newId(), role: 'driver', companyId: companyA };
    const outsider = { id: reader.id, role: 'driver', companyId: companyB };
    const byRole = await notifications.create(
      { title: 'Role', message: 'M', toRole: ['driver'] },
      companyA,
    );
    await notifications.create(
      { title: 'Direct', message: 'M', toUser: [reader.id] },
      companyA,
    );
    await notifications.create(
      { title: 'Admins', message: 'M', toRole: ['admin'] },
      companyA,
    );

    const titles = async (r: typeof reader, status?: string) =>
      (await notifications.list(r, status ? { status } : {})).data
        .map((n) => n.title)
        .sort();
    expect(await titles(reader)).toEqual(['Direct', 'Role']);
    expect(await titles(other)).toEqual(['Role']);
    expect(await titles(outsider)).toEqual([]);

    expect(
      await notifications.markRead(String(byRole._id), outsider),
    ).toBeNull();
    expect(
      await notifications.markRead(String(byRole._id), reader),
    ).not.toBeNull();
    expect(await titles(reader, 'read')).toEqual(['Role']);
    expect(await titles(other, 'unread')).toEqual(['Role']);
    expect(await notifications.markAllRead(reader)).toBe(1);
    expect(await titles(reader, 'unread')).toEqual([]);
  });

  it('recipients and recipient counts stay within the company', async () => {
    const a = await users.create({
      name: 'Driver A',
      email: 'driver-a@scoped.test',
      role: 'driver',
      password: 'Password123',
      companyId: new Types.ObjectId(companyA),
    });
    expect(await users.countInCompanyByIds([String(a._id)], companyA)).toBe(1);
    expect(await users.countInCompanyByIds([String(a._id)], companyB)).toBe(0);
    expect(
      (await users.recipients(companyA, [], ['driver'])).map((u) =>
        String(u._id),
      ),
    ).toEqual([String(a._id)]);
    expect(
      await users.recipients(companyB, [String(a._id)], ['driver']),
    ).toEqual([]);
  });
});
