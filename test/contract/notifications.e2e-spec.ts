import { EventEmitter2 } from '@nestjs/event-emitter';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  NOTIFICATION_CREATED,
  type NotificationCreatedEvent,
} from '../../src/modules/communication/notifications/notification.events.js';
import { NotificationRetentionService } from '../../src/modules/communication/notifications/notification-retention.service.js';
import { createMember } from '../support/fixtures.js';
import {
  bearer,
  createTenant,
  createTestApp,
  logIn,
  seedSuperAdmin,
  SUPER_ADMIN,
  type Tenant,
  type TestApp,
} from '../support/test-app.js';

interface NotificationBody {
  id: string;
  from?: string;
  toUser: string[];
  toRole: string[];
  status: string;
}

/** /notifications answers as the Express app did; read state is now per reader. */
describe('Notifications contract and isolation (e2e)', () => {
  let t: TestApp;
  let alpha: Tenant;
  let beta: Tenant;
  let driverA: { id: string; token: string };
  let driverB: { id: string; token: string };
  let employee: { id: string; token: string };
  let betaDriver: { id: string; token: string };
  const events: NotificationCreatedEvent[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    t.app
      .get(EventEmitter2)
      .on(NOTIFICATION_CREATED, (event: NotificationCreatedEvent) =>
        events.push(event),
      );
    await seedSuperAdmin(t);
    const superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    [alpha, beta] = await Promise.all([
      createTenant(t, superToken, 'Alpha'),
      createTenant(t, superToken, 'Beta'),
    ]);
    driverA = await createMember(t, alpha, 'driver', 'd1@alpha.test');
    driverB = await createMember(t, alpha, 'driver', 'd2@alpha.test');
    employee = await createMember(t, alpha, 'employee', 'e1@alpha.test');
    betaDriver = await createMember(t, beta, 'driver', 'd1@beta.test');
  });
  afterAll(() => t.close());

  const post = (path: string, token: string, body: object) =>
    t.http().post(`/api/v1/notifications${path}`).set(bearer(token)).send(body);

  it('POST / stores a notification from the caller (a forged `from` is ignored)', async () => {
    const res = await post('', alpha.adminToken, {
      title: 'Hello',
      message: 'World',
      toUser: driverA.id,
      from: employee.id,
    }).expect(201);
    expect(res.body.message).toBe('Notification created successfully');
    const data = res.body.data as NotificationBody;
    expect(data).toMatchObject({
      from: expect.stringContaining('Admin Alpha'),
      toUser: [expect.stringContaining('User driver')],
      status: 'unread',
    });
  });

  it('POST /send delivers to the addressed users and roles of the company only', async () => {
    events.length = 0;
    await post('/send', alpha.adminToken, {
      title: 'Drivers',
      message: 'Meeting at 5',
      toRole: ['driver'],
    }).expect(201);
    expect(events).toHaveLength(1);
    expect(events[0]?.companyId).toBe(alpha.companyId);
    expect(new Set(events[0]?.recipientIds)).toEqual(
      new Set([driverA.id, driverB.id]),
    );
  });

  it('validation, roles and recipients from another company', async () => {
    const res = await post('', alpha.adminToken, {
      message: 'no title',
    }).expect(400);
    expect(res.body).toEqual({
      errors: [
        expect.objectContaining({ path: 'title', msg: 'Title is required' }),
      ],
    });
    await post('', alpha.adminToken, {
      title: 'x',
      message: 'y',
      toRole: ['super-admin'],
    }).expect(400);
    await post('', employee.token, { title: 'x', message: 'y' }).expect(403);
    const foreign = await post('/send', alpha.adminToken, {
      title: 'x',
      message: 'y',
      toUser: [betaDriver.id],
    }).expect(404);
    expect(foreign.body.message).toBe(
      'One or more users not found or not in your company',
    );
  });

  it('each reader sees only what was sent to them, and reads it for themselves', async () => {
    const mine = await t
      .http()
      .get('/api/v1/notifications')
      .set(bearer(driverA.token))
      .expect(200);
    expect(mine.body).toMatchObject({
      message: 'Your notifications fetched successfully',
      results: 2,
    });
    const roleNotification = (
      mine.body.data as (NotificationBody & { title: string })[]
    ).find((n) => n.title === 'Drivers');
    if (!roleNotification) throw new Error('role notification missing');

    await t
      .http()
      .get('/api/v1/notifications')
      .set(bearer(employee.token))
      .expect(200)
      .expect((r) => expect(r.body.results).toBe(0));
    await t
      .http()
      .get('/api/v1/notifications')
      .set(bearer(betaDriver.token))
      .expect(200)
      .expect((r) => expect(r.body.results).toBe(0));

    const marked = await t
      .http()
      .patch(`/api/v1/notifications/mark/${roleNotification.id}`)
      .set(bearer(driverA.token))
      .expect(200);
    expect(marked.body).toMatchObject({
      message: 'Notification marked as read',
      data: { status: 'read' },
    });

    // The other driver addressed by the same role still has it unread.
    const other = await t
      .http()
      .get('/api/v1/notifications?status=unread')
      .set(bearer(driverB.token))
      .expect(200);
    expect(other.body.results).toBe(1);
    const readOnes = await t
      .http()
      .get('/api/v1/notifications?status=read')
      .set(bearer(driverA.token))
      .expect(200);
    expect(readOnes.body.results).toBe(1);
  });

  it('a notification not addressed to the reader cannot be marked', async () => {
    const list = await t
      .http()
      .get('/api/v1/notifications')
      .set(bearer(driverA.token))
      .expect(200);
    const id = (list.body.data as NotificationBody[])[0]?.id;
    await t
      .http()
      .patch(`/api/v1/notifications/mark/${id}`)
      .set(bearer(employee.token))
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/notifications/mark/${id}`)
      .set(bearer(betaDriver.token))
      .expect(404);
    await t
      .http()
      .patch('/api/v1/notifications/mark/not-an-id')
      .set(bearer(driverA.token))
      .expect(400);
  });

  it("PATCH /mark-all marks the reader's unread notifications only", async () => {
    const res = await t
      .http()
      .patch('/api/v1/notifications/mark-all')
      .set(bearer(driverA.token))
      .expect(200);
    expect(res.body).toEqual({
      message: '1 notifications marked as read',
      data: { success: true, modifiedCount: 1 },
    });
    const other = await t
      .http()
      .get('/api/v1/notifications?status=unread')
      .set(bearer(driverB.token))
      .expect(200);
    expect(other.body.results).toBe(1);
  });

  it('super-admins (no company) and anonymous callers are refused', async () => {
    const superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    await t
      .http()
      .get('/api/v1/notifications')
      .set(bearer(superToken))
      .expect(403);
    await t.http().get('/api/v1/notifications').expect(401);
  });

  it('the nightly retention job deletes notifications older than 90 days, in every company', async () => {
    const collection = t.connection.collection('notifications');
    const old = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
    const recent = new Date(Date.now() - 89 * 24 * 60 * 60 * 1000);
    const base = { title: 'T', message: 'M', toRole: [], toUser: [] };
    await collection.insertMany([
      {
        ...base,
        companyId: new Types.ObjectId(alpha.companyId),
        createdAt: old,
        updatedAt: old,
      },
      {
        ...base,
        companyId: new Types.ObjectId(beta.companyId),
        createdAt: old,
        updatedAt: old,
      },
      {
        ...base,
        companyId: new Types.ObjectId(alpha.companyId),
        createdAt: recent,
        updatedAt: recent,
      },
    ]);
    const before = await collection.countDocuments();
    // The cron entry point itself, through its single-instance lock.
    expect(await t.app.get(NotificationRetentionService).purge()).toBe(2);
    expect(await collection.countDocuments()).toBe(before - 2);
    expect(
      await collection.countDocuments({ createdAt: { $lt: recent } }),
    ).toBe(0);
    expect(await collection.countDocuments({ createdAt: recent })).toBe(1);
  });

  it('registers every scheduled job of the app with its legacy time', () => {
    const jobs = t.app.get(SchedulerRegistry).getCronJobs();
    expect(
      Object.fromEntries(
        [...jobs].map(([name, job]) => [name, job.cronTime.source]),
      ),
    ).toEqual({
      'maintenance-reminders': '0 10 * * *',
      'time-off-reminders': '0 10 * * *',
      'notification-retention': '0 3 * * *',
    });
  });
});
