import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Load } from '../../src/modules/dispatch/entities/load.schema.js';
import { LoadsRepository } from '../../src/modules/dispatch/loads/repository/loads.repository.js';
import { SettingsRepository } from '../../src/modules/dispatch/settings/repository/settings.repository.js';
import { TransactionService } from '../../src/shared/database/transaction.service.js';
import {
  newId,
  repositoryHarness,
  type RepositoryHarness,
} from '../support/repositories.js';

describe('Dispatch repositories on MongoDB', () => {
  let h: RepositoryHarness;
  let loads: LoadsRepository;
  let settings: SettingsRepository;
  let tx: TransactionService;
  const companyA = newId();
  const companyB = newId();
  const actor = newId();

  const addLoad = (
    companyId: string,
    loadId: string,
    over: { truckId?: Types.ObjectId } = {},
  ): Promise<Load> =>
    tx.run((session) =>
      loads.create(
        {
          origin: { address: 'A' },
          DHO: { address: 'B' },
          destination: [{ address: 'C' }],
          pickupAt: new Date('2026-11-02T08:00:00.000Z'),
          completedAt: new Date('2026-11-03T08:00:00.000Z'),
          loadId,
          truckType: 'van',
          distanceMiles: 100,
          pricePerMile: 2,
          totalPrice: 200,
          driverId: new Types.ObjectId(),
          truckId: over.truckId ?? new Types.ObjectId(),
          documents: [],
        },
        companyId,
        actor,
        session,
      ),
    );

  beforeAll(async () => {
    h = await repositoryHarness([LoadsRepository, SettingsRepository]);
    loads = h.get(LoadsRepository);
    settings = h.get(SettingsRepository);
    tx = h.get(TransactionService);
  });
  afterAll(() => h.close());

  it('loadIdTaken checks the company; the global loadId index still refuses another company (backlog task 2)', async () => {
    await addLoad(companyA, 'L-1');
    expect(await loads.loadIdTaken('L-1', companyA)).toBe(true);
    expect(await loads.loadIdTaken('L-1', companyB)).toBe(false);
    await expect(addLoad(companyB, 'L-1')).rejects.toMatchObject({
      code: 11000,
    });
    await addLoad(companyB, 'L-B1');
  });

  it('reads and updates a load only within its company', async () => {
    const load = await addLoad(companyA, 'L-2');
    const id = String(load._id);
    expect(await loads.findInCompany(id, companyB)).toBeNull();
    expect(await loads.commentContext(id, companyB)).toBeNull();
    expect(
      await loads.update(id, companyB, { pricePerMile: 3 }, [], actor),
    ).toBeNull();
    expect(
      (await loads.update(id, companyA, { pricePerMile: 3 }, [], actor))
        ?.pricePerMile,
    ).toBe(3);
    expect((await loads.list(companyB, {})).data.map((l) => l.loadId)).toEqual([
      'L-B1',
    ]);
  });

  it('comments are added, changed and removed on the company load only', async () => {
    const load = await addLoad(companyA, 'L-3');
    const comment = { text: 'Hi', type: 'dispatcher' as const, addedBy: actor };
    expect(await loads.addComment(load._id, companyB, comment)).toBe(false);
    expect(await loads.addComment(load._id, companyA, comment)).toBe(true);
    const context = await loads.commentContext(String(load._id), companyA);
    const commentId = String(context?.comments[0]?._id);
    expect(
      await loads.updateComment(
        load._id,
        companyB,
        commentId,
        { text: 'X' },
        actor,
      ),
    ).toBe(false);
    expect(
      await loads.updateComment(
        load._id,
        companyA,
        commentId,
        { text: 'Edited' },
        actor,
      ),
    ).toBe(true);
    expect(
      (await loads.findComments(String(load._id), companyA))?.comments[0]?.text,
    ).toBe('Edited');
    expect(await loads.deleteComment(load._id, companyB, commentId)).toBe(
      false,
    );
    expect(await loads.deleteComment(load._id, companyA, commentId)).toBe(true);
  });

  it('delivered returns only delivered loads of the company in the period', async () => {
    const truckId = new Types.ObjectId();
    const done = await addLoad(companyA, 'L-4', { truckId });
    await addLoad(companyA, 'L-5', { truckId });
    const deliveredAt = new Date('2026-11-04T12:00:00.000Z');
    await tx.run((s) =>
      loads.setStatus(
        done._id,
        companyA,
        { status: 'delivered', deliveredAt, cancelledAt: null },
        actor,
        s,
      ),
    );
    const period = {
      field: 'deliveredAt' as const,
      from: new Date('2026-11-04T00:00:00.000Z'),
      to: new Date('2026-11-04T23:59:59.999Z'),
    };
    const found = await loads.delivered(
      companyA,
      { truckId: String(truckId) },
      period,
      { driver: 'name' },
    );
    expect(found.map((l) => l.loadId)).toEqual(['L-4']);
    expect(
      await loads.delivered(companyB, { truckId: String(truckId) }, period, {
        driver: 'name',
      }),
    ).toEqual([]);
  });

  it('settings are read, matched and changed per company', async () => {
    const own = await settings.create('repairPerMile', 0.5, companyA);
    await settings.create('repairPerMile', 0.9, companyB);
    expect(await settings.keyTaken('repairPerMile', companyA)).toBe(true);
    expect(await settings.keyTaken('insurancePerMile', companyA)).toBe(false);
    expect(
      (await settings.findByKeys(companyA, ['repairPerMile'])).map(
        (s) => s.value,
      ),
    ).toEqual([0.5]);
    expect(await settings.setValue(String(own._id), 1, companyB)).toBeNull();
    expect((await settings.setValue(String(own._id), 1, companyA))?.value).toBe(
      1,
    );
    expect(await settings.findAll(companyB)).toHaveLength(1);
  });
});
