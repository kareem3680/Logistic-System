import type { TracerService } from '@nestjs/observe';
import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { double } from '../../../test/support/unit.js';
import { requestIdMiddleware } from './request-id.middleware.js';

const run = (traceId: string | null, incoming?: string) => {
  const tracer = double<TracerService>({
    currentTraceId: vi.fn(() => traceId),
  });
  const req = {
    headers: incoming === undefined ? {} : { 'x-request-id': incoming },
  } as Request;
  const setHeader = vi.fn();
  const next = vi.fn();
  requestIdMiddleware(tracer)(req, { setHeader } as unknown as Response, next);
  expect(next).toHaveBeenCalledOnce();
  return { req, header: setHeader.mock.calls[0] as [string, string] };
};

describe('requestIdMiddleware', () => {
  it("answers with the trace id Observe already opened, leaving the request's headers alone", () => {
    const { req, header } = run('trace-1', 'other');
    expect(header).toEqual(['X-Request-Id', 'trace-1']);
    expect(req.headers['x-request-id']).toBe('other');
  });

  it('otherwise keeps a well-formed incoming id and hands it to Observe', () => {
    const { req, header } = run(null, 'abc-123');
    expect(header).toEqual(['X-Request-Id', 'abc-123']);
    expect(req.headers['x-request-id']).toBe('abc-123');
  });

  it('replaces a missing or malformed id with a new UUID', () => {
    for (const incoming of [undefined, 'has spaces', 'x'.repeat(129)]) {
      const { req, header } = run(null, incoming);
      expect(header[1]).toMatch(/^[0-9a-f-]{36}$/);
      expect(req.headers['x-request-id']).toBe(header[1]);
    }
  });
});
