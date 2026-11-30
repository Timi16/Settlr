import { Controller, Get, Header, Inject, Injectable, Module } from '@nestjs/common';
import { and, count, eq, gte, isNull, lt, max, sql } from 'drizzle-orm';
import { z } from 'zod';
import { toCsv } from '../../common/csv.js';
import { filter, instant, ZQuery } from '../../common/zod.js';
import { DB, type Db } from '../../database/database.module.js';
import { ingestErrors, orders, receivingAccounts, transactions, transfers, type Merchant } from '../../database/schema.js';
import { OUTCOMES, type Outcome } from '../../engine/evaluate.js';
import { formatAmount } from '../../engine/money.js';
import { EpochService } from '../../sync/epoch.service.js';
import { isOverdue, scheduledAccounts } from '../../sync/schedule.js';
import { CurrentMerchant } from '../auth/auth.module.js';
import { orderFilters, OrdersModule, OrdersService, type OrderFilters } from '../orders/orders.module.js';
import {
  transferFilters,
  TransactionsModule,
  TransactionsService,
  type TransferFilters,
} from '../transactions/transactions.module.js';

const period = z.object({ from: filter(instant), to: filter(instant) });
type Period = z.output<typeof period>;

const isTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return /^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(tz);
  } catch {
    return false;
  }
};
const activityQuery = z.object({
  unit: z.enum(['day', 'hour']).default('day'),
  n: z.coerce.number().int().min(1).max(90).default(14),
  tz: z.string().max(60).default('UTC').refine(isTimezone, 'Not a timezone.'),
});

