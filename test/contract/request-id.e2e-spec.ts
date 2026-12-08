import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { TracerService } from '@nestjs/observe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createTestApp, type TestApp } from '../support/test-app.js';

// Read when AppModule is imported, so it is set before the imports run.
const ORIGIN = vi.hoisted(() => {
  const origin = 'https://dashboard.example';
  process.env.ALLOWED_ORIGINS = origin;
  return origin;
});

/** Test-only route: the trace id NestJS Observe holds while the request runs. */
@Controller('request-id-probe')
class RequestIdProbeController {
  constructor(private readonly tracer: TracerService) {}

  @Get()
  @Public()
  probe() {
    return { traceId: this.tracer.currentTraceId() };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Correlation ids: the response header is the id on the request's logs and trace. */
describe('Request ids (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ controllers: [RequestIdProbeController] });
  });
  afterAll(async () => {
    await t.close();
    delete process.env.ALLOWED_ORIGINS;
  });

  const probe = (id?: string) => {
    const req = t.http().get('/api/v1/request-id-probe');
    return id === undefined ? req : req.set('x-request-id', id);
  };

  it('gives a request without an id the trace id Observe uses for it', async () => {
    const res = await probe().expect(200);
    const id = res.headers['x-request-id'] as string;
    expect(id).toMatch(/^[\w.:-]{1,128}$/);
    expect(res.body).toEqual({ traceId: id });
  });

  it('keeps a well-formed incoming id, and replaces a malformed one', async () => {
    const kept = await probe('support-123.abc').expect(200);
    expect(kept.headers['x-request-id']).toBe('support-123.abc');
    expect(kept.body).toEqual({ traceId: 'support-123.abc' });

    const replaced = await probe('bad id <script>').expect(200);
    const id = replaced.headers['x-request-id'] as string;
    expect(id).not.toContain('<');
    expect(id).toMatch(UUID);
    expect(replaced.body).toEqual({ traceId: id });
  });

  it('keeps concurrent requests apart', async () => {
    const ids = Array.from({ length: 25 }, (_, i) => `concurrent-${i}`);
    const responses = await Promise.all(ids.map((id) => probe(id)));
    expect(
      responses.map((res) => (res.body as { traceId: string }).traceId),
    ).toEqual(ids);
    expect(responses.map((res) => res.headers['x-request-id'])).toEqual(ids);
  });

  it('is set on refused and unknown requests too', async () => {
    const refused = await t.http().get('/api/v1/notifications').expect(401);
    expect(refused.headers['x-request-id']).toBeTruthy();
    const missing = await t.http().get('/api/v1/no-such-route').expect(404);
    expect(missing.headers['x-request-id']).toBeTruthy();
  });

  it('is readable by browsers on an allowed origin', async () => {
    const res = await probe().set('Origin', ORIGIN).expect(200);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['access-control-expose-headers']).toBe('X-Request-Id');
  });
});
