import { Controller, Get, Inject, Module, Res } from '@nestjs/common';
import { isNull } from 'drizzle-orm';
import type { Response } from 'express';
import { DB, type Db } from '../../database/database.module.js';
import { networkEpochs } from '../../database/schema.js';
import { isOverdue, scheduledAccounts } from '../../sync/schedule.js';
import { Public } from '../auth/auth.module.js';

const WORKER_SILENT_MS = 60_000;

@Public()
@Controller('health')
class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** 503 when payments are not being watched, even if every process is running. */
  @Get()
  async health(@Res({ passthrough: true }) response: Response) {
    const [epoch] = await this.db.select().from(networkEpochs).where(isNull(networkEpochs.endedAt));
    const now = Date.now();
    const overdue = epoch ? (await scheduledAccounts(this.db, epoch.id)).filter((a) => isOverdue(a, now)).length : 0;
    const worker = !!epoch?.workerSeenAt && now - epoch.workerSeenAt.getTime() < WORKER_SILENT_MS;
    const networkReset = !!epoch?.resetDetectedAt;
    const ok = worker && !networkReset && overdue === 0;
    response.status(ok ? 200 : 503);
    return { ok, database: true, worker, networkReset, overdueAccounts: overdue };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
