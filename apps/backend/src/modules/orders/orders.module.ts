import { randomBytes } from 'node:crypto';
import { Controller, Get, Headers, HttpCode, Inject, Injectable, Module, Post } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, ilike, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { CHAIN, type ChainSource } from '../../chain/types.js';
import { ApiError, uniqueViolation } from '../../common/errors.js';
import { filter, instant, note, optionalText, orderId, paging, uuid, ZBody, ZParam, ZQuery } from '../../common/zod.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type Tx } from '../../database/database.module.js';
import { orders, receivingAccounts, resolutions, type Merchant, type Order } from '../../database/schema.js';
import { formatAmount, parseAmount } from '../../engine/money.js';
import { newOrderId, newReference } from '../../engine/reference.js';
import { EpochService } from '../../sync/epoch.service.js';
import { recomputeOrder } from '../../sync/recompute.js';
import { SyncService } from '../../sync/sync.service.js';
import { AccountsModule, AccountsService } from '../accounts/accounts.module.js';
import { CurrentMerchant } from '../auth/auth.module.js';
import { explorerTx } from '../transactions/transfer-view.js';
import { likeText, TransactionsModule, TransactionsService } from '../transactions/transactions.module.js';

const newOrder = z.object({
  accountId: uuid,
  assetKey: z.string().regex(/^(XLM|[A-Za-z0-9]{1,12}:G[A-Z2-7]{55})$/, 'Use XLM or CODE:ISSUER.'),
  amount: z.string().max(30),
  label: optionalText(120),
  dueAt: instant.optional(),
});

export const orderFilters = z.object({
  q: optionalText(100),
  status: filter(z.enum(['pending', 'paid', 'needs_review', 'cancelled'])),
  /** overdue: pending past its due date. attention: has an exception nobody has settled. */
  view: filter(z.enum(['overdue', 'attention', 'closed'])),
  assetKey: filter(z.string().max(80)),
  accountId: filter(uuid),
  from: filter(instant),
  to: filter(instant),
});
export type OrderFilters = z.output<typeof orderFilters>;
const listQuery = orderFilters.extend(paging);

// Written with explicit table names: Drizzle drops them inside `sql` when a query selects from one
// table, and an unqualified "asset_key" in these subqueries would silently compare a column to itself.
const linked = sql.raw(`(t.order_id = orders.id or t.manual_order_id = orders.id)`);
const openExceptions = sql<number>`(select count(*)::int from transfers t where ${linked}
  and t.outcome not in ('verified','failed') and t.dismissed_at is null)`;
/** Why an order is held: the outcomes of its open exceptions, oldest first. */
const reasons = sql<string[]>`coalesce((select array_agg(t.outcome::text order by t.op_id) from transfers t where ${linked}
  and t.outcome not in ('verified','failed') and t.dismissed_at is null), '{}')`;
const accountLabel = sql<string>`(select a.label from receiving_accounts a where a.id = orders.receiving_account_id)`;
/** What has really arrived for an order, in its own asset. */
const received = sql<string>`(select coalesce(sum(t.amount_stroops), 0)::text from transfers t where ${linked}
  and t.tx_successful and t.asset_key = orders.asset_key)`;
const paidHash = sql<string | null>`(select t.tx_hash from transfers t where t.id = orders.paid_transfer_id)`;

