import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createMember,
  driverBody,
  loadBody,
  truckBody,
} from '../support/fixtures.js';
import {
  bearer,
  createTenant,
  createTestApp,
  FakeStorage,
  logIn,
  seedSuperAdmin,
  SUPER_ADMIN,
  type Tenant,
  type TestApp,
} from '../support/test-app.js';

type Data<T = Record<string, unknown>> = { body: { data: T & { id: string } } };
const idOf = (res: Data) => res.body.data.id;

interface DriverLoad {
  id: string;
  loadId: string;
  arrivalAtShipper?: string;
  [key: string]: unknown;
}
interface DriverLoadList {
  message: string;
  results: number;
  period: { from: string; to: string };
  data: DriverLoad[];
  paginationResult: unknown;
}

/** The driver dashboard answers as the Express app did, and a driver only ever reaches their own loads. */
describe('Driver portal contract and isolation (e2e)', () => {
  let t: TestApp;
  let alpha: Tenant;
  let beta: Tenant;
  let admin: Record<string, string>;
  let driver: Record<string, string>;
  let otherDriver: Record<string, string>;
  let betaDriver: Record<string, string>;
  let unlinked: Record<string, string>;
  let loadId: string;
  let otherLoadId: string;
  let driverProfile: string;
  let lastTruck: string;

  const http = () => t.http();
  const DRIVER_LOADS = '/api/v1/driver-dashboard/driver-load';

  const driverWithProfile = async (
    tenant: Tenant,
    email: string,
    licence: string,
  ) => {
    const member = await createMember(t, tenant, 'driver', email);
    const profile = idOf(
      await http()
        .post('/api/v1/drivers')
        .set(bearer(tenant.adminToken))
        .send(driverBody(member.id, licence, `profile-${email}`))
        .expect(201),
    );
    return { token: bearer(member.token), profile };
  };

  const addLoad = async (
    tenant: Tenant,
    id: string,
    driverProfile: string,
    plate: string,
  ) => {
    const truck = (lastTruck = idOf(
      await http()
        .post('/api/v1/trucks')
        .set(bearer(tenant.adminToken))
        .send(truckBody(plate))
        .expect(201),
    ));
    return idOf(
      await http()
        .post('/api/v1/loads')
        .set(bearer(tenant.adminToken))
        .send(loadBody(id, driverProfile, truck))
        .expect(201),
    );
  };

  beforeAll(async () => {
    t = await createTestApp({ storage: new FakeStorage() });
    await seedSuperAdmin(t);
    const superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    [alpha, beta] = await Promise.all([
      createTenant(t, superToken, 'Alpha'),
      createTenant(t, superToken, 'Beta'),
    ]);
    admin = bearer(alpha.adminToken);
    const one = await driverWithProfile(alpha, 'one@alpha.test', 'DP-1');
    const two = await driverWithProfile(alpha, 'two@alpha.test', 'DP-2');
    const three = await driverWithProfile(beta, 'three@beta.test', 'DP-3');
    driver = one.token;
    driverProfile = one.profile;
    otherDriver = two.token;
    betaDriver = three.token;
    unlinked = bearer(
      (await createMember(t, alpha, 'driver', 'none@alpha.test')).token,
    );
    loadId = await addLoad(alpha, 'DP-L1', one.profile, 'DPT001');
    otherLoadId = await addLoad(alpha, 'DP-L2', two.profile, 'DPT002');
    const otherTruck = lastTruck;
    await addLoad(beta, 'DP-L3', three.profile, 'DPT003');
    lastTruck = otherTruck;
  });
  afterAll(() => t.close());

  describe('GET /driver-load', () => {
    it('lists only the caller’s loads, without prices, with the pay week', async () => {
      const res = await http().get(DRIVER_LOADS).set(driver).expect(200);
      const body = res.body as DriverLoadList;
      expect(body.message).toBe('Loads retrieved successfully');
      expect(body.results).toBe(1);
      expect(body.period).toEqual({
        from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
      expect(body.data.map((l) => l.loadId)).toEqual(['DP-L1']);
      expect(body.data[0]).not.toHaveProperty('totalPrice');
      expect(body.data[0]).not.toHaveProperty('pricePerMile');
      expect(body.data[0]?.truckId).toMatchObject({ type: 'van' });
    });

    it('a filter on another driver’s id cannot widen the list', async () => {
      const res = await http()
        .get(DRIVER_LOADS)
        .query({ loadId: 'DP-L2' })
        .set(driver)
        .expect(200);
      expect((res.body as DriverLoadList).results).toBe(0);
    });

    it('404 for a driver user without a driver profile; 403 for staff', async () => {
      const res = await http().get(DRIVER_LOADS).set(unlinked).expect(404);
      expect((res.body as { message: string }).message).toBe(
        'This user is not linked to any driver account in your company',
      );
      await http().get(DRIVER_LOADS).set(admin).expect(403);
      await http().get(DRIVER_LOADS).expect(401);
    });
  });

  describe('PATCH /update-appointment/:id', () => {
    const url = (id: string) => `${DRIVER_LOADS}/update-appointment/${id}`;

    it('updates the caller’s own load and tells the dispatchers', async () => {
      const res = await http()
        .patch(url(loadId))
        .set(driver)
        .send({ arrivalAtShipper: '2026-12-08T09:30:00.000Z' })
        .expect(200);
      expect(res.body).toEqual({
        message: 'Load appointment updated successfully',
        status: 'success',
      });
      const list = await http().get(DRIVER_LOADS).set(driver).expect(200);
      expect((list.body as DriverLoadList).data[0]?.arrivalAtShipper).toBe(
        '2026-12-08T09:30:00.000Z',
      );
      const notes = await http()
        .get('/api/v1/notifications')
        .set(admin)
        .expect(200);
      expect(
        (notes.body as { data: { title: string }[] }).data.map((n) => n.title),
      ).toContain('Load Appointment Updated');
    });

    it('refuses any other field with the legacy message', async () => {
      const res = await http()
        .patch(url(loadId))
        .set(driver)
        .send({ status: 'delivered' })
        .expect(400);
      expect((res.body as { message: string }).message).toBe(
        "You cannot modify 'status' field.",
      );
    });

    it('refuses an invalid date', () =>
      http()
        .patch(url(loadId))
        .set(driver)
        .send({ leftShipper: 'not a date' })
        .expect(400));

    it('403 on another driver’s load, 404 on another company’s', async () => {
      await http()
        .patch(url(otherLoadId))
        .set(driver)
        .send({ leftShipper: '2026-12-08T10:00:00.000Z' })
        .expect(403);
      await http()
        .patch(url(loadId))
        .set(betaDriver)
        .send({ leftShipper: '2026-12-08T10:00:00.000Z' })
        .expect(404);
    });
  });

  describe('POST /add-documents/:id', () => {
    const url = (id: string) => `${DRIVER_LOADS}/add-documents/${id}`;
    const pdf = Buffer.from('%PDF-1.4');

    it('400 without a file', async () => {
      const res = await http().post(url(loadId)).set(driver).expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Please upload at least one document (PDF)',
      );
    });

    it('404 on a load not assigned to the caller, before any upload', () =>
      http()
        .post(url(otherLoadId))
        .set(driver)
        .attach('documents', pdf, {
          filename: 'pod.pdf',
          contentType: 'application/pdf',
        })
        .expect(404));

    it('stores the documents on the caller’s own load and tells the dispatchers', async () => {
      const res = await http()
        .post(url(loadId))
        .set(driver)
        .attach('documentsForDriver', pdf, {
          filename: 'pod.pdf',
          contentType: 'application/pdf',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        message: 'Driver documents uploaded successfully',
        status: 'success',
        data: {
          loadId: 'DP-L1',
          documentsForDriver: [
            {
              viewLink: expect.stringMatching(/\/view$/),
              downloadLink: expect.stringMatching(/\/download$/),
            },
          ],
        },
      });
      const notes = await http()
        .get('/api/v1/notifications')
        .set(admin)
        .expect(200);
      expect(
        (notes.body as { data: { title: string }[] }).data.map((n) => n.title),
      ).toContain('Driver Uploaded Documents');
    });
  });

  describe('GET /pay-check', () => {
    it('pays the loads delivered this pay week, at the driver’s rate', async () => {
      const empty = await http()
        .get('/api/v1/driver-dashboard/pay-check')
        .set(driver)
        .expect(200);
      expect(empty.body).toMatchObject({
        message: 'Driver paycheck retrieved successfully',
        data: { totalLoads: 0, rate: '1.5$', currency: 'USD' },
      });

      await http()
        .patch(`/api/v1/loads/status/${loadId}`)
        .set(admin)
        .send({ status: 'delivered', deliveredAt: new Date().toISOString() })
        .expect(200);
      const res = await http()
        .get('/api/v1/driver-dashboard/pay-check')
        .set(driver)
        .expect(200);
      expect(res.body).toMatchObject({
        data: {
          totalLoads: 1,
          totalMiles: 100,
          pricePerMile: 1.5,
          earnings: { baseEarnings: 150, totalEarnings: 150 },
          loads: [{ totalMiles: 100, price: 150 }],
        },
      });
    });

    it('other drivers are paid only for their own loads; staff are refused', async () => {
      const res = await http()
        .get('/api/v1/driver-dashboard/pay-check')
        .set(otherDriver)
        .expect(200);
      expect(
        (res.body as { data: { totalLoads: number } }).data.totalLoads,
      ).toBe(0);
      await http()
        .get('/api/v1/driver-dashboard/pay-check')
        .set(admin)
        .expect(403);
    });
  });

  describe('POST /save-fcm-token', () => {
    const url = '/api/v1/driver-dashboard/save-fcm-token';
    type Saved = { data: { userId: string; fcmTokens: string[] } };

    it('saves the token for the caller', async () => {
      const res = await http()
        .post(url)
        .set(driver)
        .send({ fcmToken: 'device-a' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'success',
        message: 'FCM token saved successfully',
      });
      expect((res.body as Saved).data.fcmTokens).toEqual(['device-a']);
    });

    it('moves a device to the user who signed in on it last', async () => {
      await http()
        .post(url)
        .set(otherDriver)
        .send({ fcmToken: 'device-a' })
        .expect(200);
      const res = await http()
        .post(url)
        .set(driver)
        .send({ fcmToken: 'device-b' })
        .expect(200);
      expect((res.body as Saved).data.fcmTokens).toEqual(['device-b']);
    });

    it('400 without a token', async () => {
      await http().post(url).set(driver).send({}).expect(400);
      await http().post(url).set(driver).send({ fcmToken: 42 }).expect(400);
    });
  });

  describe('deleting a driver or truck that loads reference', () => {
    it('answers 409 and keeps the record; deactivating it still works', async () => {
      const driverRes = await http()
        .delete(`/api/v1/drivers/${driverProfile}`)
        .set(admin)
        .expect(409);
      expect((driverRes.body as { message: string }).message).toBe(
        "This driver is used by 1 loads and cannot be deleted. Set its status to 'inactive' instead.",
      );
      const truckRes = await http()
        .delete(`/api/v1/trucks/${lastTruck}`)
        .set(admin)
        .expect(409);
      expect((truckRes.body as { message: string }).message).toMatch(
        /^This truck is used by 1 loads/,
      );
      await http()
        .get(`/api/v1/drivers/${driverProfile}`)
        .set(admin)
        .expect(200);
      await http()
        .patch(`/api/v1/drivers/${driverProfile}`)
        .set(admin)
        .send({ status: 'inactive' })
        .expect(200);
      await http()
        .delete(`/api/v1/drivers/${driverProfile}`)
        .set(bearer(beta.adminToken))
        .expect(404);
    });
  });
});
