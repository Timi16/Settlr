import { Controller, Get, Inject, Injectable, Module, Redirect } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ApiError } from '../../common/errors.js';
import { filter, instant, optionalText, orderId, paging, uuid, ZParam, ZQuery } from '../../common/zod.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db } from '../../database/database.module.js';
import {
  orders,
  receivingAccounts,
  resolutions,
  transactions,
  transfers,
  verificationResults,
  type Merchant,
} from '../../database/schema.js';
import { OUTCOMES } from '../../engine/evaluate.js';
import { CurrentMerchant } from '../auth/auth.module.js';
import { transferView } from './transfer-view.js';

export const transferFilters = z.object({
  q: optionalText(100),
  /** matched: counted toward an order. unmatched: no order found. review: still needs a decision. */
  group: filter(z.enum(['matched', 'unmatched', 'failed', 'review'])),
  outcome: filter(z.enum(OUTCOMES)),
  assetKey: filter(z.string().max(80)),
  accountId: filter(uuid),
  orderId: filter(orderId),
  from: filter(instant),
  to: filter(instant),
});
export type TransferFilters = z.output<typeof transferFilters>;
const listQuery = transferFilters.extend({ ...paging, oldest: z.stringbool().default(false) });

export const likeText = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

@Injectable()
export class TransactionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(merchantId: string, f: TransferFilters, limit: number, offset = 0, oldestFirst = false) {
    const where = this.where(merchantId, f);
    const [total] = await this.joined(this.db.select({ n: count() }).from(transfers).$dynamic()).where(where);
    const rows = await this.rows(where, limit, offset, oldestFirst);
    return { total: (total as { n: number }).n, items: rows };
  }

  async detail(merchantId: string, id: string) {
    const [item] = await this.rows(and(eq(receivingAccounts.merchantId, merchantId), eq(transfers.id, id))!, 1, 0);
    if (!item) throw ApiError.notFound('Transaction');
    const verifications = await this.db
      .select()
      .from(verificationResults)
      .where(eq(verificationResults.transferId, id))
      .orderBy(asc(verificationResults.evaluatedAt));
    const history = await this.db
      .select()
      .from(resolutions)
      .where(and(eq(resolutions.transferId, id), eq(resolutions.merchantId, merchantId)))
      .orderBy(asc(resolutions.createdAt));
    return {
      ...item,
      verifications: verifications.map((v) => ({
        engineVersion: v.engineVersion,
        outcome: v.outcome,
        checks: v.checks,
        evaluatedAt: v.evaluatedAt,
      })),
      history: history.map((h) => ({ action: h.action, note: h.note, actor: h.actor, at: h.createdAt })),
    };
  }

  private async rows(where: SQL, limit: number, offset: number, oldestFirst = false) {
    const by = oldestFirst ? asc : desc;
    const rows = await this.joined(
      this.db
        .select({
          transfer: transfers,
          tx: {
            ledger: transactions.ledger,
            closedAt: transactions.closedAt,
            memo: transactions.memo,
            memoType: transactions.memoType,
            memoBytes: transactions.memoBytes,
          },
          address: receivingAccounts.address,
          accountId: receivingAccounts.id,
          accountLabel: receivingAccounts.label,
          order: {
            // First on purpose: Drizzle drops the whole record when its first column is null.
            publicId: orders.publicId,
            accountLabel: sql<string>`(select a.label from receiving_accounts a where a.id = ${orders.receivingAccountId})`,
            label: orders.label,
            reference: orders.reference,
            amount: orders.amount,
            assetKey: orders.assetKey,
            closedAt: orders.closedAt,
          },
        })
        .from(transfers)
        .$dynamic(),
    )
      .where(where)
      .orderBy(by(transactions.closedAt), by(transfers.opId), by(transfers.subIndex))
      .limit(limit)
      .offset(offset);
    return (rows as Parameters<typeof transferView>[0][]).map((r) => transferView(r, this.env.EXPLORER_URL));
  }

  // Drizzle cannot express "same joins, different columns" without losing types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private joined(query: any) {
    return query
      .innerJoin(transactions, eq(transactions.hash, transfers.txHash))
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, transfers.receivingAccountId))
      .leftJoin(orders, eq(orders.id, sql`coalesce(${transfers.orderId}, ${transfers.manualOrderId})`));
  }

  private where(merchantId: string, f: TransferFilters): SQL {
    const like = f.q ? likeText(f.q) : undefined;
    return and(
      eq(receivingAccounts.merchantId, merchantId),
      like
        ? or(
            sql`${transfers.txHash} ilike ${like}`,
            sql`${transactions.memo} ilike ${like}`,
            sql`${transfers.fromAddress} ilike ${like}`,
            sql`${orders.publicId} ilike ${like}`,
            sql`${orders.reference} ilike ${like}`,
          )
        : undefined,
      f.group === 'matched' ? eq(transfers.outcome, 'verified') : undefined,
      f.group === 'unmatched'
        ? and(inArray(transfers.outcome, ['unmatched', 'unsupported_type']), isNull(transfers.orderId), isNull(transfers.manualOrderId), isNull(transfers.dismissedAt))
        : undefined,
      f.group === 'failed' ? eq(transfers.outcome, 'failed') : undefined,
      f.group === 'review'
        ? and(
            sql`${transfers.outcome} not in ('verified', 'failed')`,
            isNull(transfers.dismissedAt),
            isNull(orders.closedAt),
          )
        : undefined,
      f.outcome ? eq(transfers.outcome, f.outcome) : undefined,
      f.assetKey ? eq(transfers.assetKey, f.assetKey) : undefined,
      f.accountId ? eq(transfers.receivingAccountId, f.accountId) : undefined,
      f.orderId ? eq(orders.publicId, f.orderId) : undefined,
      f.from ? gte(transactions.closedAt, f.from) : undefined,
      f.to ? lt(transactions.closedAt, f.to) : undefined,
    )!;
  }
}

@Controller('transactions')
class TransactionsController {
  constructor(@Inject(TransactionsService) private readonly transactions: TransactionsService) {}

  @Get()
  async list(@CurrentMerchant() m: Merchant, @ZQuery(listQuery) q: z.output<typeof listQuery>) {
    const { items, total } = await this.transactions.list(m.id, q, q.pageSize, (q.page - 1) * q.pageSize, q.oldest);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  /** Sends the merchant to the public record. */
  @Get(':id/proof')
  @Redirect()
  async proof(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string) {
    return { url: (await this.transactions.detail(m.id, id)).explorerUrl };
  }

  @Get(':id')
  detail(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string) {
    return this.transactions.detail(m.id, id);
  }
}

@Module({ controllers: [TransactionsController], providers: [TransactionsService], exports: [TransactionsService] })
export class TransactionsModule {}
