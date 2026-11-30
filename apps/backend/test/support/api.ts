import { randomBytes } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { ApiModule } from '../../src/api.module.js';
import { CHAIN } from '../../src/chain/types.js';
import { ENV, parseEnv } from '../../src/config/env.js';
import { configureApp } from '../../src/configure-app.js';
import { createDb } from '../../src/database/database.module.js';
import { SyncService } from '../../src/sync/sync.service.js';
import { freshDatabase } from './database.js';
import { FakeChain } from './fake-chain.js';

export const ORIGIN = 'http://localhost:3000';

/** The real API, over HTTP, on a fake ledger. */
export async function api() {
  const database = await freshDatabase();
  const chain = new FakeChain();
  const env = parseEnv({ NODE_ENV: 'test', DATABASE_URL: database.url, BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), APP_URL: ORIGIN, TRUST_PROXY_HOPS: '1' });
  const module = await Test.createTestingModule({ imports: [ApiModule] })
    .overrideProvider(ENV).useValue(env)
    .overrideProvider(CHAIN).useValue(chain)
    .compile();
  const app = module.createNestApplication<NestExpressApplication>({ bodyParser: false, logger: false });
  configureApp(app);
  await app.init();
  const server = app.getHttpServer();
  let n = 0;

  async function merchant(name = 'Shop') {
    n += 1;
    // Each merchant is a different visitor, so rate limits apply to each on its own.
    const agent = request.agent(server).set('x-forwarded-for', `10.0.${n >> 8}.${n & 255}`);
    const email = `${randomBytes(6).toString('hex')}@example.com`;
    await agent.post('/api/auth/sign-up/email').set('origin', ORIGIN).send({ name, email, password: 'correct horse' }).expect(200);
    return {
      email,
      get: (path: string) => agent.get(`/api${path}`),
      patch: (path: string, body: object) => agent.patch(`/api${path}`).set('origin', ORIGIN).send(body),
      post: (path: string, body: object = {}) => agent.post(`/api${path}`).set('origin', ORIGIN).send(body),
    };
  }
  return {
    ...database, db: createDb(database.pool), chain, app, server, merchant,
    anonymous: () => request(server),
    sync: (accountId: string) => app.get(SyncService).syncAccount(accountId),
    async close() {
      await app.close();
      await database.close();
    },
  };
}
export type Api = Awaited<ReturnType<typeof api>>;
export type TestMerchant = Awaited<ReturnType<Api['merchant']>>;
