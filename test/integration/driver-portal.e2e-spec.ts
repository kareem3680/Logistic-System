import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Load } from '../../src/modules/dispatch/entities/load.schema.js';
import { LoadsRepository } from '../../src/modules/dispatch/loads/repository/loads.repository.js';
import { UsersRepository } from '../../src/modules/identity/users/repository/users.repository.js';
import { TransactionService } from '../../src/shared/database/transaction.service.js';
import {
  newId,
  repositoryHarness,
  type RepositoryHarness,
} from '../support/repositories.js';

describe('Driver portal repositories on MongoDB', () => {
  let h: RepositoryHarness;
  let loads: LoadsRepository;
  let users: UsersRepository;
  let tx: TransactionService;
  const companyA = newId();
  const companyB = newId();
  const actor = newId();
  const driver = new Types.ObjectId();
  const window = {
    from: new Date('2026-12-04T00:00:00.000Z'),
    to: new Date('2026-12-10T23:59:59.999Z'),
  };

  const addLoad = (
    companyId: string,
    loadId: string,
    driverId: Types.ObjectId,
  ): Promise<Load> =>
    tx.run((session) =>
      loads.create(
        {
          origin: { address: 'A' },
          DHO: { address: 'B' },
          destination: [{ address: 'C' }],
          pickupAt: new Date('2026-12-05T08:00:00.000Z'),
          completedAt: new Date('2026-12-06T08:00:00.000Z'),
          loadId,
          truckType: 'van',
          distanceMiles: 100,
          pricePerMile: 2,
          totalPrice: 200,
          driverId,
          truckId: new Types.ObjectId(),
          documents: [],
        },
        companyId,
        actor,
        session,
      ),
    );
  const close = (
    load: Load,
    status: 'delivered' | 'cancelled',
    createdAt: Date,
  ) =>
    h.connection
      .collection('loads')
      .updateOne({ _id: load._id }, { $set: { status, createdAt } });

  beforeAll(async () => {
    h = await repositoryHarness([LoadsRepository, UsersRepository]);
    loads = h.get(LoadsRepository);
    users = h.get(UsersRepository);
    tx = h.get(TransactionService);
  });
  afterAll(() => h.close());

  it('lists the driver’s open loads and the ones closed in the window, in the company only', async () => {
    await addLoad(companyA, 'OPEN', driver);
    await close(
      await addLoad(companyA, 'DONE-IN', driver),
      'delivered',
      new Date('2026-12-05T12:00:00.000Z'),
    );
    await close(
      await addLoad(companyA, 'DONE-OLD', driver),
      'delivered',
      new Date('2026-11-01T12:00:00.000Z'),
    );
    await addLoad(companyA, 'OTHER-DRIVER', new Types.ObjectId());
    await addLoad(companyB, 'OTHER-COMPANY', driver);
    const result = await loads.listForDriver(companyA, driver, {}, window);
    expect(result.data.map((l) => l.loadId).sort()).toEqual([
      'DONE-IN',
      'OPEN',
    ]);
  });

  it('documents and appointment times change only the load assigned to that driver', async () => {
    const load = await addLoad(companyA, 'APPT', driver);
    const id = String(load._id);
    const doc = { fileId: 'f', viewLink: 'v', downloadLink: 'd' };
    const someoneElse = new Types.ObjectId();
    expect(await loads.isAssignedTo(id, companyA, someoneElse)).toBe(false);
    expect(await loads.isAssignedTo(id, companyB, driver)).toBe(false);
    expect(
      await loads.addDriverDocuments(id, companyA, someoneElse, [doc], actor),
    ).toBeNull();
    expect(
      (await loads.addDriverDocuments(id, companyA, driver, [doc], actor))
        ?.documentsForDriver,
    ).toEqual([expect.objectContaining(doc)]);
    const at = new Date('2026-12-08T09:00:00.000Z');
    expect(
      await loads.setAppointment(
        id,
        companyA,
        someoneElse,
        { leftShipper: at },
        actor,
      ),
    ).toBeNull();
    expect(
      (
        await loads.setAppointment(
          id,
          companyA,
          driver,
          { leftShipper: at },
          actor,
        )
      )?.leftShipper,
    ).toEqual(at);
  });

  it('a device token belongs to one user, and each user keeps the 10 newest', async () => {
    const make = (email: string) =>
      users.create({
        name: 'Token User',
        email,
        role: 'driver',
        password: 'Password123',
        companyId: new Types.ObjectId(companyA),
      });
    const a = await make('token-a@portal.test');
    const b = await make('token-b@portal.test');
    await users.addFcmToken(String(a._id), 'shared');
    expect(await users.addFcmToken(String(b._id), 'shared')).toEqual([
      'shared',
    ]);
    expect(await users.addFcmToken(String(a._id), 'own')).toEqual(['own']);

    for (let i = 0; i < 12; i++)
      await users.addFcmToken(String(b._id), `t${i}`);
    const tokens = await users.addFcmToken(String(b._id), 't11');
    expect(tokens).toHaveLength(10);
    expect(tokens.at(-1)).toBe('t11');
    expect(tokens).not.toContain('shared');
  });
});
