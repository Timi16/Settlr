import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ErrorFilter } from './common/errors.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { AccountsModule } from './modules/accounts/accounts.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PayModule } from './modules/pay/pay.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ReviewModule } from './modules/review/review.module.js';
import { TransactionsModule } from './modules/transactions/transactions.module.js';
import { SyncModule } from './sync/sync.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    SyncModule.forApi(),
    ThrottlerModule.forRoot([{ limit: 600, ttl: 60_000 }]),
    AuthModule,
    AccountsModule,
    OrdersModule,
    TransactionsModule,
    ReviewModule,
    ReportsModule,
    PayModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class ApiModule {}
