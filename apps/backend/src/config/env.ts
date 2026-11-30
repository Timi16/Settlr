import { Networks } from '@stellar/stellar-sdk';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  /** Required by the API only. */
  BETTER_AUTH_SECRET: z.string().min(32).optional().or(z.literal('').transform(() => undefined)),
  /** Public address of the site. Pay links and login cookies use it. */
  APP_URL: z.url().default('http://localhost:3000'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  // Testnet only, so Mainnet cannot be configured by accident.
  STELLAR_NETWORK_PASSPHRASE: z.literal(Networks.TESTNET).default(Networks.TESTNET),
  HORIZON_URL: z.url().transform((u) => u.replace(/\/$/, '')).default('https://horizon-testnet.stellar.org'),
  EXPLORER_URL: z.url().default('https://stellar.expert/explorer/testnet'),
  USDC_ISSUER: z
    .string()
    .regex(/^G[A-Z2-7]{55}$/)
    .default('GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
});

export type Env = z.infer<typeof schema>;

/** Injection token for the validated environment. */
export const ENV = Symbol('ENV');

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  return result.data;
}

export function loadEnv(): Env {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file. Hosted environments set variables directly.
  }
  return parseEnv(process.env);
}
