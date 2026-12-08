import { randomUUID } from 'node:crypto';
import { REQUEST_ID_PATTERN, type TracerService } from '@nestjs/observe';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/**
 * Every response carries `X-Request-Id`, the id NestJS Observe stamps on the request's log lines and trace: a client
 * or a support ticket can quote it to find them. A well-formed incoming id (a gateway's, or the caller's) is kept.
 * Runs before guards, so refused requests (401, 403, 429) carry it too.
 */
export function requestIdMiddleware(tracer: TracerService) {
  return (req: Request, res: Response, next: NextFunction) => {
    let id = tracer.currentTraceId();
    if (!id) {
      const incoming = req.headers['x-request-id'];
      id =
        typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming)
          ? incoming
          : randomUUID();
      // Observe names the request after this header when its trace has not started yet.
      req.headers['x-request-id'] = id;
    }
    res.setHeader(REQUEST_ID_HEADER, id);
    next();
  };
}
