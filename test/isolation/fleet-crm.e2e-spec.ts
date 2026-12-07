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

type Created = { body: { data: { id?: string; _id?: string } } };
const idOf = (res: Created) => String(res.body.data.id ?? res.body.data._id);

/** Trucks, drivers, customers and palettes of one company are invisible to every other company. */
describe('Fleet, CRM and workspace tenant isolation (e2e)', () => {
  let t: TestApp;
  let alpha: Tenant;
  let beta: Tenant;
  const ids: Record<
    'trucks' | 'drivers' | 'customers' | 'ui-settings/palette',
    string
  > = {
    trucks: '',
    drivers: '',
    customers: '',
    'ui-settings/palette': '',
  };
  let alphaDriverUser: string;

  beforeAll(async () => {
    t = await createTestApp();
    await seedSuperAdmin(t);
    const superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    [alpha, beta] = await Promise.all([
      createTenant(t, superToken, 'Alpha'),
      createTenant(t, superToken, 'Beta'),
    ]);
    const as = bearer(alpha.adminToken);
    alphaDriverUser = (await createMember(t, alpha, 'driver', 'drv@alpha.test'))
      .id;
    ids.trucks = idOf(
      await t
        .http()
        .post('/api/v1/trucks')
        .set(as)
        .send(truckBody('ALPHA1'))
        .expect(201),
    );
    ids.drivers = idOf(
      await t
        .http()
        .post('/api/v1/drivers')
        .set(as)
        .send(driverBody(alphaDriverUser, 'LIC-A'))
        .expect(201),
    );
    ids.customers = idOf(
      await t
        .http()
        .post('/api/v1/customers')
        .set(as)
        .send(customerBody('Alpha Shipper', 'ship@alpha.test'))
        .expect(201),
    );
    ids['ui-settings/palette'] = idOf(
      await t
        .http()
        .post('/api/v1/ui-settings/palette')
        .set(as)
        .send({ mode: 'dark', active: true })
        .expect(201),
    );
  });
  afterAll(() => t.close());

  for (const resource of [
    'trucks',
    'drivers',
    'customers',
    'ui-settings/palette',
  ] as const) {
    it(`another company cannot read, change or delete ${resource}, nor see them listed`, async () => {
      const as = bearer(beta.adminToken);
      const url = `/api/v1/${resource}/${ids[resource]}`;
      await t.http().get(url).set(as).expect(404);
      await t
        .http()
        .patch(url)
        .set(as)
        .send({ title: 'x', phone: '1', model: 'Hijack' })
        .expect(404);
      await t.http().delete(url).set(as).expect(404);
      const list = await t
        .http()
        .get(`/api/v1/${resource}`)
        .set(as)
        .expect(200);
      expect(list.body).toMatchObject({ results: 0, data: [] });
      await t.http().get(url).set(bearer(alpha.adminToken)).expect(200);
    });
  }

  it("a driver profile cannot be attached to another company's user", () =>
    t
      .http()
      .post('/api/v1/drivers')
      .set(bearer(beta.adminToken))
      .send(driverBody(alphaDriverUser, 'LIC-B'))
      .expect(404));

  it("a truck cannot be assigned another company's driver", () =>
    t
      .http()
      .post('/api/v1/trucks')
      .set(bearer(beta.adminToken))
      .send({ ...truckBody('BETA1'), assignedDriver: ids.drivers })
      .expect(404));

  it("activating a palette in one company leaves the other company's active palette alone", async () => {
    await t
      .http()
      .post('/api/v1/ui-settings/palette')
      .set(bearer(beta.adminToken))
      .send({ mode: 'light', active: true })
      .expect(201);
    const res = await t
      .http()
      .get(`/api/v1/ui-settings/palette/${ids['ui-settings/palette']}`)
      .set(bearer(alpha.adminToken))
      .expect(200);
    expect((res.body as { data: { active: boolean } }).data.active).toBe(true);
  });

  it('plates and customer emails are unique across companies (legacy indexes); the conflict reveals no record', async () => {
    await Promise.all(
      Object.values(t.connection.models).map((model) => model.init()),
    );
    const as = bearer(beta.adminToken);
    const truck = await t
      .http()
      .post('/api/v1/trucks')
      .set(as)
      .send(truckBody('ALPHA1'))
      .expect(409);
    const customer = await t
      .http()
      .post('/api/v1/customers')
      .set(as)
      .send(customerBody('Beta Shipper', 'ship@alpha.test'))
      .expect(409);
    for (const res of [truck, customer]) {
      expect(JSON.stringify(res.body)).not.toContain(alpha.companyId);
      expect(res.body).toEqual({ status: 'fail', message: expect.any(String) });
    }
  });
});
