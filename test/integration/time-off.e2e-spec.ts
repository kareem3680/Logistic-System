import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TimeOffRepository } from '../../src/modules/driver-portal/time-off/repository/time-off.repository.js';
import {
  newId,
  repositoryHarness,
  type RepositoryHarness,
} from '../support/repositories.js';

describe('Time off repository on MongoDB', () => {
  let h: RepositoryHarness;
  let timeOffs: TimeOffRepository;
  const companyA = newId();
  const companyB = newId();
  const admin = newId();
  const driver = new Types.ObjectId();
  const other = new Types.ObjectId();

  const add = (
    companyId: string,
    who: Types.ObjectId,
    from = '2026-12-10',
    to = '2026-12-11',
  ) =>
    timeOffs.create(
      { from: new Date(from), to: new Date(to), reason: 'Rest' },
      who,
      companyId,
    );

  beforeAll(async () => {
    h = await repositoryHarness([TimeOffRepository]);
    timeOffs = h.get(TimeOffRepository);
  });
  afterAll(() => h.close());

  it('numbers requests and keeps reads and stats inside the company', async () => {
    const first = await add(companyA, driver);
    const second = await add(companyA, other);
    await add(companyB, driver);
    expect(second.requestId).toBe((first.requestId ?? 0) + 1);

    expect((await timeOffs.list(companyA, {})).results).toBe(2);
    expect((await timeOffs.listForDriver(companyA, driver, {})).results).toBe(
      1,
    );
    expect(
      await timeOffs.findInCompany(String(first._id), companyB),
    ).toBeNull();
    expect(await timeOffs.statusStats(companyA)).toEqual({
      total: 2,
      pending: 2,
      approved: 0,
      rejected: 0,
      cancelled: 0,
    });
    expect(
      await timeOffs.statusStats(companyA, { status: 'approved', driver }),
    ).toMatchObject({ total: 0, pending: 0, approved: 0 });
  });

  it('cancels only the driver’s own pending request, and a decision never reopens a cancelled one', async () => {
    const request = await add(companyA, driver);
    const id = String(request._id);
    expect(await timeOffs.cancel(id, companyA, other)).toBeNull();
    expect(await timeOffs.cancel(id, companyB, driver)).toBeNull();
    expect((await timeOffs.cancel(id, companyA, driver))?.status).toBe(
      'cancelled',
    );
    expect(await timeOffs.cancel(id, companyA, driver)).toBeNull();
    expect(
      await timeOffs.decide(id, companyA, 'approved', undefined, admin),
    ).toBeNull();
    expect(
      (await timeOffs.listForDriver(companyA, driver, {})).data,
    ).not.toContainEqual(expect.objectContaining({ _id: request._id }));
  });

  it('records the decision and its note, and clears the note when none is given', async () => {
    const id = String((await add(companyA, other))._id);
    expect(
      await timeOffs.decide(id, companyB, 'approved', 'x', admin),
    ).toBeNull();
    const approved = await timeOffs.decide(
      id,
      companyA,
      'approved',
      'ok',
      admin,
    );
    expect(approved).toMatchObject({ status: 'approved', adminNote: 'ok' });
    const rejected = await timeOffs.decide(
      id,
      companyA,
      'rejected',
      undefined,
      admin,
    );
    expect(rejected?.status).toBe('rejected');
    expect(rejected?.adminNote).toBeUndefined();
  });

  it('finds approved requests ending in the window across companies, each with its company', async () => {
    const inA = await add(companyA, driver, '2026-12-20', '2026-12-21');
    const inB = await add(companyB, driver, '2026-12-21', '2026-12-22');
    const late = await add(companyA, other, '2026-12-22', '2026-12-24');
    const pending = await add(companyA, other, '2026-12-21', '2026-12-21');
    for (const [r, c] of [
      [inA, companyA],
      [inB, companyB],
      [late, companyA],
    ] as const)
      await timeOffs.decide(String(r._id), c, 'approved', undefined, admin);

    const ending = await timeOffs.approvedEndingBetween(
      new Date('2026-12-21T00:00:00.000Z'),
      new Date('2026-12-22T23:59:59.999Z'),
    );
    const ids = ending.map((r) => String(r._id));
    expect(ids).toEqual(
      expect.arrayContaining([String(inA._id), String(inB._id)]),
    );
    expect(ids).not.toContain(String(late._id));
    expect(ids).not.toContain(String(pending._id));
    expect(
      ending.find((r) => String(r._id) === String(inB._id))?.companyId,
    ).toEqual(new Types.ObjectId(companyB));
  });
});
