import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DriversRepository } from '../../src/modules/fleet/drivers/repository/drivers.repository.js';
import { TrucksRepository } from '../../src/modules/fleet/trucks/repository/trucks.repository.js';
import { TransactionService } from '../../src/shared/database/transaction.service.js';
import {
  newId,
  repositoryHarness,
  type RepositoryHarness,
} from '../support/repositories.js';

describe('Fleet repositories on MongoDB', () => {
  let h: RepositoryHarness;
  let drivers: DriversRepository;
  let trucks: TrucksRepository;
  let tx: TransactionService;
  const companyA = newId();
  const companyB = newId();
  const actor = newId();

  const addTruck = (companyId: string, plateNumber: string) =>
    trucks.create(
      {
        plateNumber,
        model: 'Volvo',
        type: 'van',
        source: 'company',
        year: 2020,
        capacity: 10,
        fuelPerMile: 1,
      },
      companyId,
      actor,
    );
  const addDriver = (
    companyId: string,
    licenseNumber: string,
    email?: string,
  ) =>
    drivers.create(
      {
        name: 'Dan',
        phone: '1',
        licenseNumber,
        pricePerMile: 1,
        user: new Types.ObjectId(),
        ...(email ? { email } : {}),
      },
      companyId,
      actor,
    );

  beforeAll(async () => {
    h = await repositoryHarness([DriversRepository, TrucksRepository]);
    drivers = h.get(DriversRepository);
    trucks = h.get(TrucksRepository);
    tx = h.get(TransactionService);
  });
  afterAll(() => h.close());

  it('reads, updates and deletes a truck only within its company', async () => {
    const truck = await addTruck(companyA, 'FL-1');
    const id = String(truck._id);
    expect(await trucks.findInCompany(id, companyB)).toBeNull();
    expect(await trucks.statusOf(id, companyB)).toBeNull();
    expect(await trucks.update(id, companyB, { model: 'X' }, actor)).toBeNull();
    expect(await trucks.delete(id, companyB)).toBe(false);
    expect((await trucks.findInCompany(id, companyA))?.model).toBe('Volvo');
    expect((await trucks.list(companyB, {})).results).toBe(0);
    expect(await trucks.delete(id, companyA)).toBe(true);
  });

  it('plateTaken checks the company and can exclude the truck itself', async () => {
    const truck = await addTruck(companyA, 'FL-2');
    expect(await trucks.plateTaken('FL-2', companyA)).toBe(true);
    expect(await trucks.plateTaken('FL-2', companyA, String(truck._id))).toBe(
      false,
    );
    expect(await trucks.plateTaken('FL-2', companyB)).toBe(false);
  });

  it('statusStats counts only the company trucks', async () => {
    await addTruck(companyB, 'FL-B1');
    const stats = await trucks.statusStats(companyB);
    expect(stats).toMatchObject({ total: 1, available: 1, busy: 0 });
  });

  it('a driver is claimed once; a second claim and a claim from another company fail', async () => {
    const driver = await addDriver(companyA, 'LIC-1', 'one@fleet.test');
    const id = String(driver._id);
    const truckId = newId();
    expect(
      await tx.run((s) => drivers.claim(id, companyB, truckId, actor, s)),
    ).toBeNull();
    expect(
      await tx.run((s) => drivers.claim(id, companyA, truckId, actor, s)),
    ).not.toBeNull();
    expect(
      await tx.run((s) => drivers.claim(id, companyA, truckId, actor, s)),
    ).toBeNull();
    expect(await drivers.statusOf(id, companyA)).toBe('busy');
    await tx.run((s) => drivers.release(driver._id, companyA, actor, s));
    expect(await drivers.statusOf(id, companyA)).toBe('available');
  });

  it('a failed transaction leaves the claimed truck available', async () => {
    const truck = await addTruck(companyA, 'FL-3');
    const id = String(truck._id);
    await expect(
      tx.run(async (s) => {
        await trucks.claim(id, companyA, newId(), actor, s);
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');
    expect(await trucks.statusOf(id, companyA)).toBe('available');
  });

  it('releasing a truck after a delivery adds the miles', async () => {
    const truck = await addTruck(companyA, 'FL-4');
    await tx.run((s) =>
      trucks.claim(String(truck._id), companyA, newId(), actor, s),
    );
    await tx.run((s) => trucks.release(truck._id, companyA, actor, 120, s));
    const after = await trucks.findInCompany(String(truck._id), companyA);
    expect(after?.status).toBe('available');
    expect(after?.totalMileage).toBe(120);
  });

  it('taken and idOfUser stay within the company', async () => {
    const driver = await addDriver(companyA, 'LIC-2', 'two@fleet.test');
    expect(await drivers.taken('licenseNumber', 'LIC-2', companyA)).toBe(true);
    expect(
      await drivers.taken(
        'licenseNumber',
        'LIC-2',
        companyA,
        String(driver._id),
      ),
    ).toBe(false);
    expect(await drivers.taken('licenseNumber', 'LIC-2', companyB)).toBe(false);
    expect(await drivers.idOfUser(String(driver.user), companyB)).toBeNull();
    expect(
      (await drivers.idOfUser(String(driver.user), companyA))?.equals(
        driver._id,
      ),
    ).toBe(true);
  });

  it('update appends uploaded documents to the driver', async () => {
    const driver = await addDriver(companyA, 'LIC-3', 'three@fleet.test');
    const doc = { fileId: 'f1', viewLink: 'v', downloadLink: 'd' };
    const updated = await drivers.update(
      String(driver._id),
      companyA,
      { phone: '2' },
      actor,
      [doc],
    );
    expect(updated?.phone).toBe('2');
    expect(updated?.documents).toEqual([expect.objectContaining(doc)]);
    expect(
      await drivers.update(String(driver._id), companyB, { phone: '3' }, actor),
    ).toBeNull();
  });
});
