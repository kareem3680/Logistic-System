import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotificationsRepository } from '../../src/modules/communication/notifications/repository/notifications.repository.js';
import {
  repositoryHarness,
  type RepositoryHarness,
} from '../support/repositories.js';

describe('Notification retention on MongoDB', () => {
  let h: RepositoryHarness;
  let notifications: NotificationsRepository;

  beforeAll(async () => {
    h = await repositoryHarness([NotificationsRepository]);
    notifications = h.get(NotificationsRepository);
  });
  afterAll(() => h.close());

  it('deletes the oldest first, at most one batch per call, and never a newer one', async () => {
    const collection = h.connection.collection('notifications');
    const cutoff = new Date('2026-09-01T00:00:00Z');
    const at = (iso: string) => new Date(iso);
    const doc = (createdAt: Date) => ({
      title: 'T',
      message: 'M',
      companyId: new Types.ObjectId(),
      createdAt,
      updatedAt: createdAt,
    });
    await collection.insertMany([
      doc(at('2026-06-01T00:00:00Z')),
      doc(at('2026-07-01T00:00:00Z')),
      doc(at('2026-08-31T23:59:59Z')),
      doc(cutoff),
      doc(at('2026-12-01T00:00:00Z')),
    ]);

    expect(await notifications.deleteCreatedBefore(cutoff, 2)).toBe(2);
    expect(
      (await collection.find().sort({ createdAt: 1 }).toArray()).map((n) =>
        (n.createdAt as Date).toISOString(),
      ),
    ).toEqual([
      '2026-08-31T23:59:59.000Z',
      '2026-09-01T00:00:00.000Z',
      '2026-12-01T00:00:00.000Z',
    ]);
    expect(await notifications.deleteCreatedBefore(cutoff, 2)).toBe(1);
    expect(await notifications.deleteCreatedBefore(cutoff, 2)).toBe(0);
    expect(await collection.countDocuments()).toBe(2);
  });

  it('has an index that serves the purge', async () => {
    const indexes = await h.connection.collection('notifications').indexes();
    expect(indexes.map((index) => index.key)).toContainEqual({ createdAt: 1 });
  });
});
