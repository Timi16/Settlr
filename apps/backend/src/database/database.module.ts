import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { ENV, type Env } from '../config/env.js';
import * as schema from './schema.js';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Injection tokens. */
export const DB = Symbol('DB');
export const POOL = Symbol('POOL');

export const createDb = (pool: pg.Pool): Db => drizzle(pool, { schema });

@Injectable()
class PoolCloser implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly pool: pg.Pool) {}
  async onApplicationShutdown() {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: POOL,
      inject: [ENV],
      useFactory: (env: Env) => {
        const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });
        // An idle connection dropped by the server must not crash the process.
        pool.on('error', (error) => console.error('Idle database connection failed', error.message));
        return pool;
      },
    },
    { provide: DB, inject: [POOL], useFactory: createDb },
    PoolCloser,
  ],
  exports: [DB, POOL],
})
export class DatabaseModule {}
