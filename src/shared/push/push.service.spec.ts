import { ConfigService } from '@nestjs/config';
import type { BatchResponse, Message } from 'firebase-admin/messaging';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.js';

const firebase = vi.hoisted(() => ({
  cert: vi.fn((key: unknown) => ({ key })),
  initializeApp: vi.fn(() => ({ name: 'push' })),
  deleteApp: vi.fn(async () => undefined),
  sendEach: vi.fn<(messages: Message[]) => Promise<BatchResponse>>(),
}));
vi.mock('firebase-admin/app', () => ({
  cert: firebase.cert,
  initializeApp: firebase.initializeApp,
  deleteApp: firebase.deleteApp,
}));
vi.mock('firebase-admin/messaging', () => ({
  getMessaging: () => ({ sendEach: firebase.sendEach }),
}));

const { PushService } = await import('./push.service.js');

const configured = {
  FIREBASE_PROJECT_ID: 'project',
  FIREBASE_CLIENT_EMAIL: 'push@project.test',
  FIREBASE_PRIVATE_KEY:
    '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
};
const config = (values: Partial<Record<keyof Env, string>>) =>
  new ConfigService<Env, true>(values);

/** FCM's answer for each message: true, or the error code. */
const answers = (results: readonly (true | string)[]): BatchResponse => ({
  successCount: results.filter((r) => r === true).length,
  failureCount: results.filter((r) => r !== true).length,
  responses: results.map((r) =>
    r === true
      ? { success: true, messageId: 'm' }
      : {
          success: false,
          error: { code: r, message: r } as NonNullable<
            BatchResponse['responses'][number]['error']
          >,
        },
  ),
});

describe('PushService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is disabled without credentials and sends nothing', async () => {
    const push = new PushService(config({}));
    expect(push.enabled).toBe(false);
    await expect(push.send(['t'], { title: 'T', body: 'B' })).resolves.toEqual({
      sent: 0,
      failed: 0,
      staleTokens: [],
    });
    expect(firebase.initializeApp).not.toHaveBeenCalled();
  });

  it('turns the escaped newlines of the env private key into real ones', () => {
    new PushService(config(configured));
    expect(firebase.cert).toHaveBeenCalledWith({
      projectId: 'project',
      clientEmail: 'push@project.test',
      privateKey:
        '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
    });
  });

  it('sends the legacy payload and reports only unregistered or invalid tokens as stale', async () => {
    firebase.sendEach.mockResolvedValueOnce(
      answers([
        true,
        'messaging/registration-token-not-registered',
        'messaging/internal-error',
        'messaging/invalid-registration-token',
      ]),
    );
    const push = new PushService(config(configured));
    const result = await push.send(['ok', 'gone', 'flaky', 'bad'], {
      title: 'T',
      body: 'B',
      data: { notificationId: 'n1' },
    });
    expect(result).toEqual({
      sent: 1,
      failed: 3,
      staleTokens: ['gone', 'bad'],
    });
    expect(firebase.sendEach.mock.calls[0]?.[0][0]).toEqual({
      token: 'ok',
      notification: { title: 'T', body: 'B' },
      android: { notification: { sound: 'default' } },
      apns: { payload: { aps: { sound: 'default' } } },
      data: { notificationId: 'n1' },
    });
  });

  it('sends in batches of 500', async () => {
    firebase.sendEach.mockImplementation(async (messages) =>
      answers(messages.map(() => true)),
    );
    const tokens = Array.from({ length: 1001 }, (_, i) => `t${i}`);
    const result = await new PushService(config(configured)).send(tokens, {
      title: 'T',
      body: 'B',
    });
    expect(firebase.sendEach.mock.calls.map((c) => c[0].length)).toEqual([
      500, 500, 1,
    ]);
    expect(result.sent).toBe(1001);
  });

  it('closes the Firebase app on shutdown', async () => {
    const push = new PushService(config(configured));
    await push.onApplicationShutdown();
    expect(firebase.deleteApp).toHaveBeenCalled();
  });
});
