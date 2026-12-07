import { afterAll, beforeAll, describe, it } from 'vitest';
import { createTestApp, type TestApp } from './support/test-app.js';

describe('App (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('GET / answers the welcome message, outside /api/v1', () =>
    t.http().get('/').expect(200, {
      message: 'Welcome to Styles Dispatch Management Back-End API 🚀',
    }));

  it('GET /health and /ready report the service and MongoDB up', async () => {
    await t.http().get('/health').expect(200, { status: 'ok' });
    await t.http().get('/ready').expect(200);
  });

  it('an unknown route answers the legacy 404 body', () =>
    t.http().get('/api/v1/nope').expect(404, {
      status: 'fail',
      message: '🛑 Can not find this route: /api/v1/nope',
    }));
});
