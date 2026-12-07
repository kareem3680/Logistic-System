import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LogMailTransport,
  MailModule,
  SmtpTransport,
  type MailTransport,
} from '@nestjs/mail';
import { mailTransportOf, type Env } from '../../config/env.js';
import { BrevoMailTransport } from './brevo.transport.js';
import { EmailService } from './email.service.js';

function transportFor(config: ConfigService<Env, true>): MailTransport {
  const name = mailTransportOf({
    NODE_ENV: config.get('NODE_ENV', { infer: true }),
    MAIL_TRANSPORT: config.get('MAIL_TRANSPORT', { infer: true }),
    BREVO_API_KEY: config.get('BREVO_API_KEY', { infer: true }),
  });
  switch (name) {
    case 'brevo':
      return new BrevoMailTransport(
        config.get('BREVO_API_KEY', { infer: true }) ?? '',
      );
    case 'smtp':
      return new SmtpTransport({
        url: config.get('SMTP_URL', { infer: true }),
      });
    case 'log':
      // body: false so reset codes never reach the logs
      return new LogMailTransport({ body: false });
  }
}

@Global()
@Module({
  imports: [
    MailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        transport: transportFor(config),
        from: {
          name: config.get('MAIL_BRAND_NAME', { infer: true }),
          address: config.get('MAIL_FROM', { infer: true }),
        },
        retry: 2,
      }),
    }),
  ],
  providers: [EmailService],
  exports: [EmailService],
})
export class EmailModule {}
