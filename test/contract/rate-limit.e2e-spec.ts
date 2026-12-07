import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../support/test-app.js';

describe('Rate limiting (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ throttle: true });
  });
  afterAll(() => t.close());

  it('sign-in answers 429 with the legacy message after 10 attempts a minute', async () => {
    for (let i = 0; i < 10; i++) {
      await t
        .http()
        .post('/api/v1/auth/logIn')
        .send({ email: 'x@y.test', password: 'nope1' })
        .expect(401);
    }
    const res = await t
      .http()
      .post('/api/v1/auth/logIn')
      .send({ email: 'x@y.test', password: 'nope1' })
      .expect(429);
    expect(res.body.status).toBe('fail');
  });
});
