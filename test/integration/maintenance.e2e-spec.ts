import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MaintenancesRepository } from '../../src/modules/fleet/maintenance/repository/maintenances.repository.js';
import { ServiceCentersRepository } from '../../src/modules/fleet/service-centers/repository/service-centers.repository.js';
import { TrucksRepository } from '../../src/modules/fleet/trucks/repository/trucks.repository.js';
import {
  newId,
  repositoryHarness,
  type RepositoryHarness,
} from '../support/repositories.js';

describe('Maintenance and service center repositories on MongoDB', () => {
  let h: RepositoryHarness;
  let maintenances: MaintenancesRepository;
  let centers: ServiceCentersRepository;
  let trucks: TrucksRepository;
  const companyA = newId();
  const companyB = newId();
  const actor = newId();
  const truckA = new Types.ObjectId();
  const truckB = new Types.ObjectId();

  const entry = (truck: Types.ObjectId, nextDueDate: Date | null) => ({
    truck,
    status: 'upcoming' as const,
    lastDoneAt: null,
    lastDoneMile: null,
    nextDueDate,
    nextDueMile: null,
  });

  beforeAll(async () => {
    h = await repositoryHarness([
      MaintenancesRepository,
      ServiceCentersRepository,
      TrucksRepository,
    ]);
    maintenances = h.get(MaintenancesRepository);
    centers = h.get(ServiceCentersRepository);
    trucks = h.get(TrucksRepository);
    await h.connection.collection('trucks').insertMany([
      {
        _id: truckA,
        plateNumber: 'IA1',
        truckId: 990001,
        totalMileage: 10,
        companyId: new Types.ObjectId(companyA),
      },
      {
        _id: truckB,
        plateNumber: 'IB1',
        truckId: 990002,
        totalMileage: 20,
        companyId: new Types.ObjectId(companyB),
      },
    ]);
  });
  afterAll(() => h.close());

  it('plate lookup leaves out trucks of other companies', async () => {
    const plates = await trucks.platesInCompany(
      [String(truckA), String(truckB)],
      companyA,
    );
    expect([...plates.entries()]).toEqual([[String(truckA), 'IA1']]);
  });

  it('a computed update is written only if nobody changed the record in between', async () => {
    const created = await maintenances.create(
      {
        type: 'Oil',
        repeatBy: 'time',
        intervalDays: 30,
        statusPerTruck: [entry(truckA, new Date('2026-12-01'))],
      },
      companyA,
      actor,
    );
    const id = String(created._id);
    expect(await maintenances.findInCompany(id, companyB)).toBeNull();
    const raw = await maintenances.findRaw(id, companyA);
    if (!raw) throw new Error('missing');

    const first = await maintenances.replace(
      id,
      companyA,
      raw.__v,
      { type: 'Oil and filter' },
      actor,
    );
    expect(first?.type).toBe('Oil and filter');
    expect(
      await maintenances.replace(
        id,
        companyA,
        raw.__v,
        { type: 'Stale' },
        actor,
      ),
    ).toBeNull();
    expect(
      await maintenances.replace(id, companyB, 1, { type: 'x' }, actor),
    ).toBeNull();
  });

  it('reminder bookkeeping changes one entry and leaves updatedAt, so an edit read before it still applies', async () => {
    const created = await maintenances.create(
      {
        type: 'Tires',
        repeatBy: 'time',
        statusPerTruck: [entry(truckA, new Date('2026-12-01'))],
      },
      companyA,
      actor,
    );
    const id = String(created._id);
    const before = await maintenances.findRaw(id, companyA);
    const entryId = before?.statusPerTruck[0]?._id;
    if (!before || !entryId) throw new Error('missing');

    await maintenances.markEntry(before._id, entryId, { status: 'overdue' });
    const after = await maintenances.findRaw(id, companyA);
    expect(after?.statusPerTruck[0]?.status).toBe('overdue');
    expect(after?.updatedAt).toEqual(before.updatedAt);
    expect(
      await maintenances.replace(
        id,
        companyA,
        before.__v,
        { notes: 'ok' },
        actor,
      ),
    ).not.toBeNull();
  });

  it('the due scan reads every company, with plates, and skips far-off dates', async () => {
    await maintenances.create(
      {
        type: 'B',
        repeatBy: 'time',
        statusPerTruck: [entry(truckB, new Date('2026-12-05'))],
      },
      companyB,
      actor,
    );
    const far = await maintenances.create(
      {
        type: 'Far',
        repeatBy: 'time',
        statusPerTruck: [entry(truckA, new Date('2029-01-01'))],
      },
      companyA,
      actor,
    );
    const seen: Array<{ type: string; company: string; plate?: string }> = [];
    for await (const m of maintenances.due(new Date('2026-12-08'))) {
      seen.push({
        type: m.type,
        company: String(m.companyId),
        plate: m.statusPerTruck[0]?.truck?.plateNumber,
      });
    }
    expect(seen).toContainEqual({ type: 'B', company: companyB, plate: 'IB1' });
    expect(seen.map((s) => s.type)).not.toContain(far.type);
  });

  it('service center stats and lookups stay in the company', async () => {
    const location = {
      type: 'Point' as const,
      coordinates: [-96.8, 32.7] as [number, number],
    };
    const a = await centers.create(
      {
        name: 'Alpha One',
        city: 'Dallas',
        state: 'TX',
        phone: '1',
        location,
        services: ['oil', 'tires'],
      },
      companyA,
      actor,
    );
    await centers.create(
      {
        name: 'Alpha Two',
        city: 'Austin',
        state: 'TX',
        phone: '1',
        location,
        active: false,
      },
      companyA,
      actor,
    );
    await centers.create(
      { name: 'Beta One', city: 'Reno', state: 'NV', phone: '1', location },
      companyB,
      actor,
    );
    expect(await centers.stats(companyA)).toEqual({
      total: 2,
      active: 1,
      inactive: 1,
      uniqueCities: 2,
      avgServicesPerCenter: 1,
    });
    expect(await centers.activeStats(companyA)).toEqual({
      total: 2,
      active: 1,
      inactive: 1,
    });
    expect(await centers.exists(String(a._id), companyB)).toBe(false);
    expect(
      await centers.update(
        String(a._id),
        companyB,
        { city: 'Elsewhere' },
        actor,
      ),
    ).toBeNull();
    expect(await centers.delete(String(a._id), companyB)).toBe(false);
    expect(await centers.stats(newId())).toMatchObject({ total: 0 });
  });
});
