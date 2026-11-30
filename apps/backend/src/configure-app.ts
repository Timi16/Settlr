import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import helmet from 'helmet';
import { ENV, type Env } from './config/env.js';
import { AUTH, type Auth } from './modules/auth/auth.js';

/** Shared by the real server and the tests. Create the app with `bodyParser: false`. */
export function configureApp(app: NestExpressApplication): void {
  app.set('trust proxy', app.get<Env>(ENV).TRUST_PROXY_HOPS);
  app.use(helmet());
  // Better Auth reads the raw body, so its routes come before the body parser.
  app.getHttpAdapter().getInstance().all('/api/auth/{*any}', toNodeHandler(app.get<Auth>(AUTH)));
  app.useBodyParser('json', { limit: '32kb' });
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
}