const EXPORT_LIMIT = 10_000;
const RECEIVED = OUTCOMES.filter((o) => o !== 'failed');

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EpochService) private readonly epochs: EpochService,
  ) {}

  /** Where things stand now. */
  async overview(merchantId: string) {
    const epoch = await this.epochs.current();
    const [o] = await this.db
      .select({
        pending: sql<number>`count(*) filter (where ${orders.status} = 'pending')::int`,
        paid: sql<number>`count(*) filter (where ${orders.status} = 'paid')::int`,
        needsReview: sql<number>`count(*) filter (where ${orders.status} = 'needs_review' and ${orders.closedAt} is null)::int`,
        closedWithException: sql<number>`count(*) filter (where ${orders.closedAt} is not null)::int`,
        cancelled: sql<number>`count(*) filter (where ${orders.status} = 'cancelled')::int`,
        overdue: sql<number>`count(*) filter (where ${orders.status} = 'pending' and ${orders.dueAt} < now())::int`,
      })
      .from(orders)
      .where(eq(orders.merchantId, merchantId));
    const [t] = await this.db
      .select({
        unmatched: sql<number>`count(*) filter (where ${transfers.outcome} in ('unmatched','unsupported_type') and ${transfers.orderId} is null and ${transfers.manualOrderId} is null and ${transfers.dismissedAt} is null)::int`,
        openExceptions: sql<number>`count(*) filter (where ${transfers.outcome} not in ('verified','failed') and ${transfers.dismissedAt} is null and ${orders.closedAt} is null)::int`,
        failed: sql<number>`count(*) filter (where ${transfers.outcome} = 'failed')::int`,
      })
      .from(transfers)
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, transfers.receivingAccountId))
      .leftJoin(orders, eq(orders.id, sql`coalesce(${transfers.orderId}, ${transfers.manualOrderId})`))
      .where(eq(receivingAccounts.merchantId, merchantId));
    const [s] = await this.db
      .select({ lastSyncedAt: max(receivingAccounts.lastSyncedAt), active: count() })
      .from(receivingAccounts)
      .where(and(eq(receivingAccounts.merchantId, merchantId), isNull(receivingAccounts.archivedAt)));
    const [e] = await this.db
      .select({ n: count() })
      .from(ingestErrors)
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, ingestErrors.receivingAccountId))
      .where(and(eq(receivingAccounts.merchantId, merchantId), isNull(ingestErrors.resolvedAt)));
    const now = Date.now();
    const mine = (await scheduledAccounts(this.db, epoch.id)).filter((a) => a.merchantId === merchantId);
    return {
      orders: o!,
      transactions: t!,
      unreadableRecords: e!.n,
      sync: { lateAccounts: mine.filter((a) => isOverdue(a, now)).length, activeAccounts: s!.active, lastSyncedAt: s!.lastSyncedAt, networkReset: epoch.resetDetectedAt !== null },
      assets: (await this.reconciliation(merchantId, {})).assets,
    };
  }

  /** Payments per day or hour in the merchant's own timezone. Empty ones are included. */
  async activity(merchantId: string, unit: 'day' | 'hour', n: number, tz: string) {
    const step = sql.raw(unit === 'day' ? `interval '1 day'` : `interval '1 hour'`);
    const trunc = sql.raw(`'${unit}'`);
    const { rows } = await this.db.execute<{ at: string; verified: number; review: number; failed: number }>(sql`
      with slots as (
        select generate_series(
          date_trunc(${trunc}, now() at time zone ${tz}) - ${n - 1}::int * ${step},
          date_trunc(${trunc}, now() at time zone ${tz}), ${step}) as at
      ), seen as (
        select date_trunc(${trunc}, x.closed_at at time zone ${tz}) as at, t.outcome
        from transfers t
        join transactions x on x.hash = t.tx_hash
        join receiving_accounts a on a.id = t.receiving_account_id
        where a.merchant_id = ${merchantId} and x.closed_at > now() - ${n + 1}::int * ${step}
      )
      select to_char(slots.at, 'YYYY-MM-DD"T"HH24:MI') as at,
        (count(*) filter (where outcome = 'verified'))::int as verified,
        (count(*) filter (where outcome not in ('verified','failed')))::int as review,
        (count(*) filter (where outcome = 'failed'))::int as failed
      from slots left join seen on seen.at = slots.at
      group by slots.at order by slots.at`);
    return rows;
  }

  /**
   * Money received, per asset, split by verification outcome. Assets are never added together.
   * Both halves are read from one snapshot so they can be compared.
   */
  async reconciliation(merchantId: string, p: Period) {
    const { received, totals, paid, expected } = await this.db.transaction(
      async (tx) => {
        const inPeriod = and(
          eq(receivingAccounts.merchantId, merchantId),
          p.from ? gte(transactions.closedAt, p.from) : undefined,
          p.to ? lt(transactions.closedAt, p.to) : undefined,
        );
        const received = await tx
          .select({
            assetKey: transfers.assetKey,
            outcome: transfers.outcome,
            n: count(),
            amount: sql<string>`sum(${transfers.amount})::text`,
            dismissed: sql<string>`coalesce(sum(${transfers.amount}) filter (where ${transfers.dismissedAt} is not null), 0)::text`,
          })
          .from(transfers)
          .innerJoin(transactions, eq(transactions.hash, transfers.txHash))
          .innerJoin(receivingAccounts, eq(receivingAccounts.id, transfers.receivingAccountId))
          .where(inPeriod)
          .groupBy(transfers.assetKey, transfers.outcome);
        // Independent of outcomes: everything in a successful transaction.
        const totals = await tx
          .select({ assetKey: transfers.assetKey, amount: sql<string>`sum(${transfers.amount})::text` })
          .from(transfers)
          .innerJoin(transactions, eq(transactions.hash, transfers.txHash))
          .innerJoin(receivingAccounts, eq(receivingAccounts.id, transfers.receivingAccountId))
          .where(and(inPeriod, eq(transactions.successful, true)))
          .groupBy(transfers.assetKey);
        // Independent of transfers' amounts: what the orders paid in this period asked for.
        const paid = await tx
          .select({ assetKey: orders.assetKey, n: count(), amount: sql<string>`sum(${orders.amount})::text` })
          .from(orders)
          .innerJoin(transfers, eq(transfers.id, orders.paidTransferId))
          .innerJoin(transactions, eq(transactions.hash, transfers.txHash))
          .innerJoin(receivingAccounts, eq(receivingAccounts.id, transfers.receivingAccountId))
          .where(inPeriod)
          .groupBy(orders.assetKey);
        const expected = await tx
          .select({
            assetKey: orders.assetKey,
            n: count(),
            amount: sql<string>`sum(${orders.amount})::text`,
            open: sql<string>`coalesce(sum(${orders.amount}) filter (where ${orders.status} in ('pending','needs_review') and ${orders.closedAt} is null), 0)::text`,
            closed: sql<string>`coalesce(sum(${orders.amount}) filter (where ${orders.closedAt} is not null), 0)::text`,
          })
          .from(orders)
          .where(
            and(
              eq(orders.merchantId, merchantId),
              sql`${orders.status} <> 'cancelled'`,
              p.from ? gte(orders.createdAt, p.from) : undefined,
              p.to ? lt(orders.createdAt, p.to) : undefined,
            ),
          )
          .groupBy(orders.assetKey);
        return { received, totals, paid, expected };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );

    const keys = [...new Set([...received, ...expected].map((r) => r.assetKey))].sort();
    const assets = keys.map((assetKey) => {
      const rows = received.filter((r) => r.assetKey === assetKey);
      const of = (outcome: Outcome) => rows.find((r) => r.outcome === outcome);
      const buckets = RECEIVED.map((outcome) => ({ outcome, row: of(outcome) })).filter((b) => b.row);
      const sum = buckets.reduce((total, b) => total + BigInt(b.row!.amount), 0n);
      const total = BigInt(totals.find((r) => r.assetKey === assetKey)?.amount ?? 0);
      const verified = BigInt(of('verified')?.amount ?? 0);
      const paidRow = paid.find((r) => r.assetKey === assetKey);
      const want = expected.find((r) => r.assetKey === assetKey);
      return {
        assetKey,
        orders: {
          count: want?.n ?? 0,
          expected: formatAmount(BigInt(want?.amount ?? 0)),
          outstanding: formatAmount(BigInt(want?.open ?? 0)),
          closedWithException: formatAmount(BigInt(want?.closed ?? 0)),
        },
        received: formatAmount(total),
        verified: formatAmount(verified),
        buckets: buckets.map((b) => ({
          outcome: b.outcome,
          count: b.row!.n,
          amount: formatAmount(BigInt(b.row!.amount)),
          dismissed: formatAmount(BigInt(b.row!.dismissed)),
        })),
        failedCount: of('failed')?.n ?? 0,
        // Any false here is a bug, not a business event.
        balances: {
          bucketsEqualReceived: sum === total,
          verifiedEqualsPaidOrders: verified === BigInt(paidRow?.amount ?? 0) && (of('verified')?.n ?? 0) === (paidRow?.n ?? 0),
        },
      };
    });
    return { from: p.from ?? null, to: p.to ?? null, assets, balanced: assets.every((a) => a.balances.bucketsEqualReceived && a.balances.verifiedEqualsPaidOrders) };
  }
}

