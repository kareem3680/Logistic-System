import { Test } from '@nestjs/testing';
import { Mailer, MailModule, MailProviderError } from '@nestjs/mail';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrevoMailTransport } from './brevo.transport.js';

async function mailer(): Promise<Mailer> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      MailModule.forRoot({
        transport: new BrevoMailTransport('key-123'),
        from: { name: 'Logistics System', address: 'noreply@styles.test' },
        retry: false,
      }),
    ],
  }).compile();
  return moduleRef.get(Mailer);
}

const welcome = {
  to: 'driver@styles.test',
  subject: 'Welcome',
  html: '<p>Hi</p>',
  text: 'Hi',
};

describe('BrevoMailTransport', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the message to the Brevo API with the key in the api-key header', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({ messageId: '<id@brevo>' }, { status: 201 }),
      );
    vi.stubGlobal('fetch', fetch);

    await (await mailer()).send(welcome);

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers).toMatchObject({ 'api-key': 'key-123' });
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { email: 'noreply@styles.test', name: 'Logistics System' },
      to: [{ email: 'driver@styles.test' }],
      subject: 'Welcome',
      htmlContent: '<p>Hi</p>',
      textContent: 'Hi',
    });
  });

  it('turns a refusal into a MailProviderError, permanent for a 400 and transient for a 503', async () => {
    const mail = await mailer();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { code: 'invalid_parameter', message: 'bad' },
            { status: 400 },
          ),
        ),
    );
    const refused = await mail.send(welcome).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(MailProviderError);
    expect(refused).toMatchObject({ permanent: true, code: 400 });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('', { status: 503 })),
    );
    await expect(mail.send(welcome)).rejects.toMatchObject({
      permanent: false,
    });
  });
});
