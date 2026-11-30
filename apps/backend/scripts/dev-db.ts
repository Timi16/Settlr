import { randomBytes } from 'node:crypto';
import EmbeddedPostgres from 'embedded-postgres';

/** Postgres without Docker, for local development. Data stays in .pgdata. Stop with Ctrl-C. */
const port = Number(process.env.DEV_DB_PORT ?? 5436);
const server = new EmbeddedPostgres({
  databaseDir: process.env.DEV_DB_DIR ?? '.pgdata',
  port,
  user: 'settlr',
  password: 'settlr',
  persistent: true,
  onLog: () => undefined,
});
try {
  await server.initialise();
} catch (error) {
  // Already initialised on an earlier run.
  if (!String(error).includes('not empty') && !String(error).includes('data directory might already exist')) console.warn(String(error));
}
await server.start();
try {
  await server.createDatabase('settlr');
} catch {
  // Already there.
}
console.log(`DATABASE_URL=postgres://settlr:settlr@127.0.0.1:${port}/settlr`);
console.log(`BETTER_AUTH_SECRET=${randomBytes(32).toString('base64')}   # if you need one`);
const stop = async () => {
  await server.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => undefined, 1 << 30);
