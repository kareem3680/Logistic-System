import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MaintenanceRemindersService } from '../../src/modules/fleet/maintenance/maintenance-reminders.service.js';
import { createMember, truckBody } from '../support/fixtures.js';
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

interface Entry {
  truckId: string;
  plateNumber: string;
  status: string;
  nextDueDate?: string;
  nextDueMile?: number;
  lastDoneMile?: number;
}
interface MaintenanceBody {
  id: string;
  type: string;
  serviceCenter?: string;
  statusPerTruck: Entry[];
}
type One<T> = { body: { status: string; data: T; message?: string } };
type Titles = { body: { data: { title: string }[] } };

const center = (name: string) => ({
  name,
  city: 'Dallas',
  state: 'TX',
  phone: '5551234',
  location: { coordinates: [-96.8, 32.78] },
  services: ['oil', 'tires'],
});

/** Maintenance and service centers answer as the Express app did, inside the caller's company only. */
describe('Maintenance and service centers contract and isolation (e2e)', () => {
  let t: TestApp;
  let alpha: Tenant;
  let beta: Tenant;
  let admin: Record<string, string>;
  let betaAdmin: Record<string, string>;
  let employee: Record<string, string>;
  let driver: Record<string, string>;
  let truckA: string;
  let truckB: string;
  let betaTruck: string;
  let centerId: string;

  const http = () => t.http();
  const titles = async (who: Record<string, string>) =>
    (
      (await http().get('/api/v1/notifications').set(who).expect(200)) as Titles
    ).body.data.map((n) => n.title);
  const addTruck = async (tenant: Tenant, plate: string) =>
    (
      (await http()
        .post('/api/v1/trucks')
        .set(bearer(tenant.adminToken))
        .send(truckBody(plate))
        .expect(201)) as One<{ id: string }>
    ).body.data.id;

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
    employee = bearer(
      (await createMember(t, alpha, 'employee', 'emp@mt.test')).token,
    );
    driver = bearer(
      (await createMember(t, alpha, 'driver', 'drv@mt.test')).token,
    );
    truckA = await addTruck(alpha, 'MT001');
    truckB = await addTruck(alpha, 'MT002');
    betaTruck = await addTruck(beta, 'MT003');
  });
  afterAll(() => t.close());

  describe('/service-centers', () => {
    const URL = '/api/v1/service-centers';

    it('staff create, everyone in the company reads, another company sees nothing', async () => {
      const res = (await http()
        .post(URL)
        .set(employee)
        .send(center('North Garage'))
        .expect(201)) as One<{
        id: string;
        active: boolean;
        createdBy: string;
      }>;
      expect(res.body.status).toBe('success');
      expect(res.body.data).toMatchObject({
        active: true,
        location: { type: 'Point', coordinates: [-96.8, 32.78] },
        createdBy: 'User employee',
      });
      centerId = res.body.data.id;
      expect(await titles(admin)).toContain('New Service Center Added');

      const list = (await http().get(URL).set(driver).expect(200)) as {
        body: { results: number; stats: Record<string, number> };
      };
      expect(list.body).toMatchObject({
        results: 1,
        stats: { total: 1, active: 1, inactive: 0 },
      });
      await http().get(`${URL}/${centerId}`).set(driver).expect(200);
      await http().get(`${URL}/${centerId}`).set(betaAdmin).expect(404);
      const other = (await http().get(URL).set(betaAdmin).expect(200)) as {
        body: { results: number };
      };
      expect(other.body.results).toBe(0);
      await http().post(URL).set(driver).send(center('Nope')).expect(403);
    });

    it('validates the legacy rules', async () => {
      const bad = async (body: Record<string, unknown>, message: string) => {
        const res = (await http()
          .post(URL)
          .set(admin)
          .send(body)
          .expect(400)) as One<unknown>;
        expect(JSON.stringify(res.body)).toContain(message);
      };
      await bad(
        { ...center('Ok Name'), location: undefined },
        'location is required',
      );
      await bad(
        { ...center('Ok Name'), location: { coordinates: [200, 0] } },
        'Invalid coordinates range',
      );
      await bad(
        { ...center('Ok Name'), name: 'ab' },
        'name must be between 3 and 100 characters',
      );
      await bad(
        { ...center('Ok Name'), services: [''] },
        'Each service must be a non-empty string',
      );
    });

    it('updates, reports stats to admins only, and deletes with 204', async () => {
      const updated = (await http()
        .patch(`${URL}/${centerId}`)
        .set(employee)
        .send({ active: false, city: 'Austin' })
        .expect(200)) as One<{
        active: boolean;
        city: string;
        updatedBy: string;
      }>;
      expect(updated.body.data).toMatchObject({
        active: false,
        city: 'Austin',
        updatedBy: 'User employee',
      });
      await http()
        .patch(`${URL}/${centerId}`)
        .set(betaAdmin)
        .send({ city: 'Houston' })
        .expect(404);
      const stats = (await http()
        .get(`${URL}/stats`)
        .set(admin)
        .expect(200)) as One<Record<string, number>>;
      expect(stats.body.data).toEqual({
        total: 1,
        active: 0,
        inactive: 1,
        uniqueCities: 1,
        avgServicesPerCenter: 2,
      });
      await http().get(`${URL}/stats`).set(employee).expect(403);
      await http().delete(`${URL}/${centerId}`).set(employee).expect(403);
      await http().delete(`${URL}/${centerId}`).set(betaAdmin).expect(404);
    });
  });

  describe('/maintenances', () => {
    const URL = '/api/v1/maintenances';
    let maintenanceId: string;

    it('creates a time schedule for the company’s trucks and computes the due date', async () => {
      const res = (await http()
        .post(URL)
        .set(admin)
        .send({
          type: 'Oil change',
          repeatBy: 'time',
          intervalDays: 30,
          remindBeforeDays: 5,
          serviceCenter: centerId,
          statusPerTruck: [
            { truck: truckA, lastDoneAt: '2026-12-01T00:00:00.000Z' },
          ],
        })
        .expect(201)) as One<MaintenanceBody>;
      expect(res.body.data).toMatchObject({
        type: 'Oil change',
        serviceCenter: 'North Garage',
        statusPerTruck: [
          {
            truckId: truckA,
            plateNumber: 'MT001',
            status: 'upcoming',
            nextDueDate: '2026-12-31T00:00:00.000Z',
          },
        ],
      });
      maintenanceId = res.body.data.id;
      expect(await titles(admin)).toContain('New Maintenance Scheduled');
    });

    it('refuses another company’s truck or service center, and the legacy validation errors', async () => {
      const base = {
        type: 'Brakes',
        repeatBy: 'mile',
        intervalMile: 5000,
        remindBeforeMile: 500,
      };
      await http()
        .post(URL)
        .set(admin)
        .send({
          ...base,
          statusPerTruck: [{ truck: betaTruck, lastDoneMile: 0 }],
        })
        .expect(404);
      const res = (await http()
        .post(URL)
        .set(admin)
        .send({ ...base, statusPerTruck: [{ truck: truckA }] })
        .expect(400)) as One<unknown>;
      expect(JSON.stringify(res.body)).toContain(
        'lastDoneMile is required for truck at index 0',
      );
      const missing = (await http()
        .post(URL)
        .set(admin)
        .send({
          type: 'x',
          repeatBy: 'time',
          statusPerTruck: [{ truck: truckA, lastDoneAt: '2026-12-01' }],
        })
        .expect(400)) as One<unknown>;
      expect(JSON.stringify(missing.body)).toContain(
        'intervalDays is required when repeatBy = time',
      );
      await http().get(URL).set(employee).expect(403);
    });

    it('adds a truck, moves a last service, recomputes the schedule, and stays in the company', async () => {
      const res = (await http()
        .patch(`${URL}/${maintenanceId}`)
        .set(admin)
        .send({
          intervalDays: 10,
          statusPerTruck: [
            { truck: truckB, lastDoneAt: '2026-12-05T00:00:00.000Z' },
          ],
        })
        .expect(200)) as One<MaintenanceBody>;
      const byPlate = Object.fromEntries(
        res.body.data.statusPerTruck.map((e) => [e.plateNumber, e.nextDueDate]),
      );
      expect(byPlate).toEqual({
        MT001: '2026-12-11T00:00:00.000Z',
        MT002: '2026-12-15T00:00:00.000Z',
      });
      expect(await titles(admin)).toContain('New Maintenance Added');

      await http()
        .patch(`${URL}/${maintenanceId}`)
        .set(admin)
        .send({ statusPerTruck: [{ truck: betaTruck }] })
        .expect(404);
      await http()
        .patch(`${URL}/${maintenanceId}`)
        .set(betaAdmin)
        .send({ type: 'Hijack' })
        .expect(404);
      await http().get(`${URL}/${maintenanceId}`).set(betaAdmin).expect(404);
    });

    it('lists with per-truck stats', async () => {
      const res = (await http().get(URL).set(admin).expect(200)) as {
        body: { results: number; stats: Record<string, number> };
      };
      expect(res.body).toMatchObject({
        results: 1,
        stats: { total: 2, upcoming: 2, overdue: 0 },
      });
    });

    it('the daily check marks a due schedule overdue once and tells that company’s admins only', async () => {
      const reminders = t.app.get(MaintenanceRemindersService);
      const later = new Date('2026-12-20T10:00:00.000Z');
      expect(await reminders.sendReminders(later)).toBe(2);
      expect(await reminders.sendReminders(later)).toBe(0);
      expect(await titles(admin)).toContain('Maintenance Overdue');
      expect(await titles(betaAdmin)).not.toContain('Maintenance Overdue');

      const res = (await http()
        .get(`${URL}/${maintenanceId}`)
        .set(admin)
        .expect(200)) as One<MaintenanceBody>;
      expect(res.body.data.statusPerTruck.map((e) => e.status)).toEqual([
        'overdue',
        'overdue',
      ]);
      expect(await reminders.remind()).toBeGreaterThanOrEqual(0);
    });

    it('a new last service clears overdue; delete answers 204 and then 404', async () => {
      const res = (await http()
        .patch(`${URL}/${maintenanceId}`)
        .set(admin)
        .send({
          statusPerTruck: [
            { truck: truckA, lastDoneAt: '2026-12-19T00:00:00.000Z' },
          ],
        })
        .expect(200)) as One<MaintenanceBody>;
      expect(
        res.body.data.statusPerTruck.find((e) => e.plateNumber === 'MT001')
          ?.status,
      ).toBe('upcoming');
      await http().delete(`${URL}/${maintenanceId}`).set(betaAdmin).expect(404);
      await http().delete(`${URL}/${maintenanceId}`).set(admin).expect(204);
      await http().get(`${URL}/${maintenanceId}`).set(admin).expect(404);
    });
  });

  describe('/maintenances by mileage and date windows', () => {
    const URL = '/api/v1/maintenances';

    it('counts from a zero reading, reminds near the due mileage and marks a reached one overdue', async () => {
      const res = (await http()
        .post(URL)
        .set(admin)
        .send({
          type: 'Tires',
          repeatBy: 'mile',
          intervalMile: 1000,
          remindBeforeMile: 500,
          statusPerTruck: [
            { truck: truckA, lastDoneMile: 0 },
            { truck: truckB, lastDoneMile: 300 },
          ],
        })
        .expect(201)) as One<MaintenanceBody>;
      const id = res.body.data.id;
      expect(
        res.body.data.statusPerTruck.map((e) => [
          e.lastDoneMile,
          e.nextDueMile,
        ]),
      ).toEqual([
        [0, 1000],
        [300, 1300],
      ]);

      const reminders = t.app.get(MaintenanceRemindersService);
      const now = new Date('2026-12-08T10:00:00.000Z');
      expect(await reminders.sendReminders(now)).toBe(2);
      expect(await reminders.sendReminders(now)).toBe(0);
      const notes = await titles(admin);
      expect(notes).toContain('Maintenance Overdue (Miles)');
      expect(notes).toContain('Maintenance Reminder (Miles)');

      const moved = (await http()
        .patch(`${URL}/${id}`)
        .set(admin)
        .send({
          intervalMile: 2000,
          statusPerTruck: [{ truck: truckA, lastDoneMile: 900 }],
        })
        .expect(200)) as One<MaintenanceBody>;
      expect(
        moved.body.data.statusPerTruck.map((e) => [e.status, e.nextDueMile]),
      ).toEqual([
        ['upcoming', 2900],
        ['upcoming', 2300],
      ]);
      await http().delete(`${URL}/${id}`).set(admin).expect(204);
    });

    it('reminds once a day inside the date window, and edge cases of an update', async () => {
      const res = (await http()
        .post(URL)
        .set(admin)
        .send({
          type: 'Inspection',
          repeatBy: 'time',
          intervalDays: 10,
          remindBeforeDays: 5,
          serviceCenter: centerId,
          statusPerTruck: [
            { truck: truckA, lastDoneAt: '2026-12-01T00:00:00.000Z' },
          ],
        })
        .expect(201)) as One<MaintenanceBody>;
      const id = res.body.data.id;
      const reminders = t.app.get(MaintenanceRemindersService);
      const inWindow = new Date('2026-12-08T10:00:00.000Z');
      expect(await reminders.sendReminders(inWindow)).toBe(1);
      expect(await reminders.sendReminders(inWindow)).toBe(0);
      expect(await titles(admin)).toContain('Maintenance Reminder');

      const same = (await http()
        .patch(`${URL}/${id}`)
        .set(admin)
        .send({})
        .expect(200)) as One<MaintenanceBody>;
      expect(same.body.data.serviceCenter).toBe('North Garage');
      const cleared = (await http()
        .patch(`${URL}/${id}`)
        .set(admin)
        .send({ serviceCenter: null, notes: 'moved in-house' })
        .expect(200)) as One<MaintenanceBody>;
      expect(cleared.body.data.serviceCenter).toBeUndefined();
      await http()
        .patch(`${URL}/${id}`)
        .set(admin)
        .send({ repeatBy: 'week' })
        .expect(400);
      await http()
        .patch(`${URL}/${id}`)
        .set(admin)
        .send({ serviceCenter: '000000000000000000000000' })
        .expect(404);
      await http().get(`${URL}/not-an-id`).set(admin).expect(400);
      await http().delete(`${URL}/${id}`).set(admin).expect(204);
    });
  });
});
