import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LogMailTransport, MailModule, SmtpTransport } from '@nestjs/mail';
import { mailTransportOf, type Env } from '../../config/env.js';
import { EmailService } from './email.service.js';

@Global()
@Module({
  imports: [
    MailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const env = {
          NODE_ENV: config.get('NODE_ENV', { infer: true }),
          MAIL_TRANSPORT: config.get('MAIL_TRANSPORT', { infer: true }),
        } as Env;
        const transport =
          mailTransportOf(env) === 'smtp'
            ? new SmtpTransport({
                url: config.get('SMTP_URL', { infer: true }),
              })
            : // body: false so reset codes never reach the logs
              new LogMailTransport({ body: false });
        return {
          transport,
          from: {
            name: config.get('MAIL_BRAND_NAME', { infer: true }),
            address: config.get('MAIL_FROM', { infer: true }),
          },
          retry: 2,
        };
      },
    }),
  ],
  providers: [EmailService],
  exports: [EmailService],
})
export class EmailModule {}
