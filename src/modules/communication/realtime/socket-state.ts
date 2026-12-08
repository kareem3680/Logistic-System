import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.js';

/** The sockets of each user on this instance. */
@Injectable()
export class PresenceTracker {
  private readonly sockets = new Map<string, Set<string>>();

  /** Returns how many sockets the user has now. */
  add(userId: string, socketId: string): number {
    const set = this.sockets.get(userId) ?? new Set<string>();
    set.add(socketId);
    this.sockets.set(userId, set);
    return set.size;
  }

  /** Returns how many sockets the user still has. */
  remove(userId: string, socketId: string): number {
    const set = this.sockets.get(userId);
    if (!set) return 0;
    set.delete(socketId);
    if (!set.size) this.sockets.delete(userId);
    return set.size;
  }

  isOnline(userId: string): boolean {
    return this.sockets.has(userId);
  }

  users(): string[] {
    return [...this.sockets.keys()];
  }
}

const MIN_GAP_MS = 400;

/** Message rate per socket: a minimum gap between messages and a sliding window, as the legacy limiter had. */
@Injectable()
export class SocketRateLimiter {
  private readonly windowMs: number;
  private readonly maxCount: number;
  private readonly sent = new Map<string, number[]>();

  constructor(config: ConfigService<Env, true>) {
    this.windowMs = config.get('SOCKET_RATE_LIMIT_WINDOW_MS', { infer: true });
    this.maxCount = config.get('SOCKET_RATE_LIMIT_MAX_COUNT', { infer: true });
  }

  allow(socketId: string, now = Date.now()): boolean {
    const recent = (this.sent.get(socketId) ?? []).filter(
      (time) => now - time < this.windowMs,
    );
    const last = recent.at(-1);
    if (
      (last !== undefined && now - last < MIN_GAP_MS) ||
      recent.length >= this.maxCount
    ) {
      this.sent.set(socketId, recent);
      return false;
    }
    recent.push(now);
    this.sent.set(socketId, recent);
    return true;
  }

  clear(socketId: string): void {
    this.sent.delete(socketId);
  }
}

export const TYPING_TIMEOUT_MS = 5000;

/** Typing indicators that stop on their own after five seconds. */
@Injectable()
export class TypingTracker {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  start(conversationId: string, userId: string, onTimeout: () => void): void {
    const key = `${conversationId}:${userId}`;
    this.clearKey(key);
    const timer = setTimeout(() => {
      this.timers.delete(key);
      onTimeout();
    }, TYPING_TIMEOUT_MS);
    timer.unref();
    this.timers.set(key, timer);
  }

  stop(conversationId: string, userId: string): void {
    this.clearKey(`${conversationId}:${userId}`);
  }

  clearUser(userId: string): void {
    for (const key of this.timers.keys())
      if (key.endsWith(`:${userId}`)) this.clearKey(key);
  }

  clearAll(): void {
    for (const key of this.timers.keys()) this.clearKey(key);
  }

  private clearKey(key: string): void {
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
  }
}
