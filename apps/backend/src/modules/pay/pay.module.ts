import { Controller, Get, HttpCode, Inject, Module, Post, Redirect } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Networks, StrKey } from '@stellar/stellar-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { buildPayment, explainRejection, isThisPayment, type PaymentTerms } from '../../chain/payment-tx.js';
import { CHAIN, type ChainSource } from '../../chain/types.js';
import { ApiError } from '../../common/errors.js';
import { ZBody, ZParam } from '../../common/zod.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db } from '../../database/database.module.js';
import { merchants, orders, receivingAccounts, transfers, type Order } from '../../database/schema.js';
import { formatAmount, parseAmount } from '../../engine/money.js';
import { EpochService } from '../../sync/epoch.service.js';
import { SyncService } from '../../sync/sync.service.js';
import { Public } from '../auth/auth.module.js';
import { explorerTx } from '../transactions/transfer-view.js';

const payer = z.object({ from: z.string().trim().max(100) });
const signed = z.object({ xdr: z.string().max(20_000) });
const token = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

/** What a customer needs to pay one order. Reached only with the order's private token. */
@Public()
@Controller('pay')
class PayController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    @Inject(EpochService) private readonly epochs: EpochService,
    @Inject(CHAIN) private readonly chain: ChainSource,
    @Inject(SyncService) private readonly sync: SyncService,
  ) {}

  /** The payment for this order, ready for the customer's wallet to sign. */
  @Post(':token/transaction')
  @HttpCode(200)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async prepare(@ZParam('token', token) value: string, @ZBody(payer) body: z.output<typeof payer>) {
    const order = await this.payable(value);
    if (!StrKey.isValidEd25519PublicKey(body.from)) throw ApiError.invalid('invalid_address', 'Your wallet did not give a usable address.');
    if (body.from === order.receivingAddress) throw ApiError.invalid('same_wallet', 'This is the shop’s own wallet. Pay from a different one.');
    const account = await this.chain.account(body.from);
    if (!account) throw ApiError.invalid('payer_not_found', 'Your wallet has no funds on the network this page uses. Check its network setting.');
    const held = account.balances.find((b) => b.assetKey === order.assetKey);
    if (!held && !order.assetKey.endsWith(`:${body.from}`)) throw ApiError.invalid('payer_no_asset', `Your wallet does not hold ${order.assetKey.split(':')[0]} from this issuer.`);
    if (held && parseAmount(held.balance) < order.amount) throw ApiError.invalid('payer_underfunded', 'Your wallet does not have enough to send this amount.');
    return { xdr: buildPayment(body.from, account.sequence, termsOf(order)), networkPassphrase: Networks.TESTNET };
  }

  /** Relays the signed payment. Being accepted here is not being Paid: the checks decide that. */
  @Post(':token/submit')
  @HttpCode(200)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async submit(@ZParam('token', token) value: string, @ZBody(signed) body: z.output<typeof signed>) {
    const order = await this.payable(value);
    if (!isThisPayment(body.xdr, termsOf(order))) throw ApiError.invalid('not_this_payment', 'That is not the payment this order asks for, so it was not sent.');
    const result = await this.chain.submit(body.xdr);
    if (result.status === 'rejected') throw ApiError.invalid('payment_rejected', explainRejection(result.codes));
    // Look now instead of on the worker's next turn. The worker still covers it if this fails.
    void this.sync.syncAccount(order.receivingAccountId).catch(() => undefined);
    return { status: result.status };
  }

  private async payable(value: string): Promise<Order> {
    const [row] = await this.db
      .select({ order: orders, epochId: receivingAccounts.epochId })
      .from(orders)
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, orders.receivingAccountId))
      .where(eq(orders.payToken, value));
    if (!row) throw ApiError.notFound('Payment');
    if (row.order.status !== 'pending' || row.epochId !== (await this.epochs.assertSameNetwork()).id) {
      throw ApiError.conflict('not_payable', 'This order can no longer be paid.');
    }
    return row.order;
  }

  /** Sends the customer to the public record of the payment that paid this order. */
  @Get(':token/proof')
  @Redirect()
  async proof(@ZParam('token', token) value: string) {
    const { explorerUrl } = await this.show(value);
    if (!explorerUrl) throw ApiError.notFound('Proof');
    return { url: explorerUrl };
  }

  @Get(':token')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async show(@ZParam('token', token) value: string) {
    const [row] = await this.db
      .select({ order: orders, merchant: merchants.businessName, epochId: receivingAccounts.epochId, hash: transfers.txHash })
      .from(orders)
      .innerJoin(merchants, eq(merchants.id, orders.merchantId))
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, orders.receivingAccountId))
      .leftJoin(transfers, eq(transfers.id, orders.paidTransferId))
      .where(eq(orders.payToken, value));
    if (!row) throw ApiError.notFound('Payment');
    const { order } = row;
    const [code, issuer] = order.assetKey.split(':');
    const summary = {
      merchant: row.merchant,
      orderId: order.publicId,
      label: order.label,
      status: order.status,
      network: 'testnet' as const,
      assetCode: code!,
      assetIssuer: issuer ?? null,
      amount: formatAmount(order.amount),
      dueAt: order.dueAt,
      paidTxHash: row.hash,
      explorerUrl: row.hash ? explorerTx(this.env.EXPLORER_URL, row.hash) : null,
    };
    // Nobody is invited to pay an order that is finished, under review, or from a wiped network.
    const payable = order.status === 'pending' && row.epochId === (await this.epochs.current()).id;
    return {
      ...summary,
      payable,
      instructions: payable
        ? {
            destination: order.receivingAddress,
            memoType: 'text' as const,
            memo: order.reference,
            memoRequired: true,
            sep7Uri: sep7(order.receivingAddress, summary.amount, code!, issuer, order.reference),
          }
        : null,
    };
  }
}

function termsOf(order: Order): PaymentTerms {
  return { destination: order.receivingAddress, assetKey: order.assetKey, amount: order.amount, memo: order.reference };
}

function sep7(destination: string, amount: string, code: string, issuer: string | undefined, memo: string): string {
  const query = new URLSearchParams({ destination, amount });
  if (issuer) {
    query.set('asset_code', code);
    query.set('asset_issuer', issuer);
  }
  query.set('memo', memo);
  query.set('memo_type', 'MEMO_TEXT');
  query.set('network_passphrase', Networks.TESTNET);
  // SEP-7 expects %20 rather than + for spaces.
  return `web+stellar:pay?${query.toString().replaceAll('+', '%20')}`;
}

@Module({ controllers: [PayController] })
export class PayModule {}