@Injectable()
export class OrdersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(CHAIN) private readonly chain: ChainSource,
    @Inject(EpochService) private readonly epochs: EpochService,
    @Inject(SyncService) private readonly sync: SyncService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(TransactionsService) private readonly transactions: TransactionsService,
  ) {}

  async create(merchantId: string, input: z.output<typeof newOrder>, clientKey: string | null = null) {
    if (clientKey) {
      const again = await this.byClientKey(merchantId, clientKey);
      if (again) return again;
    }
    const account = await this.accounts.owned(merchantId, input.accountId);
    const epoch = await this.epochs.assertSameNetwork();
    if (account.archivedAt || account.epochId !== epoch.id) {
      throw ApiError.invalid('account_not_active', 'This receiving account is no longer watched. Add it again first.');
    }
    let amount: bigint;
    try {
      amount = parseAmount(input.amount);
    } catch (error) {
      throw ApiError.invalid('invalid_amount', (error as Error).message);
    }
    if (amount <= 0n) throw ApiError.invalid('invalid_amount', 'Amount must be more than zero.');
    if (input.dueAt && input.dueAt.getTime() <= Date.now()) {
      throw ApiError.invalid('invalid_due_date', 'The due date must be in the future.');
    }
    await this.assertCanReceive(account.address, input.assetKey, amount);

    const order = await this.db
      .transaction(async (tx) => {
      // Shared with archiving, so an account cannot stop being watched as an order is created on it.
      const [live] = await tx
        .select({ archivedAt: receivingAccounts.archivedAt })
        .from(receivingAccounts)
        .where(eq(receivingAccounts.id, account.id))
        .for('share');
      if (!live || live.archivedAt) throw ApiError.invalid('account_not_active', 'This receiving account is no longer watched.');
      return this.insert(tx, {
        merchantId,
        receivingAccountId: account.id,
        receivingAddress: account.address,
        assetKey: input.assetKey,
        amount,
        label: input.label ?? null,
        dueAt: input.dueAt ?? null,
        clientKey,
      });
    })
      .catch((error: unknown) => {
        // The same request got there first.
        if (uniqueViolation(error) === 'orders_client_key') return null;
        throw error;
      });
    if (!order) return (await this.byClientKey(merchantId, clientKey!))!;
    return this.detail(merchantId, order.publicId);
  }

  private async byClientKey(merchantId: string, clientKey: string) {
    const [found] = await this.db.select({ publicId: orders.publicId }).from(orders).where(and(eq(orders.merchantId, merchantId), eq(orders.clientKey, clientKey)));
    return found ? this.detail(merchantId, found.publicId) : null;
  }

  async list(merchantId: string, f: OrderFilters, limit: number, offset = 0) {
    const where = this.where(merchantId, f);
    const [total] = await this.db.select({ n: count() }).from(orders).where(where);
    const rows = await this.db
      .select({ order: orders, openExceptions, reasons, accountLabel, received, paidHash })
      .from(orders)
      .where(where)
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(limit)
      .offset(offset);
    return { total: total!.n, items: rows.map((r) => this.view(r)) };
  }

  async detail(merchantId: string, publicId: string) {
    const [row] = await this.db
      .select({ order: orders, openExceptions, reasons, accountLabel, received, paidHash, epochId: receivingAccounts.epochId })
      .from(orders)
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, orders.receivingAccountId))
      .where(and(eq(orders.merchantId, merchantId), eq(orders.publicId, publicId)));
    if (!row) throw ApiError.notFound('Order');
    const history = await this.db
      .select()
      .from(resolutions)
      .where(eq(resolutions.orderId, row.order.id))
      .orderBy(asc(resolutions.createdAt));
    const { items } = await this.transactions.list(merchantId, { orderId: publicId }, 100);
    return {
      ...this.view(row),
      networkReset: row.epochId !== (await this.epochs.current()).id,
      transactions: items,
      history: history.map((h) => ({ action: h.action, note: h.note, actor: h.actor, at: h.createdAt })),
    };
  }

  async cancel(merchantId: string, publicId: string, reason: string, actor: string) {
    const [found] = await this.db
      .select({ accountId: orders.receivingAccountId })
      .from(orders)
      .where(and(eq(orders.merchantId, merchantId), eq(orders.publicId, publicId)));
    if (!found) throw ApiError.notFound('Order');
    // Look for a payment first, so an order is not cancelled moments after being paid.
    await this.sync.syncAccount(found.accountId);
    await this.change(merchantId, publicId, async (tx, order) => {
      if (order.status !== 'pending') {
        throw ApiError.conflict('not_pending', 'Only a pending order can be cancelled.');
      }
      const cancelledAt = new Date();
      await tx.update(orders).set({ cancelledAt }).where(eq(orders.id, order.id));
      await this.log(tx, order, 'cancelled', reason, actor);
      await recomputeOrder(tx, { ...order, cancelledAt });
    });
    return this.detail(merchantId, publicId);
  }

  /** Takes an order out of the review queue. Its status, and every total, stay as verified. */
  async close(merchantId: string, publicId: string, reason: string, actor: string) {
    await this.change(merchantId, publicId, async (tx, order) => {
      if (order.status !== 'needs_review' || order.closedAt) {
        throw ApiError.conflict('not_in_review', 'Only an order that needs review can be closed.');
      }
      await tx.update(orders).set({ closedAt: new Date() }).where(eq(orders.id, order.id));
      await this.log(tx, order, 'closed_with_exception', reason, actor);
    });
    return this.detail(merchantId, publicId);
  }

  async reopen(merchantId: string, publicId: string, reason: string, actor: string) {
    await this.change(merchantId, publicId, async (tx, order) => {
      if (!order.closedAt) throw ApiError.conflict('not_closed', 'This order is not closed.');
      await tx.update(orders).set({ closedAt: null }).where(eq(orders.id, order.id));
      await this.log(tx, order, 'reopened', reason, actor);
    });
    return this.detail(merchantId, publicId);
  }

  private change(merchantId: string, publicId: string, work: (tx: Tx, order: Order) => Promise<void>) {
    return this.db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.merchantId, merchantId), eq(orders.publicId, publicId)))
        .for('update');
      if (!order) throw ApiError.notFound('Order');
      await work(tx, order);
    });
  }

  private async log(tx: Tx, order: Order, action: 'cancelled' | 'closed_with_exception' | 'reopened', reason: string, actor: string) {
    await tx.insert(resolutions).values({ merchantId: order.merchantId, orderId: order.id, action, note: reason, actor });
  }

  /** Payments to an account that cannot hold the asset fail, so the order is refused up front. */
  private async assertCanReceive(address: string, assetKey: string, amount: bigint) {
    const info = await this.chain.account(address);
    if (!info) throw ApiError.invalid('account_not_found', 'The receiving account does not exist on Testnet.');
    const line = info.balances.find((b) => b.assetKey === assetKey);
    if (!line) throw ApiError.invalid('no_trustline', 'The receiving account has no trustline for this asset.');
    if (!line.authorized) throw ApiError.invalid('not_authorized', 'The issuer has not authorised this account to hold the asset.');
    if (line.room !== null && parseAmount(line.room) < amount) {
      throw ApiError.invalid('trustline_limit', 'The trustline limit is too low to receive this amount.');
    }
  }

  private async insert(tx: Tx, values: Omit<typeof orders.$inferInsert, 'publicId' | 'reference' | 'payToken'>) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await tx.transaction(async (inner) => {
          const [order] = await inner
            .insert(orders)
            .values({ ...values, publicId: newOrderId(), reference: newReference(), payToken: randomBytes(16).toString('base64url') })
            .returning();
          return order!;
        });
      } catch (error) {
        const clash = uniqueViolation(error);
        if (clash === null || clash === 'orders_client_key' || attempt === 3) throw error;
      }
    }
  }

  private where(merchantId: string, f: OrderFilters): SQL {
    const like = f.q ? likeText(f.q) : undefined;
    return and(
      eq(orders.merchantId, merchantId),
      like
        ? or(
            ilike(orders.publicId, like),
            ilike(orders.reference, like),
            ilike(orders.label, like),
            sql`exists (select 1 from transfers t where ${linked} and t.tx_hash ilike ${like})`,
          )
        : undefined,
      f.status ? eq(orders.status, f.status) : undefined,
      // "Needs review" means still open. Reviews the merchant closed have their own view.
      f.status === 'needs_review' ? isNull(orders.closedAt) : undefined,
      f.view === 'overdue' ? and(eq(orders.status, 'pending'), lt(orders.dueAt, sql`now()`)) : undefined,
      f.view === 'attention' ? and(sql`${openExceptions} > 0`, isNull(orders.closedAt)) : undefined,
      f.view === 'closed' ? sql`${orders.closedAt} is not null` : undefined,
      f.assetKey ? eq(orders.assetKey, f.assetKey) : undefined,
      f.accountId ? eq(orders.receivingAccountId, f.accountId) : undefined,
      f.from ? gte(orders.createdAt, f.from) : undefined,
      f.to ? lt(orders.createdAt, f.to) : undefined,
    )!;
  }

  private view(row: { order: Order; openExceptions: number; reasons: string[]; accountLabel: string; received: string; paidHash: string | null }) {
    const { order: o } = row;
    return {
      id: o.publicId,
      reference: o.reference,
      label: o.label,
      status: o.status,
      closedByMerchant: o.closedAt !== null,
      overdue: o.status === 'pending' && o.dueAt !== null && o.dueAt.getTime() < Date.now(),
      openExceptions: o.closedAt ? 0 : row.openExceptions,
      reasons: o.closedAt ? [] : row.reasons,
      accountId: o.receivingAccountId,
      accountLabel: row.accountLabel,
      receivingAddress: o.receivingAddress,
      assetKey: o.assetKey,
      expectedAmount: formatAmount(o.amount),
      receivedAmount: formatAmount(BigInt(row.received)),
      dueAt: o.dueAt,
      createdAt: o.createdAt,
      cancelledAt: o.cancelledAt,
      paidTxHash: row.paidHash,
      explorerUrl: row.paidHash ? explorerTx(this.env.EXPLORER_URL, row.paidHash) : null,
      payUrl: `${this.env.APP_URL.replace(/\/$/, '')}/pay/${o.payToken}`,
    };
  }
}

