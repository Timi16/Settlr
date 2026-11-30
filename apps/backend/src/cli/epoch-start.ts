import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { EpochService } from '../sync/epoch.service.js';
import { WorkerModule } from '../worker.module.js';

// Run after a Testnet reset. Old orders stay readable; every receiving account must be added again.
if (!process.argv.includes('--confirm')) {
  console.error('This stops watching every account. Run again with --confirm.');
  process.exit(1);
}
const app = await NestFactory.createApplicationContext(WorkerModule, { logger: ['error'] });
await app.get(EpochService).startNew();
await app.close();
console.log('New network epoch opened.');
