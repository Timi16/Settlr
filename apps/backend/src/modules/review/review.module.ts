import { Controller, Get, HttpCode, Inject, Injectable, Module, Post } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { ApiError } from '../../common/errors.js';
import { note, orderId, uuid, ZBody, ZParam } from '../../common/zod.js';
import { DB, type Db, type Tx } from '../../database/database.module.js';
import {
  orders,
  receivingAccounts,
  resolutions,
  transactions,
  transfers,
  type Merchant,
  type Order,
  type Transfer,
} from '../../database/schema.js';
import { isException } from '../../engine/derive.js';
import { formatAmount } from '../../engine/money.js';
import { editDistance, referenceBody } from '../../engine/reference.js';
import { recomputeOrder } from '../../sync/recompute.js';
import { CurrentMerchant } from '../auth/auth.module.js';
import { TransactionsModule, TransactionsService } from '../transactions/transactions.module.js';

const link = note.extend({ orderId });

/** Merchant decisions about exceptions. None of them can make an order Paid. */
@Injectable()
export class ReviewService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(TransactionsService) private readonly transactions: TransactionsService,
  ) {}

  async dismiss(m: Merchant, id: string, reason: string) {
    await this.change(m, id, null, async (tx, transfer) => {
      if (!isException(transfer.outcome)) {
        throw ApiError.conflict('nothing_to_review', 'This transaction does not need review.');
      }
      if (transfer.dismissedAt) throw ApiError.conflict('already_dismissed', 'This transaction is already dismissed.');
      await tx.update(transfers).set({ dismissedAt: new Date() }).where(eq(transfers.id, id));
      await this.log(tx, m, transfer, 'dismissed', reason, transfer.orderId ?? transfer.manualOrderId);
    });
    return this.transactions.detail(m.id, id);
  }

  async link(m: Merchant, id: string, publicId: string, reason: string) {
    await this.change(m, id, publicId, async (tx, transfer, order) => {
      if (transfer.orderId || transfer.manualOrderId) {
        throw ApiError.conflict('already_linked', 'This transaction is already linked to an order.');
      }
      if (!isException(transfer.outcome)) {
        throw ApiError.conflict('nothing_to_review', 'Only a received, unmatched transaction can be linked.');
      }
      if (order!.status === 'cancelled') throw ApiError.conflict('order_cancelled', 'That order is cancelled.');
      await tx.update(transfers).set({ manualOrderId: order!.id, dismissedAt: null }).where(eq(transfers.id, id));
      // A newly linked payment has not been looked at, so it reopens a closed review.
      await tx.update(orders).set({ closedAt: null }).where(eq(orders.id, order!.id));
      await this.log(tx, m, transfer, 'linked', reason, order!.id);
    });
    return this.transactions.detail(m.id, id);
  }

  /** Undoes a dismissal and any link the merchant made. */
  async reopen(m: Merchant, id: string, reason: string) {
    await this.change(m, id, null, async (tx, transfer) => {
      if (!transfer.dismissedAt && !transfer.manualOrderId) {
        throw ApiError.conflict('nothing_to_undo', 'There is no decision to undo.');
      }
      await tx.update(transfers).set({ dismissedAt: null, manualOrderId: null }).where(eq(transfers.id, id));
      await this.log(tx, m, transfer, 'reopened', reason, transfer.orderId ?? transfer.manualOrderId);
    });
    return this.transactions.detail(m.id, id);
  }

  /** Orders an unmatched transfer might belong to. Suggestions only; nothing is applied. */
  async suggestions(m: Merchant, id: string) {
    const [row] = await this.db
      .select({ transfer: transfers, memo: transactions.memo, memoType: transactions.memoType, epochId: receivingAccounts.epochId })
      .from(transfers)
      .innerJoin(transactions, eq(transactions.hash, transfers.txHash))
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, transfers.receivingAccountId))
      .where(and(eq(transfers.id, id), eq(receivingAccounts.merchantId, m.id)));
    if (!row) throw ApiError.notFound('Transaction');
    const { transfer } = row;
    if (transfer.orderId || transfer.manualOrderId || !isException(transfer.outcome)) return [];
    const open = await this.db
      .select({ order: orders })
      .from(orders)
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, orders.receivingAccountId))
      .where(
        and(
          eq(orders.merchantId, m.id),
          eq(receivingAccounts.epochId, row.epochId),
          inArray(orders.status, ['pending', 'needs_review']),
        ),
      )
      .limit(2000);
    const body = row.memoType === 'text' && row.memo !== null ? referenceBody(row.memo) : null;
    return open
      .flatMap(({ order }) => {
        const near = body !== null && editDistance(body, order.reference.slice(4)) <= 2;
        const sameTerms =
          order.receivingAccountId === transfer.receivingAccountId &&
          order.assetKey === transfer.assetKey &&
          order.amount === transfer.amount;
        if (!near && !sameTerms) return [];
        return [
          {
            orderId: order.publicId,
            reference: order.reference,
            label: order.label,
            assetKey: order.assetKey,
            expectedAmount: formatAmount(order.amount),
            reasons: [...(near ? ['similar_reference'] : []), ...(sameTerms ? ['same_account_asset_amount'] : [])],
          },
        ];
      })
      .sort((a, b) => b.reasons.length - a.reasons.length || Number(b.reasons.includes('similar_reference')) - Number(a.reasons.includes('similar_reference')))
      .slice(0, 10);
  }

  /** Locks the order first, then the transfer: the same order the sync uses, so the two cannot deadlock. */
  private change(
    m: Merchant,
    id: string,
    publicId: string | null,
    work: (tx: Tx, transfer: Transfer, order: Order | undefined) => Promise<void>,
  ) {
    return this.db.transaction(async (tx) => {
      const owned = and(eq(transfers.id, id), eq(receivingAccounts.merchantId, m.id));
      const [seen] = await tx
        .select({ transfer: transfers })
        .from(transfers)
        .innerJoin(receivingAccounts, eq(receivingAccounts.id, transfers.receivingAccountId))
        .where(owned);
      if (!seen) throw ApiError.notFound('Transaction');

      const current = seen.transfer.orderId ?? seen.transfer.manualOrderId;
      const target = publicId ? eq(orders.publicId, publicId) : current ? eq(orders.id, current) : null;
      const [order] = target
        ? await tx.select().from(orders).where(and(target, eq(orders.merchantId, m.id))).for('update')
        : [];
      if (publicId && !order) throw ApiError.notFound('Order');

      const [transfer] = await tx.select().from(transfers).where(eq(transfers.id, id)).for('update');
      // Someone linked or unlinked it between the two reads, so the wrong order may be locked.
      if ((transfer!.orderId ?? transfer!.manualOrderId) !== current) {
        throw ApiError.conflict('changed', 'This transaction just changed. Reload and try again.');
      }
      await work(tx, transfer!, order);
      if (order) {
        const [fresh] = await tx.select().from(orders).where(eq(orders.id, order.id));
        await recomputeOrder(tx, fresh!);
      }
    });
  }

  private async log(tx: Tx, m: Merchant, transfer: Transfer, action: 'linked' | 'dismissed' | 'reopened', reason: string, order: string | null) {
    await tx.insert(resolutions).values({ merchantId: m.id, transferId: transfer.id, orderId: order, action, note: reason, actor: m.userId });
  }
}

@Controller('transactions/:id')
class ReviewController {
  constructor(@Inject(ReviewService) private readonly review: ReviewService) {}

  @Get('suggestions')
  suggestions(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string) {
    return this.review.suggestions(m, id);
  }

  @Post('dismiss')
  @HttpCode(200)
  dismiss(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string, @ZBody(note) body: z.output<typeof note>) {
    return this.review.dismiss(m, id, body.note);
  }

  @Post('link')
  @HttpCode(200)
  link(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string, @ZBody(link) body: z.output<typeof link>) {
    return this.review.link(m, id, body.orderId, body.note);
  }

  @Post('reopen')
  @HttpCode(200)
  reopen(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string, @ZBody(note) body: z.output<typeof note>) {
    return this.review.reopen(m, id, body.note);
  }
}

@Module({ imports: [TransactionsModule], controllers: [ReviewController], providers: [ReviewService] })
export class ReviewModule {}
