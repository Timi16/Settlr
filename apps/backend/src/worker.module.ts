import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { SyncModule } from './sync/sync.module.js';
import { WorkerService } from './worker/worker.service.js';

@Module({ imports: [ConfigModule, DatabaseModule, SyncModule.forWorker()], providers: [WorkerService] })
export class WorkerModule {}
