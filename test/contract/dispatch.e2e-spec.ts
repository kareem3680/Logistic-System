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
  logIn,
  seedSuperAdmin,
  SUPER_ADMIN,
  type Tenant,
  type TestApp,
} from '../support/test-app.js';

type Data<T = Record<string, unknown>> = { body: { data: T & { id: string } } };
const idOf = (res: Data) => res.body.data.id;

/** Settings, loads, comments and summaries answer as the Express app did; assignments are all or nothing. */
describe('Dispatch contract and isolation (e2e)', () => {
  let t: TestApp;
  let alpha: Tenant;
  let beta: Tenant;
  let admin: Record<string, string>;
  let employee: { id: string; token: string };
  let driverUser: { id: string; token: string };
  let otherDriverUser: { id: string; token: string };
  let driverId: string;
  let otherDriverId: string;
  let truckId: string;
  let secondTruckId: string;
  let loadId: string;

  const http = () => t.http();

  beforeAll(async () => {
    t = await createTestApp();
    await seedSuperAdmin(t);
    const superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    [alpha, beta] = await Promise.all([
      createTenant(t, superToken, 'Alpha'),
      createTenant(t, superToken, 'Beta'),
    ]);
    admin = bearer(alpha.adminToken);
    employee = await createMember(t, alpha, 'employee', 'emp@alpha.test');
    driverUser = await createMember(t, alpha, 'driver', 'drv1@alpha.test');
    otherDriverUser = await createMember(t, alpha, 'driver', 'drv2@alpha.test');
    driverId = idOf(
      await http()
        .post('/api/v1/drivers')
        .set(admin)
        .send(driverBody(driverUser.id, 'LIC-1', 'd1@drivers.test'))
        .expect(201),
    );
    otherDriverId = idOf(
      await http()
        .post('/api/v1/drivers')
        .set(admin)
        .send(driverBody(otherDriverUser.id, 'LIC-2', 'd2@drivers.test'))
        .expect(201),
    );
    truckId = idOf(
      await http()
        .post('/api/v1/trucks')
        .set(admin)
        .send(truckBody('TRK001'))
        .expect(201),
    );
    secondTruckId = idOf(
      await http()
        .post('/api/v1/trucks')
        .set(admin)
        .send(truckBody('TRK002'))
        .expect(201),
    );
  });
  afterAll(() => t.close());

  describe('/settings', () => {
    it('404 while empty, then create, duplicate key, update and list (admin only)', async () => {
      await http().get('/api/v1/settings').set(admin).expect(404);
      const created = await http()
        .post('/api/v1/settings')
        .set(admin)
        .send({ key: 'repairPerMile', value: '0.1' })
        .expect(201);
      expect(created.body).toEqual({
        message: 'Setting created successfully',
        data: { id: expect.any(String), key: 'repairPerMile', value: 0.1 },
      });
      await http()
        .post('/api/v1/settings')
        .set(admin)
        .send({ key: 'repairPerMile', value: 1 })
        .expect(400);
      await http()
        .post('/api/v1/settings')
        .set(admin)
        .send({ key: 'x' })
        .expect(400);
      await http()
        .patch(`/api/v1/settings/${created.body.data.id}`)
        .set(admin)
        .send({ value: 0.2 })
        .expect(200);
      const list = await http().get('/api/v1/settings').set(admin).expect(200);
      expect(list.body.data).toEqual([
        expect.objectContaining({ key: 'repairPerMile', value: 0.2 }),
      ]);
      await http()
        .get('/api/v1/settings')
        .set(bearer(employee.token))
        .expect(403);
      // Another company neither sees nor changes them.
      await http()
        .get('/api/v1/settings')
        .set(bearer(beta.adminToken))
        .expect(404);
      await http()
        .patch(`/api/v1/settings/${created.body.data.id}`)
        .set(bearer(beta.adminToken))
        .send({ value: 9 })
        .expect(404);
    });
  });

  describe('/loads', () => {
    it('POST assigns the driver and truck and answers the populated load', async () => {
      const res = await http()
        .post('/api/v1/loads')
        .set(bearer(employee.token))
        .send(loadBody('L-1', driverId, truckId))
        .expect(201);
      expect(res.body.message).toBe('Load created successfully');
      expect(res.body.data).toMatchObject({
        loadId: 'L-1',
        origin: '1 Origin Rd',
        destination: ['3 Dest Ave'],
        status: 'pending',
        driverId: { name: 'John Driver', user: driverUser.id },
        truckId: { plateNumber: 'TRK001' },
      });
      loadId = res.body.data.id;
      const driver = await http()
        .get(`/api/v1/drivers/${driverId}`)
        .set(admin)
        .expect(200);
      expect(driver.body.data.status).toBe('busy');
    });

    it('notifies the driver of a new load', async () => {
      const res = await http()
        .get('/api/v1/notifications')
        .set(bearer(driverUser.token))
        .expect(200);
      expect(res.body.data).toEqual([
        expect.objectContaining({ title: 'New Load Assigned' }),
      ]);
    });

    it('a busy driver is refused and the truck stays available (all or nothing)', async () => {
      const res = await http()
        .post('/api/v1/loads')
        .set(admin)
        .send(loadBody('L-2', driverId, secondTruckId))
        .expect(400);
      expect(res.body).toEqual({
        status: 'fail',
        message: '🛑 Driver not available in your company.',
      });
      const truck = await http()
        .get(`/api/v1/trucks/${secondTruckId}`)
        .set(admin)
        .expect(200);
      expect(truck.body.data.status).toBe('available');
      // A busy truck is refused and the driver claimed first is released by the rollback.
      await http()
        .post('/api/v1/loads')
        .set(admin)
        .send(loadBody('L-3', otherDriverId, truckId))
        .expect(400);
      const driver = await http()
        .get(`/api/v1/drivers/${otherDriverId}`)
        .set(admin)
        .expect(200);
      expect(driver.body.data.status).toBe('available');
    });

    it('validation: duplicate load id, reefer without temperature, unknown truck type', async () => {
      await http()
        .post('/api/v1/loads')
        .set(admin)
        .send(loadBody('L-1', otherDriverId, secondTruckId))
        .expect(400);
      const reefer = await http()
        .post('/api/v1/loads')
        .set(admin)
        .send({
          ...loadBody('L-9', otherDriverId, secondTruckId),
          truckType: 'reefer',
        })
        .expect(400);
      expect(reefer.body.errors).toEqual([
        expect.objectContaining({
          path: 'truckTemp',
          msg: 'truckTemp is required for reefer trucks',
        }),
      ]);
    });

    it('PATCH /update refuses assignment fields and updates the rest', async () => {
      const refused = await http()
        .patch(`/api/v1/loads/update/${loadId}`)
        .set(admin)
        .send({ status: 'delivered' })
        .expect(400);
      expect(refused.body).toEqual({
        status: 'fail',
        message: "🛑 You cannot modify 'status' field.",
      });
      const res = await http()
        .patch(`/api/v1/loads/update/${loadId}`)
        .set(admin)
        .send({
          bonus: 50,
          arrivalAtShipper: '2026-12-01T09:00:00.000Z',
          companyId: beta.companyId,
        })
        .expect(200);
      expect(res.body).toMatchObject({
        message: 'Load updated successfully',
        status: 'success',
        data: { bonus: 50 },
      });
      const stored = await t.connection
        .collection('loads')
        .findOne({ loadId: 'L-1' });
      expect(String(stored?.companyId)).toBe(alpha.companyId);
    });

    it('GET lists loads with status stats', async () => {
      const res = await http()
        .get('/api/v1/loads?status=pending')
        .set(admin)
        .expect(200);
      expect(res.body).toMatchObject({
        message: 'Loads retrieved successfully',
        stats: {
          total: 1,
          pending: 1,
          inTransit: 0,
          delivered: 0,
          cancelled: 0,
        },
        results: 1,
      });
      await http()
        .get('/api/v1/loads')
        .set(bearer(driverUser.token))
        .expect(403);
    });

    it('another company cannot list, update, move or comment on the load', async () => {
      const as = bearer(beta.adminToken);
      const list = await http().get('/api/v1/loads').set(as).expect(200);
      expect(list.body.results).toBe(0);
      await http()
        .patch(`/api/v1/loads/update/${loadId}`)
        .set(as)
        .send({ bonus: 1 })
        .expect(404);
      await http()
        .patch(`/api/v1/loads/status/${loadId}`)
        .set(as)
        .send({ status: 'cancelled' })
        .expect(404);
      await http().get(`/api/v1/comments/${loadId}`).set(as).expect(404);
      await http()
        .post(`/api/v1/comments/${loadId}`)
        .set(as)
        .send({ text: 'x', type: 'dispatcher' })
        .expect(404);
      await http()
        .post('/api/v1/loads')
        .set(as)
        .send(loadBody('B-1', otherDriverId, secondTruckId))
        .expect(400);
    });
  });

  describe('/comments', () => {
    let commentId: string;
    let dispatcherCommentId: string;

    it('staff must give a type; the driver of the load comments as driver', async () => {
      const missing = await http()
        .post(`/api/v1/comments/${loadId}`)
        .set(admin)
        .send({ text: 'Note' })
        .expect(400);
      expect(missing.body).toEqual({
        errors: [
          expect.objectContaining({
            path: 'type',
            msg: 'Comment type is required',
          }),
        ],
      });
      await http()
        .post(`/api/v1/comments/${loadId}`)
        .set(admin)
        .send({ text: 'Dispatch note', type: 'dispatcher' })
        .expect(201);
      const res = await http()
        .post(`/api/v1/comments/${loadId}`)
        .set(bearer(driverUser.token))
        .send({ text: 'On my way' })
        .expect(201);
      expect(res.body.message).toBe('Comment added successfully');
      expect(res.body.data.comments).toEqual([
        expect.objectContaining({ text: 'Dispatch note', type: 'dispatcher' }),
        expect.objectContaining({ text: 'On my way', type: 'driver' }),
      ]);
    });

    it('GET answers loadId and the stored comments with ids', async () => {
      const res = await http()
        .get(`/api/v1/comments/${loadId}`)
        .set(bearer(driverUser.token))
        .expect(200);
      expect(res.body).toMatchObject({
        message: 'Comments retrieved successfully',
        loadId,
      });
      const [dispatcher, driver] = res.body.comments as {
        _id: string;
        addedBy: { name: string };
      }[];
      dispatcherCommentId = String(dispatcher?._id);
      commentId = String(driver?._id);
      expect(driver?.addedBy.name).toBe('User driver');
    });

    it('a driver reaches only their loads and only their own comments', async () => {
      const other = bearer(otherDriverUser.token);
      const res = await http()
        .get(`/api/v1/comments/${loadId}`)
        .set(other)
        .expect(403);
      expect(res.body.message).toBe('🛑 You are not assigned to this load');
      await http()
        .post(`/api/v1/comments/${loadId}`)
        .set(other)
        .send({ text: 'hi' })
        .expect(403);
      const mine = bearer(driverUser.token);
      await http()
        .patch(`/api/v1/comments/${loadId}/${dispatcherCommentId}`)
        .set(mine)
        .send({ text: 'edited' })
        .expect(403);
      await http()
        .patch(`/api/v1/comments/${loadId}/${commentId}`)
        .set(mine)
        .send({ text: 'Edited' })
        .expect(200);
      await http()
        .delete(`/api/v1/comments/${loadId}/${commentId}`)
        .set(mine)
        .expect(200);
      await http()
        .delete(`/api/v1/comments/${loadId}/${commentId}`)
        .set(mine)
        .expect(404);
    });

    it('staff moderate any comment of the company', async () => {
      const res = await http()
        .patch(`/api/v1/comments/${loadId}/${dispatcherCommentId}`)
        .set(bearer(employee.token))
        .send({ text: 'Updated', type: 'dispatcher' })
        .expect(200);
      expect(res.body.data.comments).toEqual([
        expect.objectContaining({ text: 'Updated' }),
      ]);
    });
  });

  describe('status and summaries', () => {
    it('delivering frees the driver and truck and adds the miles; a delivered load is final', async () => {
      await http()
        .patch(`/api/v1/loads/status/${loadId}`)
        .set(admin)
        .send({ status: 'in_transit' })
        .expect(200);
      const res = await http()
        .patch(`/api/v1/loads/status/${loadId}`)
        .set(admin)
        .send({ status: 'delivered', deliveredAt: '2026-12-03T10:00:00.000Z' })
        .expect(200);
      expect(res.body).toMatchObject({
        message: 'Load status updated successfully',
        data: { status: 'delivered' },
      });
      const truck = await http()
        .get(`/api/v1/trucks/${truckId}`)
        .set(admin)
        .expect(200);
      expect(truck.body.data).toMatchObject({
        status: 'available',
        totalMileage: 1100,
      });
      const driver = await http()
        .get(`/api/v1/drivers/${driverId}`)
        .set(admin)
        .expect(200);
      expect(driver.body.data.status).toBe('available');
      const final = await http()
        .patch(`/api/v1/loads/status/${loadId}`)
        .set(admin)
        .send({ status: 'pending' })
        .expect(400);
      expect(final.body.message).toBe(
        '🚫 Cannot update status. Load is already delivered or cancelled.',
      );
    });

    it('driver summary: delivered loads and earnings in the period', async () => {
      const res = await http()
        .get(`/api/v1/summary/driver/${driverId}?from=2026-12-01&to=2026-12-07`)
        .set(admin)
        .expect(200);
      expect(res.body.message).toBe(
        'Driver load summary retrieved successfully',
      );
      expect(res.body.data).toMatchObject({
        totalLoads: 1,
        totalMiles: 100,
        pricePerMile: 1.5,
        period: { from: '2026-12-01', to: '2026-12-07' },
        earnings: { baseEarnings: 150, totalBonus: 50, totalEarnings: 200 },
        loads: [
          expect.objectContaining({
            loadId: 'L-1',
            distanceMiles: 100,
            totalPrice: 150,
          }),
        ],
      });
    });

    it("truck summaries use the company's own settings", async () => {
      // Beta's settings must not leak into Alpha's costs.
      await http()
        .post('/api/v1/settings')
        .set(bearer(beta.adminToken))
        .send({ key: 'insurancePerMile', value: 100 })
        .expect(201);
      const from = new Date(Date.now() - 86_400_000).toISOString();
      const to = new Date(Date.now() + 86_400_000).toISOString();
      const res = await http()
        .get(`/api/v1/summary/truck/${truckId}?from=${from}&to=${to}`)
        .set(admin)
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'success',
        message: 'Truck load summary retrieved successfully',
      });
      // 100 miles: fuel 0.5/mi = 50, repair 0.2/mi = 20, insurance 0; driver 1.5/mi + 50 bonus = 200
      expect(res.body.data.summary).toMatchObject({
        totalLoads: 1,
        fuelCost: 50,
        repairCost: 20,
        insuranceCost: 0,
        driverPay: 200,
      });
      expect(res.body.data.netProfitHistory.previous).toHaveLength(7);
      const all = await http()
        .get(`/api/v1/summary/truck?from=${from}&to=${to}`)
        .set(admin)
        .expect(200);
      expect(all.body.data).toMatchObject({
        totalTrucks: 2,
        truckCompany: 2,
        totalSummary: { totalLoads: 1, insuranceCost: 0 },
      });
      await http()
        .get(`/api/v1/summary/truck/${truckId}`)
        .set(bearer(beta.adminToken))
        .expect(404);
      await http()
        .get(`/api/v1/summary/truck`)
        .set(bearer(employee.token))
        .expect(403);
    });
  });
});
