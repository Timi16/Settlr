import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { ENV, type Env } from '../config/env.js';
import { DB, type Db } from '../database/database.module.js';
import { EpochService, NetworkReset } from '../sync/epoch.service.js';
import { isDue, scheduledAccounts, type ScheduledAccount } from '../sync/schedule.js';
import { SyncService } from '../sync/sync.service.js';

const TICK_MS = 1000;
const CONCURRENCY = 3;
const MAX_BACKOFF_MS = 120_000;

@Injectable()
export class WorkerService implements OnApplicationShutdown {
  private readonly logger = new Logger('Worker');
  private readonly running = new Map<string, Promise<void>>();
  private readonly failures = new Map<string, { count: number; retryAt: number }>();
  private stopping = false;
  private loop: Promise<void> | undefined;
  private lock: pg.Client | undefined;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Db,
    @Inject(EpochService) private readonly epochs: EpochService,
    @Inject(SyncService) private readonly sync: SyncService,
  ) {}

  async start(): Promise<void> {
    await this.takeLock();
    this.loop = this.run();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopping = true;
    await this.loop;
    await Promise.allSettled(this.running.values());
    await this.lock?.end().catch(() => undefined);
  }

  /** Exactly one worker. The lock lives as long as this connection, so losing it ends the process. */
  private async takeLock(): Promise<void> {
    this.lock = new pg.Client({ connectionString: this.env.DATABASE_URL, keepAlive: true });
    this.lock.on('error', (error) => this.lost(error.message));
    this.lock.on('end', () => this.stopping || this.lost('connection closed'));
    await this.lock.connect();
    const { rows } = await this.lock.query(`select pg_try_advisory_lock(hashtext('settlr-worker')) as ok`);
    if (!rows[0].ok) throw new Error('Another worker is already running.');
  }

  private lost(reason: string): void {
    if (this.stopping) return;
    this.logger.error(`Lost the worker lock: ${reason}`);
    process.exit(1);
  }

  private async run(): Promise<void> {
    let lastBeat = 0;
    let warned = false;
    while (!this.stopping) {
      try {
        // Before the network is asked, so an outage is not mistaken for a dead worker.
        if (Date.now() - lastBeat > 10_000) {
          await this.epochs.heartbeat();
          lastBeat = Date.now();
        }
        const epoch = await this.epochs.assertSameNetwork();
        warned = false;
        for (const account of await scheduledAccounts(this.db, epoch.id)) {
          if (this.running.size >= CONCURRENCY) break;
          if (this.ready(account)) this.begin(account.id);
        }
      } catch (error) {
        if (error instanceof NetworkReset) {
          if (!warned) this.logger.error('Testnet was reset. Syncing is stopped until `pnpm epoch:start --confirm`.');
          warned = true;
        } else {
          this.logger.warn(error instanceof Error ? error.message : String(error));
        }
        await pause(5000);
      }
      await pause(TICK_MS);
    }
  }

  private ready(account: ScheduledAccount): boolean {
    const now = Date.now();
    return !this.running.has(account.id) && isDue(account, now) && now >= (this.failures.get(account.id)?.retryAt ?? 0);
  }

  private begin(accountId: string): void {
    const job = this.sync
      .syncAccount(accountId)
      .then(({ recorded }) => {
        this.failures.delete(accountId);
        if (recorded) this.logger.log(`Account ${accountId}: recorded ${recorded} transfer(s)`);
      })
      .catch((error: unknown) => {
        const count = (this.failures.get(accountId)?.count ?? 0) + 1;
        const delay = Math.min(5000 * 2 ** (count - 1), MAX_BACKOFF_MS) * (0.75 + Math.random() / 2);
        this.failures.set(accountId, { count, retryAt: Date.now() + delay });
        this.logger.warn(`Account ${accountId}: ${error instanceof Error ? error.message : String(error)}`);
      })
      .finally(() => this.running.delete(accountId));
    this.running.set(accountId, job);
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
