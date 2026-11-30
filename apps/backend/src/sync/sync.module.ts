import { Module } from '@nestjs/common';
import { HorizonSource } from '../chain/horizon.js';
import { CHAIN } from '../chain/types.js';
import { ENV, type Env } from '../config/env.js';
import { EpochService } from './epoch.service.js';
import { SyncService } from './sync.service.js';

/** The API and the worker share one address, so they split Horizon's hourly allowance. */
const API_BUDGET = 600;
const WORKER_BUDGET = 2400;

const build = (requestsPerHour: number) => ({
  module: SyncModule,
  global: true,
  providers: [
    { provide: CHAIN, inject: [ENV], useFactory: (env: Env) => new HorizonSource(env.HORIZON_URL, requestsPerHour) },
    EpochService,
    SyncService,
  ],
  exports: [CHAIN, EpochService, SyncService],
});

@Module({})
export class SyncModule {
  static forApi = () => build(API_BUDGET);
  static forWorker = () => build(WORKER_BUDGET);
}
