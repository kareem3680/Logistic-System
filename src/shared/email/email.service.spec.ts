import { ConfigService } from '@nestjs/config';
import { InMemoryMailTransport, Mailer, MailModule } from '@nestjs/mail';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.js';
import { EmailService } from './email.service.js';

describe('EmailService', () => {
  let transport: InMemoryMailTransport;
  let email: EmailService;

  beforeEach(async () => {
    transport = new InMemoryMailTransport();
    const moduleRef = await Test.createTestingModule({
      imports: [
        MailModule.forRoot({
          transport,
          from: { name: 'Logistics System', address: 'noreply@mail.test' },
          retry: false,
        }),
      ],
    }).compile();
    email = new EmailService(
      moduleRef.get(Mailer),
      new ConfigService<Env, true>({ MAIL_BRAND_NAME: 'Logistics System' }),
    );
  });

  it('sends the message as text and as escaped HTML in the brand layout', async () => {
    await email.send('a@mail.test', 'Hello', 'Line one\n<script>x</script>');
    const sent = transport.assertSent({ to: 'a@mail.test', subject: 'Hello' });
    expect(sent.text).toBe('Line one\n<script>x</script>');
    expect(sent.html).toContain('Logistics System');
    expect(sent.html).toContain('&lt;script&gt;');
    expect(sent.html).not.toContain('<script>');
  });

  it('send fails when the transport fails', async () => {
    transport.failNext(new Error('smtp down'));
    await expect(email.send('a@mail.test', 'S', 'M')).rejects.toThrow();
  });

  it('sendInBackground never throws, even when the transport fails', async () => {
    transport.failNext(new Error('smtp down'));
    expect(() => email.sendInBackground('a@mail.test', 'S', 'M')).not.toThrow();
    await vi.waitFor(() => transport.assertNotSent());
  });
});
