import {
  MailConnectionError,
  MailProviderError,
  MailTransport,
  type MailMessage,
  type MailTransportResult,
  type MailTransportSendOptions,
} from '@nestjs/mail';

const ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const TIMEOUT_MS = 30_000;

/**
 * Brevo's transactional API (`POST /v3/smtp/email`), which the Express app used to send mail: it works on hosts
 * that block outbound SMTP. Built on `@nestjs/mail`'s `MailTransport`, so retries and the `Mailer` API are the
 * package's own.
 */
export class BrevoMailTransport extends MailTransport {
  constructor(private readonly apiKey: string) {
    super();
    if (!apiKey) throw new TypeError('BrevoMailTransport needs an API key');
  }

  async send(
    message: MailMessage,
    { signal }: MailTransportSendOptions,
  ): Promise<MailTransportResult> {
    const body = {
      sender: {
        email: message.from.address,
        ...(message.from.name ? { name: message.from.name } : {}),
      },
      to: message.to.map(({ address, name }) => ({
        email: address,
        ...(name ? { name } : {}),
      })),
      ...(message.cc.length
        ? { cc: message.cc.map(({ address }) => ({ email: address })) }
        : {}),
      ...(message.bcc.length
        ? { bcc: message.bcc.map(({ address }) => ({ email: address })) }
        : {}),
      subject: message.subject,
      ...(message.html !== undefined ? { htmlContent: message.html } : {}),
      ...(message.text !== undefined ? { textContent: message.text } : {}),
    };

    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'api-key': this.apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw new MailConnectionError(
        `Brevo request failed: ${(error as Error).message}`,
        {
          permanent: false,
          cause: error,
        },
      );
    }

    const payload: unknown = await response.json().catch(() => undefined);
    const field = (name: string): string | undefined => {
      if (!payload || typeof payload !== 'object') return undefined;
      const value: unknown = Reflect.get(payload, name);
      return typeof value === 'string' ? value : undefined;
    };
    if (!response.ok) {
      const retryAfter = Number(response.headers.get('retry-after'));
      throw new MailProviderError({
        provider: 'brevo',
        status: response.status,
        providerCode: field('code'),
        detail: field('message'),
        ...(Number.isFinite(retryAfter) && retryAfter > 0
          ? { retryAfterMs: retryAfter * 1000 }
          : {}),
      });
    }
    return {
      accepted: message.to.map(({ address }) => address),
      providerMessageId: field('messageId'),
    };
  }
}