@Controller()
class ReportsController {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(TransactionsService) private readonly transactions: TransactionsService,
  ) {}

  @Get('reports/overview')
  overview(@CurrentMerchant() m: Merchant) {
    return this.reports.overview(m.id);
  }

  @Get('reports/activity')
  activity(@CurrentMerchant() m: Merchant, @ZQuery(activityQuery) q: z.output<typeof activityQuery>) {
    return this.reports.activity(m.id, q.unit, q.n, q.tz);
  }

  @Get('reports/reconciliation')
  reconciliation(@CurrentMerchant() m: Merchant, @ZQuery(period) p: Period) {
    return this.reports.reconciliation(m.id, p);
  }

  @Get('exports/orders.csv')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="settlr-orders.csv"')
  async ordersCsv(@CurrentMerchant() m: Merchant, @ZQuery(orderFilters) f: OrderFilters) {
    const { items } = await this.orders.list(m.id, f, EXPORT_LIMIT);
    return toCsv(
      ['order_id', 'reference', 'label', 'status', 'closed_by_merchant', 'asset', 'expected_amount', 'received_amount', 'receiving_account', 'created_at', 'due_at', 'paid_tx_hash', 'explorer_url'],
      items.map((o) => [o.id, o.reference, o.label, o.status, String(o.closedByMerchant), o.assetKey, o.expectedAmount, o.receivedAmount, o.receivingAddress, o.createdAt.toISOString(), o.dueAt?.toISOString(), o.paidTxHash, o.explorerUrl]),
    );
  }

  @Get('exports/transactions.csv')
  @Header('content-type', 'text/csv; charset=utf-8')
  @Header('content-disposition', 'attachment; filename="settlr-transactions.csv"')
  async transactionsCsv(@CurrentMerchant() m: Merchant, @ZQuery(transferFilters) f: TransferFilters) {
    const { items } = await this.transactions.list(m.id, f, EXPORT_LIMIT);
    return toCsv(
      ['closed_at', 'tx_hash', 'operation', 'successful', 'outcome', 'asset', 'received_amount', 'attempted_amount', 'order_id', 'reference', 'expected_amount', 'difference', 'from', 'to', 'memo', 'dismissed', 'explorer_url'],
      items.map((t) => [new Date(t.closedAt).toISOString(), t.txHash, String(t.operationIndex), String(t.successful), t.outcome, t.assetKey, t.receivedAmount, t.attemptedAmount, t.order?.id, t.order?.reference, t.order?.expectedAmount, t.difference, t.from, t.to, t.memo, String(t.dismissed), t.explorerUrl]),
    );
  }
}

@Module({
  imports: [OrdersModule, TransactionsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
