import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TimeOffRemindersService } from '../../src/modules/driver-portal/time-off/time-off-reminders.service.js';
import { createMember, driverBody } from '../support/fixtures.js';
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

interface TimeOffBody {
  id: string;
  requestId: number;
  driver?: string;
  status: string;
  approvedBy?: string;
  adminNote?: string;
}
type One = { body: { message: string; data: TimeOffBody } };
type Many = {
  body: {
    message: string;
    results: number;
    data: TimeOffBody[];
    stats?: Record<string, number>;
  };
};
type Titles = { body: { data: { title: string; message: string }[] } };

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** Time off answers as the Express app did; drivers reach only their own requests, admins only their company's. */
describe('Driver time off contract and isolation (e2e)', () => {
  let t: TestApp;
  let alpha: Tenant;
  let beta: Tenant;
  let admin: Record<string, string>;
  let betaAdmin: Record<string, string>;
  let driver: Record<string, string>;
  let otherDriver: Record<string, string>;
  let unlinked: Record<string, string>;

  const http = () => t.http();
  const URL = '/api/v1/driver-dashboard/time-off';

  const driverWithProfile = async (
    tenant: Tenant,
    email: string,
    licence: string,
  ) => {
    const member = await createMember(t, tenant, 'driver', email);
    await http()
      .post('/api/v1/drivers')
      .set(bearer(tenant.adminToken))
      .send(driverBody(member.id, licence, `profile-${email}`))
      .expect(201);
    return bearer(member.token);
  };

  const request = async (
    who: Record<string, string>,
    from = day(1),
    to = day(2),
  ) =>
    (
      (await http()
        .post(URL)
        .set(who)
        .send({ from, to, reason: 'Family visit' })
        .expect(201)) as One
    ).body.data;

  const titles = async (who: Record<string, string>) =>
    (
      (await http().get('/api/v1/notifications').set(who).expect(200)) as Titles
    ).body.data.map((n) => n.title);

  beforeAll(async () => {
    t = await createTestApp();
    await seedSuperAdmin(t);
    const superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    [alpha, beta] = await Promise.all([
      createTenant(t, superToken, 'Alpha'),
      createTenant(t, superToken, 'Beta'),
    ]);
    admin = bearer(alpha.adminToken);
    betaAdmin = bearer(beta.adminToken);
    driver = await driverWithProfile(alpha, 'to1@alpha.test', 'TO-1');
    otherDriver = await driverWithProfile(alpha, 'to2@alpha.test', 'TO-2');
    unlinked = bearer(
      (await createMember(t, alpha, 'driver', 'to3@alpha.test')).token,
    );
  });
  afterAll(() => t.close());

  describe('POST /time-off', () => {
    it('creates a pending request and tells the admins', async () => {
      const res = (await http()
        .post(URL)
        .set(driver)
        .send({ from: day(1), to: day(3), reason: 'Family visit' })
        .expect(201)) as One;
      expect(res.body.message).toBe('TimeOff request created successfully');
      expect(res.body.data).toMatchObject({
        status: 'pending',
        driver: expect.stringMatching(/^John Driver \(\d+\)$/),
      });
      expect(res.body.data.requestId).toBeGreaterThanOrEqual(100);
      expect(await titles(admin)).toContain('New TimeOff Request');
      expect(await titles(betaAdmin)).not.toContain('New TimeOff Request');
    });

    it('refuses reversed dates, more than three days and a missing reason', async () => {
      const send = (body: Record<string, unknown>) =>
        http().post(URL).set(driver).send(body).expect(400);
      expect(
        ((await send({ from: day(3), to: day(1), reason: 'x' })) as One).body
          .message,
      ).toBe("'From' date cannot be after 'To' date");
      expect(
        ((await send({ from: day(1), to: day(4), reason: 'x' })) as One).body
          .message,
      ).toBe('TimeOff request cannot exceed 3 days');
      await send({ from: day(1), to: day(2) });
      await send({ from: 'soon', to: day(2), reason: 'x' });
    });

    it('404 for a driver user without a profile; 403 for an admin; 401 without a token', async () => {
      await http()
        .post(URL)
        .set(unlinked)
        .send({ from: day(1), to: day(1), reason: 'x' })
        .expect(404);
      await http()
        .post(URL)
        .set(admin)
        .send({ from: day(1), to: day(1), reason: 'x' })
        .expect(403);
      await http().post(URL).expect(401);
    });
  });

  describe('GET /my and /all', () => {
    it('a driver sees only their own requests', async () => {
      await request(otherDriver);
      const mine = (await http()
        .get(`${URL}/my`)
        .set(driver)
        .expect(200)) as Many;
      expect(mine.body.message).toBe('Your TimeOffs retrieved successfully');
      const theirs = (await http()
        .get(`${URL}/my`)
        .set(otherDriver)
        .expect(200)) as Many;
      const mineIds = mine.body.data.map((r) => r.id);
      expect(theirs.body.data.every((r) => !mineIds.includes(r.id))).toBe(true);
      await http()
        .get(`${URL}/my`)
        .query({ status: 'bogus' })
        .set(driver)
        .expect(400);
    });

    it('an admin sees the whole company with stats; another company sees none; drivers are refused', async () => {
      const all = (await http()
        .get(`${URL}/all`)
        .set(admin)
        .expect(200)) as Many;
      expect(all.body.message).toBe('TimeOffs retrieved successfully');
      expect(all.body.results).toBeGreaterThanOrEqual(2);
      expect(all.body.stats).toMatchObject({
        total: all.body.results,
        pending: all.body.results,
        approved: 0,
      });
      const other = (await http()
        .get(`${URL}/all`)
        .set(betaAdmin)
        .expect(200)) as Many;
      expect(other.body.results).toBe(0);
      await http().get(`${URL}/all`).set(driver).expect(403);
    });
  });

  describe('PATCH /status/:id and /cancel/:id', () => {
    it('approves a request and tells its driver', async () => {
      const created = await request(driver);
      const res = (await http()
        .patch(`${URL}/status/${created.id}`)
        .set(admin)
        .send({ status: 'approved', adminNote: 'Enjoy' })
        .expect(200)) as One;
      expect(res.body.message).toBe('TimeOff request approved successfully');
      expect(res.body.data).toMatchObject({
        status: 'approved',
        adminNote: 'Enjoy',
        approvedBy: expect.any(String),
      });
      expect(await titles(driver)).toContain('TimeOff approved');
      expect(await titles(otherDriver)).not.toContain('TimeOff approved');
    });

    it('404 for another company’s admin; 400 for an unknown status', async () => {
      const created = await request(driver);
      await http()
        .patch(`${URL}/status/${created.id}`)
        .set(betaAdmin)
        .send({ status: 'approved' })
        .expect(404);
      await http()
        .patch(`${URL}/status/${created.id}`)
        .set(admin)
        .send({ status: 'cancelled' })
        .expect(400);
    });

    it('a driver cancels only their own pending request, and a cancelled one stays cancelled', async () => {
      const created = await request(driver);
      await http()
        .patch(`${URL}/cancel/${created.id}`)
        .set(otherDriver)
        .expect(403);
      const res = (await http()
        .patch(`${URL}/cancel/${created.id}`)
        .set(driver)
        .expect(200)) as One;
      expect(res.body).toMatchObject({
        message: 'TimeOff request cancelled successfully',
        data: { status: 'cancelled' },
      });
      expect(await titles(admin)).toContain('TimeOff Cancelled');

      const again = (await http()
        .patch(`${URL}/cancel/${created.id}`)
        .set(driver)
        .expect(400)) as One;
      expect(again.body.message).toBe(
        'Only pending TimeOff requests can be cancelled',
      );
      const decided = (await http()
        .patch(`${URL}/status/${created.id}`)
        .set(admin)
        .send({ status: 'approved' })
        .expect(400)) as One;
      expect(decided.body.message).toBe(
        'You cannot change the status of a cancelled TimeOff request',
      );
      const mine = (await http()
        .get(`${URL}/my`)
        .set(driver)
        .expect(200)) as Many;
      expect(mine.body.data.map((r) => r.id)).not.toContain(created.id);
    });
  });

  describe('10:00 reminder', () => {
    it('reminds the staff of the request’s own company only', async () => {
      const created = await request(otherDriver, day(0), day(1));
      await http()
        .patch(`${URL}/status/${created.id}`)
        .set(admin)
        .send({ status: 'approved' })
        .expect(200);

      const sent = await t.app.get(TimeOffRemindersService).remind();
      expect(sent).toBeGreaterThanOrEqual(1);
      expect(await titles(admin)).toContain('TimeOff Ending Tomorrow');
      expect(await titles(betaAdmin)).not.toContain('TimeOff Ending Tomorrow');
    });
  });
});
