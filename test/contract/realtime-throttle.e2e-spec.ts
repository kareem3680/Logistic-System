import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMember } from '../support/fixtures.js';
import { connect, listen } from '../support/sockets.js';
import {
  createTenant,
  createTestApp,
  logIn,
  seedSuperAdmin,
  SUPER_ADMIN,
  type TestApp,
} from '../support/test-app.js';

/** The global throttler guard runs on socket messages too; it must count them per user without failing them. */
describe('Socket messages under the throttler (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ throttle: true });
  });
  afterAll(() => t.close());

  it('answers a socket message with the throttler on', async () => {
    await seedSuperAdmin(t);
    const superToken = await logIn(t, SUPER_ADMIN.email, SUPER_ADMIN.password);
    const tenant = await createTenant(t, superToken, 'Gamma');
    const driver = await createMember(t, tenant, 'driver', 'd1@gamma.test');
    const socket = await connect(await listen(t), driver.token);
    try {
      const pong = (await socket.timeout(2000).emitWithAck('ping')) as {
        message: string;
        user: string;
      };
      expect(pong).toMatchObject({ message: 'pong', user: driver.id });
    } finally {
      socket.close();
    }
  });
});
