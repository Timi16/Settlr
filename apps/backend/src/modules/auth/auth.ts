import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { Env } from '../../config/env.js';
import type { Db } from '../../database/database.module.js';
import { authAccounts, authSessions, authUsers, authVerifications } from '../../database/schema.js';

export function createAuth(db: Db, env: Env) {
  if (!env.BETTER_AUTH_SECRET) throw new Error('BETTER_AUTH_SECRET (32+ characters) is required to run the API.');
  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: authUsers, session: authSessions, account: authAccounts, verification: authVerifications },
    }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_URL,
    basePath: '/api/auth',
    trustedOrigins: [env.APP_URL],
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** Injection token. */
export const AUTH = Symbol('AUTH');
