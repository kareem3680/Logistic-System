import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

/**
 * The identity routes' contract, frozen from the Express controllers (src/legacy/modules/identity/controllers, removed after af216c6):
 * status codes, body keys and messages. Changes made on purpose are listed in docs/migration/equivalence.md.
 */
const userShape = {
  id: expect.any(String),
  name: expect.any(String),
  active: expect.any(Boolean),
  email: expect.any(String),
  role: expect.any(String),
  jobId: expect.any(Number),
};
const pagination = {
  currentPage: expect.any(Number),
  limit: expect.any(Number),
  totalDocs: expect.any(Number),
  totalPages: expect.any(Number),
};

describe('Identity contract (e2e)', () => {
  let t: TestApp;
  let superToken: string;
  let alpha: Tenant;

  beforeAll(async () => {
    t = await createTestApp();
    await seedSuperAdmin(t);
    superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    alpha = await createTenant(t, superToken, 'Alpha');
  });
  afterAll(() => t.close());

  describe('POST /auth/logIn', () => {
    it('answers 200 with message, data and token', async () => {
      const res = await t
        .http()
        .post('/api/v1/auth/logIn')
        .send({ email: 'admin@alpha.test', password: 'Admin123' })
        .expect(200);
      expect(res.body).toEqual({
        message: 'Logged in successfully',
        data: expect.objectContaining(userShape),
        token: expect.any(String),
      });
      expect(res.body.data).not.toHaveProperty('password');
    });

    it('answers the same 401 for a wrong password and an unknown email', async () => {
      const wrong = await t
        .http()
        .post('/api/v1/auth/logIn')
        .send({ email: 'admin@alpha.test', password: 'nope1' })
        .expect(401);
      const unknown = await t
        .http()
        .post('/api/v1/auth/logIn')
        .send({ email: 'ghost@alpha.test', password: 'nope1' })
        .expect(401);
      expect(wrong.body).toEqual({
        status: 'fail',
        message: 'Invalid email or password',
      });
      expect(unknown.body).toEqual(wrong.body);
    });

    it('answers validation errors in the express-validator shape', async () => {
      const res = await t
        .http()
        .post('/api/v1/auth/logIn')
        .send({ email: 'bad' })
        .expect(400);
      expect(res.body).toEqual({
        errors: expect.arrayContaining([
          {
            type: 'field',
            msg: expect.any(String),
            path: 'email',
            location: 'body',
          },
          {
            type: 'field',
            msg: expect.any(String),
            path: 'password',
            location: 'body',
          },
        ]),
      });
    });
  });

  it('POST /auth/signUp is closed', () =>
    t
      .http()
      .post('/api/v1/auth/signUp')
      .send({})
      .expect(403)
      .expect((res: Response) => expect(res.body.status).toBe('fail')));

  it('a protected route without a token answers 401 not logged in', async () => {
    const res = await t
      .http()
      .get('/api/v1/userDashboard/getMyData')
      .expect(401);
    expect(res.body).toEqual({
      status: 'fail',
      message: expect.stringContaining('not logged in'),
    });
  });

  describe('/userDashboard', () => {
    it('GET /getMyData answers status, message and data', async () => {
      const res = await t
        .http()
        .get('/api/v1/userDashboard/getMyData')
        .set(bearer(alpha.adminToken))
        .expect(200);
      expect(res.body).toEqual({
        status: 'success',
        message: 'User data retrieved successfully',
        data: expect.objectContaining(userShape),
      });
    });

    it('PATCH /updateMyData changes name, email and phone only', async () => {
      const res = await t
        .http()
        .patch('/api/v1/userDashboard/updateMyData')
        .set(bearer(alpha.adminToken))
        .send({ name: 'Alpha Boss', role: 'super-admin' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'success',
        message: 'User data updated successfully',
        data: { name: 'Alpha Boss', role: 'admin' },
      });
    });
  });

  describe('/adminDashboard', () => {
    let employeeId: string;

    it('POST creates a user: 201 with message and data', async () => {
      const res = await t
        .http()
        .post('/api/v1/adminDashboard')
        .set(bearer(alpha.adminToken))
        .send({
          name: 'Emp One',
          email: 'emp1@alpha.test',
          phone: '1',
          password: 'Emp12345',
          passwordConfirmation: 'Emp12345',
        })
        .expect(201);
      expect(res.body).toEqual({
        message: 'User created successfully',
        data: expect.objectContaining({ ...userShape, role: 'employee' }),
      });
      employeeId = res.body.data.id;
      t.mail.assertSent({
        to: 'emp1@alpha.test',
        subject: 'Welcome to Logistics System',
      });
    });

    it('POST with a taken email answers 409', () =>
      t
        .http()
        .post('/api/v1/adminDashboard')
        .set(bearer(alpha.adminToken))
        .send({
          name: 'Emp Dup',
          email: 'emp1@alpha.test',
          phone: '1',
          password: 'Emp12345',
          passwordConfirmation: 'Emp12345',
        })
        .expect(409, { status: 'fail', message: 'Email already in use' }));

    it('GET lists with stats and pagination', async () => {
      const res = await t
        .http()
        .get('/api/v1/adminDashboard')
        .set(bearer(alpha.adminToken))
        .expect(200);
      expect(res.body).toEqual({
        message: 'Users fetched successfully',
        stats: { total: 2, drivers: 0, admins: 1, employee: 1 },
        results: 2,
        data: expect.any(Array),
        paginationResult: expect.objectContaining(pagination),
      });
    });

    it('GET /:id answers message and data; a bad id answers 400', async () => {
      const res = await t
        .http()
        .get(`/api/v1/adminDashboard/${employeeId}`)
        .set(bearer(alpha.adminToken))
        .expect(200);
      expect(res.body).toEqual({
        message: 'User retrieved successfully',
        data: expect.objectContaining({ id: employeeId }),
      });
      await t
        .http()
        .get('/api/v1/adminDashboard/not-an-id')
        .set(bearer(alpha.adminToken))
        .expect(400);
    });

    it('PATCH /:id changes the role', async () => {
      const res = await t
        .http()
        .patch(`/api/v1/adminDashboard/${employeeId}`)
        .set(bearer(alpha.adminToken))
        .send({ role: 'driver' })
        .expect(200);
      expect(res.body).toMatchObject({
        message: 'User role updated successfully',
        data: { role: 'driver' },
      });
    });

    it('PATCH /deactivate/:id and /activate/:id answer 202 and block or allow sign-in', async () => {
      await t
        .http()
        .patch(`/api/v1/adminDashboard/deactivate/${employeeId}`)
        .set(bearer(alpha.adminToken))
        .expect(202, { message: 'User deactivated successfully' });
      await t
        .http()
        .post('/api/v1/auth/logIn')
        .send({ email: 'emp1@alpha.test', password: 'Emp12345' })
        .expect(403);
      await t
        .http()
        .patch(`/api/v1/adminDashboard/activate/${employeeId}`)
        .set(bearer(alpha.adminToken))
        .expect(202, { message: 'User activated successfully' });
      await logIn(t, 'emp1@alpha.test', 'Emp12345');
    });

    it('an employee cannot create users (403 with the legacy message)', async () => {
      await t
        .http()
        .post('/api/v1/adminDashboard')
        .set(bearer(superToken))
        .send({
          name: 'Emp Two',
          email: 'emp2@alpha.test',
          phone: '1',
          password: 'Emp12345',
          passwordConfirmation: 'Emp12345',
          companyId: alpha.companyId,
        })
        .expect(201);
      const token = await logIn(t, 'emp2@alpha.test', 'Emp12345');
      await t
        .http()
        .post('/api/v1/adminDashboard')
        .set(bearer(token))
        .send({})
        .expect(403, {
          status: 'fail',
          message: 'You are not authorized to access this route',
        });
    });
  });

  describe('/companies', () => {
    it('GET lists companies with usersCount and totalUsers', async () => {
      const res = await t
        .http()
        .get('/api/v1/companies')
        .set(bearer(superToken))
        .expect(200);
      expect(res.body).toEqual({
        status: 'success',
        results: 1,
        totalUsers: expect.any(Number),
        data: [
          expect.objectContaining({
            id: alpha.companyId,
            name: 'Alpha',
            usersCount: expect.any(Number),
          }),
        ],
        paginationResult: expect.objectContaining(pagination),
      });
    });

    it('GET /:id, PATCH /:id answer status and data', async () => {
      await t
        .http()
        .get(`/api/v1/companies/${alpha.companyId}`)
        .set(bearer(superToken))
        .expect(200)
        .expect((res: Response) =>
          expect(res.body).toMatchObject({
            status: 'success',
            data: { id: alpha.companyId, usersCount: expect.any(Number) },
          }),
        );
      const res = await t
        .http()
        .patch(`/api/v1/companies/${alpha.companyId}`)
        .set(bearer(superToken))
        .send({ phone: '555' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'success',
        data: { phone: '555', updatedBy: 'Super Admin' },
      });
    });

    it('PATCH /deactivate/:id answers { mes } and 400 when already inactive', async () => {
      const beta = await createTenant(t, superToken, 'Beta');
      await t
        .http()
        .patch(`/api/v1/companies/deactivate/${beta.companyId}`)
        .set(bearer(superToken))
        .expect(200, { mes: 'company deactivated successfully' });
      await t
        .http()
        .patch(`/api/v1/companies/deactivate/${beta.companyId}`)
        .set(bearer(superToken))
        .expect(400, { status: 'fail', message: 'Company already inactive' });
      await t
        .http()
        .patch(`/api/v1/companies/activate/${beta.companyId}`)
        .set(bearer(superToken))
        .expect(200, { mes: 'company activated successfully' });
    });

    it('is closed to company admins', () =>
      t
        .http()
        .get('/api/v1/companies')
        .set(bearer(alpha.adminToken))
        .expect(403));
  });

  describe('passwords', () => {
    it('reset: send, verify, reset, and the code is spent', async () => {
      await t
        .http()
        .post('/api/v1/forgetPassword/sendResetCode')
        .send({ email: 'emp1@alpha.test' })
        .expect(200, { message: 'Reset code sent to your email' });
      const code = /reset code is (\d{6})/.exec(
        t.mail.assertSent({
          to: 'emp1@alpha.test',
          subject: 'Reset your password',
        }).text ?? '',
      )?.[1];
      expect(code).toMatch(/^\d{6}$/);

      await t
        .http()
        .post('/api/v1/forgetPassword/verifyResetCode')
        .send({
          email: 'emp1@alpha.test',
          resetCode: '000000' === code ? '111111' : '000000',
        })
        .expect(401);
      await t
        .http()
        .post('/api/v1/forgetPassword/verifyResetCode')
        .send({ email: 'emp1@alpha.test', resetCode: code })
        .expect(200, { message: 'Reset code verified successfully' });
      const reset = await t
        .http()
        .put('/api/v1/forgetPassword/resetPassword')
        .send({
          email: 'emp1@alpha.test',
          newPassword: 'Reset123',
          confirmNewPassword: 'Reset123',
        })
        .expect(200);
      expect(reset.body).toEqual({
        message: 'Password has been reset successfully',
        token: expect.any(String),
      });
      await t
        .http()
        .put('/api/v1/forgetPassword/resetPassword')
        .send({
          email: 'emp1@alpha.test',
          newPassword: 'Again123',
          confirmNewPassword: 'Again123',
        })
        .expect(400);
      await logIn(t, 'emp1@alpha.test', 'Reset123');
    });

    it('send answers the same for an unknown email and sends nothing', async () => {
      t.mail.clear();
      await t
        .http()
        .post('/api/v1/forgetPassword/sendResetCode')
        .send({ email: 'ghost@alpha.test' })
        .expect(200, { message: 'Reset code sent to your email' });
      t.mail.assertNotSent();
    });

    it('PATCH /updatePassword answers status, message, data and token, and revokes earlier tokens', async () => {
      const old = await logIn(t, 'emp1@alpha.test', 'Reset123');
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const res = await t
        .http()
        .patch('/api/v1/updatePassword')
        .set(bearer(old))
        .send({
          currentPassword: 'Reset123',
          newPassword: 'Newer123',
          newPasswordConfirm: 'Newer123',
        })
        .expect(200);
      expect(res.body).toEqual({
        status: 'success',
        message: 'Password updated successfully',
        data: expect.objectContaining(userShape),
        token: expect.any(String),
      });
      await t
        .http()
        .get('/api/v1/userDashboard/getMyData')
        .set(bearer(res.body.token))
        .expect(200);
      await t
        .http()
        .get('/api/v1/userDashboard/getMyData')
        .set(bearer(old))
        .expect(401, {
          status: 'fail',
          message: 'Password changed recently. Please login again.',
        });
    });
  });
});
