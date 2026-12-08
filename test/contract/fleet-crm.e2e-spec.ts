import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createMember,
  customerBody,
  driverBody,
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

interface Body {
  message: string;
  data: Record<string, unknown> & { id: string; _id: string };
}

/** The fleet, CRM and workspace routes answer the shapes, codes and messages the Express app did. */
describe('Fleet, CRM and workspace contract (e2e)', () => {
  let t: TestApp;
  let superToken: string;
  let tenant: Tenant;
  let admin: Record<string, string>;
  let employee: { id: string; token: string };
  let driverUser: { id: string; token: string };

  beforeAll(async () => {
    t = await createTestApp();
    await seedSuperAdmin(t);
    superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    tenant = await createTenant(t, superToken, 'Contract Co');
    admin = bearer(tenant.adminToken);
    employee = await createMember(t, tenant, 'employee', 'emp@contract.test');
    driverUser = await createMember(t, tenant, 'driver', 'drv@contract.test');
  });
  afterAll(() => t.close());

  describe('/trucks', () => {
    let truckId: string;

    it('POST creates a truck (201) and returns the sanitized truck', async () => {
      const res = await t
        .http()
        .post('/api/v1/trucks')
        .set(admin)
        .send(truckBody('ABC123'))
        .expect(201);
      const body = res.body as Body;
      expect(body.message).toBe('Truck created successfully');
      expect(body.data).toMatchObject({
        plateNumber: 'ABC123',
        type: 'van',
        status: 'available',
      });
      truckId = body.data.id;
    });

    it('rejects a type the model does not allow with a validation error', async () => {
      const res = await t
        .http()
        .post('/api/v1/trucks')
        .set(admin)
        .send({ ...truckBody('XYZ999'), type: 'flatbed' })
        .expect(400);
      expect(res.body).toEqual({
        errors: [
          expect.objectContaining({ path: 'type', msg: 'Invalid truck type' }),
        ],
      });
    });

    it('rejects a duplicate plate number', () =>
      t
        .http()
        .post('/api/v1/trucks')
        .set(admin)
        .send(truckBody('ABC123'))
        .expect(400));

    it('GET lists trucks with status stats and pagination for staff', async () => {
      const res = await t
        .http()
        .get('/api/v1/trucks')
        .set(bearer(employee.token))
        .expect(200);
      expect(res.body).toMatchObject({
        stats: expect.any(Object),
        results: 1,
        data: [expect.objectContaining({ id: truckId })],
        paginationResult: expect.any(Object),
      });
    });

    it('employees cannot create, drivers cannot read, anonymous callers get 401', async () => {
      await t
        .http()
        .post('/api/v1/trucks')
        .set(bearer(employee.token))
        .send(truckBody('EMP111'))
        .expect(403);
      await t
        .http()
        .get('/api/v1/trucks')
        .set(bearer(driverUser.token))
        .expect(403);
      await t.http().get('/api/v1/trucks').expect(401);
    });

    it('PATCH, GET by id and DELETE work, then the truck is gone', async () => {
      await t
        .http()
        .patch(`/api/v1/trucks/${truckId}`)
        .set(admin)
        .send({ model: 'Freightliner' })
        .expect(200);
      const res = await t
        .http()
        .get(`/api/v1/trucks/${truckId}`)
        .set(admin)
        .expect(200);
      expect((res.body as Body).data.model).toBe('Freightliner');
      await t.http().delete(`/api/v1/trucks/${truckId}`).set(admin).expect(200);
      await t.http().get(`/api/v1/trucks/${truckId}`).set(admin).expect(404);
    });

    it('a malformed id is a 400', () =>
      t.http().get('/api/v1/trucks/not-an-id').set(admin).expect(400));
  });

  describe('/drivers', () => {
    let driverId: string;

    it('POST needs a user with the driver role', async () => {
      const res = await t
        .http()
        .post('/api/v1/drivers')
        .set(admin)
        .send(driverBody(employee.id, 'LIC-1'))
        .expect(400);
      expect(res.body).toEqual({
        status: 'fail',
        message: "User role must be 'driver'",
      });
    });

    it('POST creates the driver profile (201)', async () => {
      const res = await t
        .http()
        .post('/api/v1/drivers')
        .set(admin)
        .send(driverBody(driverUser.id, 'LIC-1'))
        .expect(201);
      const body = res.body as Body;
      expect(body.data).toMatchObject({
        name: 'John Driver',
        licenseNumber: 'LIC-1',
        status: 'available',
      });
      driverId = body.data.id;
    });

    it('one driver profile per user', () =>
      t
        .http()
        .post('/api/v1/drivers')
        .set(admin)
        .send(driverBody(driverUser.id, 'LIC-2'))
        .expect(400));

    it('PATCH accepts multipart fields and refuses non-PDF documents', async () => {
      await t
        .http()
        .patch(`/api/v1/drivers/${driverId}`)
        .set(admin)
        .field('phone', '5559999')
        .expect(200);
      const res = await t
        .http()
        .patch(`/api/v1/drivers/${driverId}`)
        .set(admin)
        .attach('documents', Buffer.from('hello'), {
          filename: 'a.txt',
          contentType: 'text/plain',
        })
        .expect(400);
      expect((res.body as { message: string }).message).toContain(
        'Only PDF files are allowed',
      );
    });

    it('refuses a file declared as a PDF whose content is not one', async () => {
      const res = await t
        .http()
        .patch(`/api/v1/drivers/${driverId}`)
        .set(admin)
        .attach('documents', Buffer.from('<html>not a pdf</html>'), {
          filename: 'a.pdf',
          contentType: 'application/pdf',
        })
        .expect(400);
      expect((res.body as { message: string }).message).toBe(
        'Only PDF files are allowed. "a.pdf" is not a PDF.',
      );
    });

    it('PDF uploads answer 503 while file storage is not configured', () =>
      t
        .http()
        .patch(`/api/v1/drivers/${driverId}`)
        .set(admin)
        .attach('documents', Buffer.from('%PDF-1.4'), {
          filename: 'a.pdf',
          contentType: 'application/pdf',
        })
        .expect(503));

    it('GET by id returns the driver to staff', async () => {
      const res = await t
        .http()
        .get(`/api/v1/drivers/${driverId}`)
        .set(bearer(employee.token))
        .expect(200);
      expect((res.body as Body).data.phone).toBe('5559999');
    });
  });

  describe('/customers', () => {
    it('POST creates, a duplicate email is refused, GET lists with type stats', async () => {
      await t
        .http()
        .post('/api/v1/customers')
        .set(admin)
        .send(customerBody('Acme Corp', 'acme@x.test'))
        .expect(201);
      await t
        .http()
        .post('/api/v1/customers')
        .set(admin)
        .send(customerBody('Acme Two', 'acme@x.test'))
        .expect(400);
      const res = await t
        .http()
        .get('/api/v1/customers')
        .set(bearer(employee.token))
        .expect(200);
      expect(res.body).toMatchObject({
        message: 'Customers fetched successfully',
        stats: { total: 1, shipper: 1, receiver: 0 },
        results: 1,
      });
    });

    it('drivers cannot reach customers', () =>
      t
        .http()
        .get('/api/v1/customers')
        .set(bearer(driverUser.token))
        .expect(403));
  });

  describe('/job-applications', () => {
    let applicationId: string;
    const application = {
      fullName: 'Jane Doe',
      email: 'jane@apply.test',
      phone: '5550000',
      jobTitle: 'Dispatcher',
      location: 'Remote',
      cvLink: 'https://cv.example.com/jane.pdf',
    };

    it('POST is public, answers 201 and emails the applicant', async () => {
      const res = await t
        .http()
        .post('/api/v1/job-applications')
        .send(application)
        .expect(201);
      const body = res.body as Body;
      expect(body.message).toBe('Application submitted successfully');
      expect(body.data).toMatchObject({
        fullName: 'Jane Doe',
        status: 'pending',
      });
      applicationId = body.data.id;
      await new Promise((resolve) => setTimeout(resolve, 50));
      t.mail.assertSent({
        to: 'jane@apply.test',
        subject: 'Application Received for Dispatcher',
      });
    });

    it('POST validates the CV link', () =>
      t
        .http()
        .post('/api/v1/job-applications')
        .send({ ...application, cvLink: 'not a url' })
        .expect(400));

    it('only super-admins list applications and set their status', async () => {
      await t.http().get('/api/v1/job-applications').set(admin).expect(403);
      const list = await t
        .http()
        .get('/api/v1/job-applications')
        .set(bearer(superToken))
        .expect(200);
      expect(list.body).toMatchObject({
        message: 'Job applications retrieved successfully',
        results: 1,
      });
      const res = await t
        .http()
        .patch(`/api/v1/job-applications/status/${applicationId}`)
        .set(bearer(superToken))
        .send({ status: 'reviewed' })
        .expect(200);
      expect((res.body as Body).data).toMatchObject({
        status: 'reviewed',
        reviewedBy: expect.any(String),
      });
    });

    it('an unknown application is a 404', () =>
      t
        .http()
        .patch('/api/v1/job-applications/status/0123456789abcdef01234567')
        .set(bearer(superToken))
        .send({ status: 'accepted' })
        .expect(404)
        .expect((res: Response) =>
          expect(res.body).toEqual({
            status: 'fail',
            message: 'Application not found',
          }),
        ));
  });

  describe('/ui-settings/palette', () => {
    const colors = {
      mode: 'dark',
      title: 'Night',
      primary: { main: '#111', contrastText: '#fff' },
    };

    it('POST needs a mode', async () => {
      const res = await t
        .http()
        .post('/api/v1/ui-settings/palette')
        .set(admin)
        .send({ title: 'x' })
        .expect(400);
      expect(res.body).toEqual({
        status: 'fail',
        message: 'Mode is required to create a palette',
      });
    });

    it('activating a palette deactivates the others; every member can read them', async () => {
      const first = await t
        .http()
        .post('/api/v1/ui-settings/palette')
        .set(admin)
        .send({ ...colors, active: true })
        .expect(201);
      const firstId = (first.body as Body).data._id;
      const second = await t
        .http()
        .post('/api/v1/ui-settings/palette')
        .set(admin)
        .send({ ...colors, title: 'Day', mode: 'light', active: true })
        .expect(201);
      expect((second.body as Body).data).toMatchObject({
        active: true,
        primary: { main: '#111' },
      });
      const res = await t
        .http()
        .get(`/api/v1/ui-settings/palette/${firstId}`)
        .set(bearer(driverUser.token))
        .expect(200);
      expect((res.body as Body).data.active).toBe(false);
    });

    it('only admins change palettes; super-admins have no company palette', async () => {
      await t
        .http()
        .post('/api/v1/ui-settings/palette')
        .set(bearer(employee.token))
        .send(colors)
        .expect(403);
      await t
        .http()
        .get('/api/v1/ui-settings/palette')
        .set(bearer(superToken))
        .expect(403);
    });

    it('an empty colour is refused', () =>
      t
        .http()
        .post('/api/v1/ui-settings/palette')
        .set(admin)
        .send({ mode: 'dark', primary: { main: '' } })
        .expect(400));
  });
});
