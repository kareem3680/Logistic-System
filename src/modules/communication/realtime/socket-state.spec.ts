import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { double } from '../../../../test/support/unit.js';
import type { Env } from '../../../config/env.js';
import {
  PresenceTracker,
  SocketRateLimiter,
  TYPING_TIMEOUT_MS,
  TypingTracker,
} from './socket-state.js';

describe('PresenceTracker', () => {
  it('counts sockets per user', () => {
    const tracker = new PresenceTracker();
    expect(tracker.add('u1', 's1')).toBe(1);
    expect(tracker.add('u1', 's2')).toBe(2);
    expect(tracker.isOnline('u1')).toBe(true);
    expect(tracker.remove('u1', 's1')).toBe(1);
    expect(tracker.remove('u1', 's2')).toBe(0);
    expect(tracker.isOnline('u1')).toBe(false);
    expect(tracker.remove('u2', 's9')).toBe(0);
    tracker.add('u3', 's3');
    expect(tracker.users()).toEqual(['u3']);
  });
});

describe('SocketRateLimiter', () => {
  const config = double<ConfigService<Env, true>>({
    get: vi.fn((key: string) =>
      key === 'SOCKET_RATE_LIMIT_WINDOW_MS' ? 10_000 : 3,
    ) as never,
  });

  it('keeps a minimum gap and a maximum per window, per socket', () => {
    const limiter = new SocketRateLimiter(config);
    expect(limiter.allow('s1', 0)).toBe(true);
    expect(limiter.allow('s1', 100)).toBe(false);
    expect(limiter.allow('s2', 100)).toBe(true);
    expect(limiter.allow('s1', 500)).toBe(true);
    expect(limiter.allow('s1', 1000)).toBe(true);
    expect(limiter.allow('s1', 1500)).toBe(false);
    expect(limiter.allow('s1', 10_600)).toBe(true);
    limiter.clear('s1');
    expect(limiter.allow('s1', 10_700)).toBe(true);
  });
});

describe('TypingTracker', () => {
  afterEach(() => vi.useRealTimers());

  it('stops typing on its own, and not after a manual stop or a clear', () => {
    vi.useFakeTimers();
    const typing = new TypingTracker();
    const auto = vi.fn();
    const stopped = vi.fn();
    const cleared = vi.fn();
    typing.start('c1', 'u1', auto);
    typing.start('c2', 'u1', stopped);
    typing.start('c3', 'u2', cleared);
    typing.stop('c2', 'u1');
    typing.clearUser('u2');
    vi.advanceTimersByTime(TYPING_TIMEOUT_MS);
    expect(auto).toHaveBeenCalledOnce();
    expect(stopped).not.toHaveBeenCalled();
    expect(cleared).not.toHaveBeenCalled();

    const late = vi.fn();
    typing.start('c1', 'u1', late);
    typing.clearAll();
    vi.advanceTimersByTime(TYPING_TIMEOUT_MS);
    expect(late).not.toHaveBeenCalled();
  });
});
