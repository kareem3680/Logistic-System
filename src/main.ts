import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { allowedOrigins, type Env } from './config/env.js';
import { ObserveInstrument } from './observe.js';

const LEVELS: LogLevel[] = [
  'fatal',
  'error',
  'warn',
  'log',
  'debug',
  'verbose',
];

function logLevels(level: string | undefined): LogLevel[] {
  const wanted = level === 'info' || !level ? 'log' : (level as LogLevel);
  const index = LEVELS.indexOf(wanted);
  return LEVELS.slice(0, index === -1 ? 4 : index + 1);
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    bodyParser: false,
    logger: new ConsoleLogger({
      json: process.env.NODE_ENV === 'production',
      logLevels: logLevels(process.env.LOG_LEVEL),
      redact: [
        'password',
        'newPassword',
        'currentPassword',
        'resetCode',
        'authorization',
        'token',
        'fcmToken',
      ],
    }),
  });
  const config = app.get(ConfigService<Env, true>);

  app.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));
  app.useBodyParser('json', { limit: '350kb' });
  app.useBodyParser('urlencoded', { limit: '350kb', extended: false });
  app.use(helmet());
  app.use(compression());
  app.enableCors({
    origin: allowedOrigins(config.get('ALLOWED_ORIGINS', { infer: true })),
    credentials: true,
  });
  app.enableShutdownHooks();

  const server = app.getHttpServer();
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  await app.listen(config.get('PORT', { infer: true }), '0.0.0.0');
}
await bootstrap();
