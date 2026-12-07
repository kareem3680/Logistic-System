import { bearer, logIn, type Tenant, type TestApp } from './test-app.js';

/** A user of the tenant's company, created by its admin, and signed in. */
export async function createMember(
  t: TestApp,
  tenant: Tenant,
  role: 'employee' | 'driver',
  email: string,
): Promise<{ id: string; token: string }> {
  const res = await t
    .http()
    .post('/api/v1/adminDashboard')
    .set(bearer(tenant.adminToken))
    .send({
      name: `User ${role}`,
      email,
      phone: '2000',
      password: 'Member123',
      passwordConfirmation: 'Member123',
      role,
    })
    .expect(201);
  return {
    id: (res.body as { data: { id: string } }).data.id,
    token: await logIn(t, email, 'Member123'),
  };
}

export const truckBody = (plateNumber: string) => ({
  plateNumber,
  model: 'Volvo VNL',
  type: 'van',
  source: 'company',
  year: 2022,
  totalMileage: 1000,
  capacity: 20,
  fuelPerMile: 0.5,
});

export const driverBody = (
  user: string,
  licenseNumber: string,
  email?: string,
) => ({
  ...(email ? { email } : {}),
  name: 'John Driver',
  phone: '5550001',
  licenseNumber,
  pricePerMile: 1.5,
  user,
});

export const customerBody = (name: string, email: string) => ({
  name,
  email,
  phone: '5551234',
  address: '1 Main St',
  type: 'shipper',
});

export const loadBody = (
  loadId: string,
  driverId: string,
  truckId: string,
) => ({
  origin: { address: '1 Origin Rd' },
  DHO: { address: '2 DHO St' },
  destination: [{ address: '3 Dest Ave' }],
  pickupAt: '2026-12-01T08:00:00.000Z',
  completedAt: '2026-12-02T08:00:00.000Z',
  loadId,
  driverId,
  truckId,
  truckType: 'van',
  distanceMiles: 100,
  pricePerMile: 2,
  totalPrice: 200,
});
