import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { cert, deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getMessaging, type Message } from 'firebase-admin/messaging';
import type { Env } from '../../config/env.js';

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushResult {
  sent: number;
  failed: number;
  /** Tokens FCM reports as unknown or malformed: the caller should forget them. */
  staleTokens: string[];
}

/** FCM's answer for a token that will never work again (as opposed to a transient failure). */
const STALE_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);
/** FCM's limit for one `sendEach` call. */
const BATCH = 500;

/** Push notifications through Firebase Cloud Messaging, with the payload the legacy app sent. */
@Injectable()
export class PushService implements OnApplicationShutdown {
  private readonly logger = new Logger(PushService.name);
  private readonly app?: App;

  constructor(config: ConfigService<Env, true>) {
    const projectId = config.get('FIREBASE_PROJECT_ID', { infer: true });
    const clientEmail = config.get('FIREBASE_CLIENT_EMAIL', { infer: true });
    const privateKey = config.get('FIREBASE_PRIVATE_KEY', { infer: true });
    if (projectId && clientEmail && privateKey) {
      this.app = initializeApp(
        {
          credential: cert({
            projectId,
            clientEmail,
            privateKey: privateKey.replace(/\\n/g, '\n'),
          }),
        },
        'push',
      );
    } else {
      this.logger.warn(
        'Firebase is not configured: push notifications are disabled',
      );
    }
  }

  get enabled(): boolean {
    return !!this.app;
  }

  async send(
    tokens: readonly string[],
    message: PushMessage,
  ): Promise<PushResult> {
    const result: PushResult = { sent: 0, failed: 0, staleTokens: [] };
    if (!this.app || !tokens.length) return result;
    const messaging = getMessaging(this.app);

    for (let start = 0; start < tokens.length; start += BATCH) {
      const batch = tokens.slice(start, start + BATCH);
      const response = await messaging.sendEach(
        batch.map((token) => this.toMessage(token, message)),
      );
      response.responses.forEach((answer, index) => {
        if (answer.success) {
          result.sent++;
          return;
        }
        result.failed++;
        const token = batch[index];
        if (token && answer.error && STALE_TOKEN_CODES.has(answer.error.code))
          result.staleTokens.push(token);
      });
    }
    return result;
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.app) await deleteApp(this.app);
  }

  private toMessage(
    token: string,
    { title, body, data }: PushMessage,
  ): Message {
    return {
      token,
      notification: { title, body },
      android: { notification: { sound: 'default' } },
      apns: { payload: { aps: { sound: 'default' } } },
      data: data ?? {},
    };
  }
}