@Controller('orders')
class OrdersController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}

  @Get()
  async list(@CurrentMerchant() m: Merchant, @ZQuery(listQuery) q: z.output<typeof listQuery>) {
    const { items, total } = await this.orders.list(m.id, q, q.pageSize, (q.page - 1) * q.pageSize);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  @Post()
  create(@CurrentMerchant() m: Merchant, @ZBody(newOrder) body: z.output<typeof newOrder>, @Headers('idempotency-key') key?: string) {
    return this.orders.create(m.id, body, uuid.safeParse(key).success ? key! : null);
  }

  @Get(':id')
  detail(@CurrentMerchant() m: Merchant, @ZParam('id', orderId) id: string) {
    return this.orders.detail(m.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentMerchant() m: Merchant, @ZParam('id', orderId) id: string, @ZBody(note) body: z.output<typeof note>) {
    return this.orders.cancel(m.id, id, body.note, m.userId);
  }

  @Post(':id/close')
  @HttpCode(200)
  close(@CurrentMerchant() m: Merchant, @ZParam('id', orderId) id: string, @ZBody(note) body: z.output<typeof note>) {
    return this.orders.close(m.id, id, body.note, m.userId);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  reopen(@CurrentMerchant() m: Merchant, @ZParam('id', orderId) id: string, @ZBody(note) body: z.output<typeof note>) {
    return this.orders.reopen(m.id, id, body.note, m.userId);
  }
}

@Module({
  imports: [AccountsModule, TransactionsModule],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
