import { RequestMethod } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TracerService } from '@nestjs/observe';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import helmet from 'helmet';
import { requestIdMiddleware } from './common/middleware/request-id.middleware.js';
import { allowedOrigins, type Env } from './config/env.js';
import { SocketIoAdapter } from './modules/communication/realtime/socket-io.adapter.js';

/** HTTP setup shared by `main.ts` and the e2e tests, so both serve the same routes the same way. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService<Env, true>);

  app.set('trust proxy', config.get('TRUST_PROXY', { infer: true }));
  app.use(requestIdMiddleware(app.get(TracerService)));
  app.useBodyParser('json', { limit: '350kb' });
  app.useBodyParser('urlencoded', { limit: '350kb', extended: false });
  app.use(helmet());
  app.use(compression());
  const origins = allowedOrigins(
    config.get('ALLOWED_ORIGINS', { infer: true }),
  );
  app.enableCors({
    origin: origins,
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
  });
  app.useWebSocketAdapter(new SocketIoAdapter(app, origins));
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: '/', method: RequestMethod.GET },
      { path: 'health', method: RequestMethod.GET },
      { path: 'ready', method: RequestMethod.GET },
    ],
  });
}
