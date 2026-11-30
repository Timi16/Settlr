/**
 * Everything, with one command: `pnpm dev`
 * Postgres, migrations, API, worker and web app, rebuilt as you edit. Ctrl-C stops all of it.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const backend = `${root}apps/backend`;
const web = `${root}apps/web`;
const DB = 5436, API = 4100, WEB = 3100;
const children = [];
const colors = { db: 90, build: 90, api: 36, worker: 35, web: 34 };

const open = (port) => new Promise((resolve) => {
  const s = connect(port, '127.0.0.1').once('connect', () => { s.destroy(); resolve(true); }).once('error', () => resolve(false));
});
async function until(port, name, seconds = 60) {
  for (let i = 0; i < seconds * 2; i++) { if (await open(port)) return; await new Promise((r) => setTimeout(r, 500)); }
  stop(`${name} did not start on port ${port}.`);
}
function start(name, cwd, command, args) {
  const child = spawn(command, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  const print = (chunk) => String(chunk).split('\n').filter(Boolean).forEach((line) => console.log(`\x1b[${colors[name]}m${name.padEnd(6)}\x1b[0m ${line}`));
  child.stdout.on('data', print);
  child.stderr.on('data', print);
  child.on('exit', (code) => { if (!stopping && code) stop(`${name} stopped (${code}).`); });
}
let stopping = false;
function stop(reason) {
  if (stopping) return;
  stopping = true;
  if (reason) console.error(`\n${reason}`);
  for (const c of children.reverse()) c.kill('SIGTERM');
  setTimeout(() => process.exit(reason ? 1 : 0), 2500);
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

for (const [port, name] of [[API, 'API'], [WEB, 'web app']]) {
  if (await open(port)) { console.error(`Port ${port} is already in use, so the ${name} cannot start. Stop what is using it first.`); process.exit(1); }
}
if (!existsSync(`${backend}/.env`)) {
  writeFileSync(`${backend}/.env`, `DATABASE_URL=postgres://settlr:settlr@127.0.0.1:${DB}/settlr\nBETTER_AUTH_SECRET=${randomBytes(32).toString('hex')}\nAPP_URL=http://localhost:${WEB}\nPORT=${API}\nTRUST_PROXY_HOPS=1\n`);
  console.log('Wrote apps/backend/.env');
}
if (!(await open(DB))) { start('db', backend, 'npx', ['tsx', 'scripts/dev-db.ts']); await until(DB, 'Postgres'); await new Promise((r) => setTimeout(r, 1500)); }
for (const args of [['build'], ['db:migrate']]) {
  const r = spawnSync('pnpm', args, { cwd: backend, stdio: 'inherit' });
  if (r.status) stop(`pnpm ${args[0]} failed.`);
}
start('build', backend, 'npx', ['tsc', '-p', 'tsconfig.build.json', '--watch', '--preserveWatchOutput']);
start('api', backend, 'node', ['--watch', '--enable-source-maps', 'dist/main.js']);
start('worker', backend, 'node', ['--watch', '--enable-source-maps', 'dist/worker.js']);
await until(API, 'API');
start('web', web, 'npx', ['next', 'dev', '-p', String(WEB)]);
await until(WEB, 'Web app');
console.log(`\n  Settlr is running: http://localhost:${WEB}\n`);
