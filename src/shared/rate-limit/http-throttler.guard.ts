import { Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * The global throttler, for HTTP requests only. Global guards also run on Socket.IO messages, where this guard reads
 * the message payload as the response and fails (the throttler README: its WebSocket use is a guard of its own, not
 * `APP_GUARD`). Socket messages have the gateway's own rate limiter.
 */
@Injectable()
export class HttpThrottlerGuard extends ThrottlerGuard {
  protected override shouldSkip(context: ExecutionContext): Promise<boolean> {
    return Promise.resolve(context.getType() !== 'http');
  }
}
