import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import { createDb } from '../../src/database/database.module.js';
import { migrate } from '../../src/database/migrate.js';

/** A new, migrated, empty database. */
export async function freshDatabase() {
  const admin = new pg.Client({ connectionString: inject('adminUrl') });
  await admin.connect();
  const name = `t_${randomBytes(6).toString('hex')}`;
  await admin.query(`create database ${name}`);
  const url = new URL(inject('adminUrl'));
  url.pathname = `/${name}`;
  await migrate(url.href);
  const pool = new pg.Pool({ connectionString: url.href, max: 10 });
  return {
    url: url.href,
    pool,
    db: createDb(pool),
    async close() {
      await pool.end();
      // The server is temporary, so the database is left for it to discard.
      await admin.end();
    },
  };
}
export type TestDatabase = Awaited<ReturnType<typeof freshDatabase>>;
