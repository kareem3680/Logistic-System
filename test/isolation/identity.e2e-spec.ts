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

/** One company's users must never see or change another company's users. */
describe('Identity tenant isolation (e2e)', () => {
  let t: TestApp;
  let superToken: string;
  let alpha: Tenant;
  let beta: Tenant;
  let alphaEmployee: string;

  beforeAll(async () => {
    t = await createTestApp();
    await seedSuperAdmin(t);
    superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    [alpha, beta] = await Promise.all([
      createTenant(t, superToken, 'Alpha'),
      createTenant(t, superToken, 'Beta'),
    ]);
    const res = await t
      .http()
      .post('/api/v1/adminDashboard')
      .set(bearer(alpha.adminToken))
      // companyId in the body must be ignored for an admin
      .send({
        name: 'Emp Alpha',
        email: 'emp@alpha.test',
        phone: '1',
        password: 'Emp12345',
        passwordConfirmation: 'Emp12345',
        companyId: beta.companyId,
      })
      .expect(201);
    alphaEmployee = res.body.data.id;
  });
  afterAll(() => t.close());

  it("an admin's new user lands in the admin's company, whatever the body says", async () => {
    const user = await t.connection
      .collection('users')
      .findOne({ email: 'emp@alpha.test' });
    expect(String(user?.companyId)).toBe(alpha.companyId);
  });

  it("another company's admin cannot read, change, deactivate or activate the user", async () => {
    const as = bearer(beta.adminToken);
    await t
      .http()
      .get(`/api/v1/adminDashboard/${alphaEmployee}`)
      .set(as)
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/adminDashboard/${alphaEmployee}`)
      .set(as)
      .send({ role: 'admin' })
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/adminDashboard/deactivate/${alphaEmployee}`)
      .set(as)
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/adminDashboard/activate/${alphaEmployee}`)
      .set(as)
      .expect(404);
    const user = await t.connection
      .collection('users')
      .findOne({ email: 'emp@alpha.test' });
    expect(user).toMatchObject({ role: 'employee', active: true });
  });

  it('lists only the caller company, even with companyId or $-operators in the query', async () => {
    for (const query of [
      `companyId=${alpha.companyId}`,
      'companyId[$ne]=x',
      'role[$ne]=x',
      '',
    ]) {
      const res = await t
        .http()
        .get(`/api/v1/adminDashboard?${query}`)
        .set(bearer(beta.adminToken))
        .expect(200);
      const emails = (res.body.data as Array<{ email: string }>).map(
        (u) => u.email,
      );
      expect(emails).toEqual(['admin@beta.test']);
      expect(res.body.stats.total).toBe(1);
    }
  });

  it('a company admin cannot create a super-admin or reach /companies', async () => {
    await t
      .http()
      .post('/api/v1/adminDashboard')
      .set(bearer(alpha.adminToken))
      .send({
        name: 'Evil One',
        email: 'evil@alpha.test',
        phone: '1',
        password: 'Evil1234',
        passwordConfirmation: 'Evil1234',
        role: 'super-admin',
      })
      .expect(403);
    await t
      .http()
      .get(`/api/v1/companies/${beta.companyId}`)
      .set(bearer(alpha.adminToken))
      .expect(403);
  });

  it('a super-admin without a company gets 403 on company-scoped lists (fails closed)', () =>
    t.http().get('/api/v1/adminDashboard').set(bearer(superToken)).expect(403, {
      status: 'fail',
      message: '🛑 Company context is missing',
    }));

  it("deactivating a company locks out its users' existing tokens", async () => {
    await t
      .http()
      .patch(`/api/v1/companies/deactivate/${beta.companyId}`)
      .set(bearer(superToken))
      .expect(200);
    await t
      .http()
      .get('/api/v1/userDashboard/getMyData')
      .set(bearer(beta.adminToken))
      .expect(401);
    await t
      .http()
      .get('/api/v1/userDashboard/getMyData')
      .set(bearer(alpha.adminToken))
      .expect(200);
  });

  it('a token signed for one company is refused when the user belongs to another', async () => {
    const jwt = t.app.get((await import('@nestjs/jwt')).JwtService);
    const forged = await jwt.signAsync({
      userId: alpha.adminId,
      companyId: beta.companyId,
      role: 'admin',
    });
    await t
      .http()
      .get('/api/v1/userDashboard/getMyData')
      .set(bearer(forged))
      .expect(401);
  });
});
