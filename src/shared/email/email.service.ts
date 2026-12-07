import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { html, Mailer, unsafeHtml } from '@nestjs/mail';
import type { Env } from '../../config/env.js';

const STYLE = `body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial;margin:0;padding:0;background:#f4f6f8}
.wrapper{width:100%;padding:24px 0}.card{max-width:700px;margin:0 auto;background:#fff;border-radius:8px;box-shadow:0 2px 6px rgba(0,0,0,.06);overflow:hidden}
.header{background:linear-gradient(90deg,#0ea5a4,#06b6d4);color:#fff;padding:18px 24px;font-size:20px}
.body{padding:24px;color:#111827;line-height:1.6;font-size:15px}.footer{padding:16px 24px;font-size:13px;color:#6b7280;background:#fbfdff;text-align:center}`;

/** Transactional emails, with the Express app's layout. Every interpolated value is HTML-escaped by `html`. */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly brand: string;

  constructor(
    private readonly mailer: Mailer,
    config: ConfigService<Env, true>,
  ) {
    this.brand = config.get('MAIL_BRAND_NAME', { infer: true });
  }

  /** Sends and resolves when the transport accepted the message; throws on failure. */
  async send(to: string, subject: string, message: string): Promise<void> {
    const lines = message
      .split('\n')
      .map((line, index) =>
        index === 0 ? html`${line}` : html`<br />${line}`,
      );
    const body = html`<!doctype html>
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <title>${this.brand}</title>
          <style>
            ${unsafeHtml(STYLE)}
          </style>
        </head>
        <body>
          <div class="wrapper">
            <div class="card">
              <div class="header">${this.brand}</div>
              <div class="body">${lines}</div>
              <div class="footer">
                This email was sent by ${this.brand}. If you didn’t expect this
                message, please ignore it.
              </div>
            </div>
          </div>
        </body>
      </html>`;
    await this.mailer.send({ to, subject, html: body, text: message });
  }

  /** Fire-and-forget for emails whose failure must not fail the request (welcome, confirmations). */
  sendInBackground(to: string, subject: string, message: string): void {
    this.send(to, subject, message).catch((error: Error) =>
      this.logger.error(`Email "${subject}" failed: ${error.message}`),
    );
  }
}
