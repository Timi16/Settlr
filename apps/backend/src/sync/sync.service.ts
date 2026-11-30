import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { incomingTransfers, pagingToken, transactionOf } from '../chain/normalize.js';
import { CHAIN, ChainUnavailable, type ChainSource, type IncomingTransfer, type TransactionFacts } from '../chain/types.js';
import { DB, type Db, type Tx } from '../database/database.module.js';
import {
  ingestErrors,
  orders,
  receivingAccounts,
  resolutions,
  transactions,
  transfers,
  verificationResults,
  type Order,
  type ReceivingAccount,
} from '../database/schema.js';
import { isException } from '../engine/derive.js';
import { ENGINE_VERSION, evaluate } from '../engine/evaluate.js';
import { readReference } from '../engine/reference.js';
import { EpochService } from './epoch.service.js';
import { recomputeOrder } from './recompute.js';

const PAGE = 200;
const MAX_PAGES = 10;

type Incoming = { tx: TransactionFacts; transfers: IncomingTransfer[]; unreadable: number };
type Unreadable = { pagingToken: string; rawText: string; error: string };
type Batch = { incoming: Incoming[]; unreadable: Unreadable[]; nextCursor: string };

export type SyncResult = { status: 'ok' | 'stale' | 'inactive'; recorded: number };

@Injectable()
export class SyncService {
  private readonly logger = new Logger(SyncService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CHAIN) private readonly chain: ChainSource,
    @Inject(EpochService) private readonly epochs: EpochService,
  ) {}

  /**
   * Reads everything new for one account. Safe to run at any time, any number of times, by the
   * worker and the API at once: whoever moves the cursor first wins and the other stops.
   */
  async syncAccount(accountId: string): Promise<SyncResult> {
    let recorded = 0;
    try {
      const epoch = await this.epochs.assertSameNetwork();
      for (let i = 0; i < MAX_PAGES; i++) {
        const [account] = await this.db.select().from(receivingAccounts).where(eq(receivingAccounts.id, accountId));
        if (!account || account.archivedAt || account.epochId !== epoch.id) return { status: 'inactive', recorded };

        // The network is read outside any database transaction: pages can take seconds.
        const page = await this.chain.payments(account.address, account.cursor, PAGE);
        const batch = await this.prepare(account, page);
        const result = await this.commit(account, batch);
        if (result === null) return { status: 'stale', recorded };
        recorded += result;
        if (page.length < PAGE) break;
      }
      return { status: 'ok', recorded };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.db
        .update(receivingAccounts)
        .set({ lastError: message.slice(0, 500) })
        .where(eq(receivingAccounts.id, accountId));
      throw error;
    }
  }

  private async prepare(account: ReceivingAccount, page: unknown[]): Promise<Batch> {
    const merge = (operationId: string) => this.chain.mergeAmount(operationId, account.address);
    const byTx = new Map<string, Incoming>();
    const unreadable: Unreadable[] = [];

    const read = async (record: unknown): Promise<{ tx: TransactionFacts; found: IncomingTransfer[] } | null> => {
      try {
        const found = await incomingTransfers(record, account.address, merge);
        return found.length ? { tx: transactionOf(record), found } : null;
      } catch (error) {
        if (error instanceof ChainUnavailable) throw error; // Retry later; do not give up on the record.
        unreadable.push({
          pagingToken: pagingToken(record),
          rawText: JSON.stringify(record).slice(0, 100_000),
          error: (error instanceof Error ? error.message : String(error)).slice(0, 1000),
        });
        return null;
      }
    };

    for (const record of page) {
      pagingToken(record); // Throws if the feed cannot be followed; nothing is skipped silently.
      const one = await read(record);
      if (!one || byTx.has(one.tx.hash)) continue;
      const entry: Incoming = { tx: one.tx, transfers: one.found, unreadable: 0 };
      if (one.tx.operationCount > 1) {
        // A page boundary may split a transaction, so it is always judged from all of its records.
        const before = unreadable.length;
        entry.transfers = [];
        for (const other of await this.chain.transactionPayments(one.tx.hash)) {
          entry.transfers.push(...((await read(other))?.found ?? []));
        }
        entry.unreadable = unreadable.length - before;
      }
      byTx.set(one.tx.hash, entry);
    }
    return {
      incoming: [...byTx.values()],
      unreadable,
      nextCursor: page.length ? pagingToken(page.at(-1)) : account.cursor,
    };
  }

  /** Records a page and moves the cursor in one transaction. null when another sync got there first. */
  private commit(account: ReceivingAccount, batch: Batch): Promise<number | null> {
    return this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select({ cursor: receivingAccounts.cursor, archivedAt: receivingAccounts.archivedAt })
        .from(receivingAccounts)
        .where(eq(receivingAccounts.id, account.id))
        .for('update');
      if (!locked || locked.archivedAt || locked.cursor !== account.cursor) return null;

      const recorded = await this.record(tx, account, batch.incoming);
      if (batch.unreadable.length) {
        this.logger.error(`${batch.unreadable.length} unreadable record(s) for account ${account.id}`);
        await tx
          .insert(ingestErrors)
          .values(batch.unreadable.map((e) => ({ receivingAccountId: account.id, ...e })))
          .onConflictDoNothing();
      }
      await tx
        .update(receivingAccounts)
        .set({ cursor: batch.nextCursor, lastSyncedAt: new Date(), lastError: null })
        .where(eq(receivingAccounts.id, account.id));
      return recorded;
    });
  }

  private async record(tx: Tx, account: ReceivingAccount, incoming: Incoming[]): Promise<number> {
    if (incoming.length === 0) return 0;
    const known = new Set(
      (
        await tx
          .select({ hash: transfers.txHash, op: transfers.opIndex, sub: transfers.subIndex })
          .from(transfers)
          .where(inArray(transfers.txHash, incoming.map((i) => i.tx.hash)))
      ).map((t) => `${t.hash}:${t.op}:${t.sub}`),
    );
    const references = new Map(
      incoming.flatMap(({ tx: t }) => {
        const read = t.memoType === 'text' && t.memo !== null ? readReference(t.memo) : null;
        return read ? [[t.hash, read] as const] : [];
      }),
    );
    const byReference = await this.lockOrders(tx, account, [...references.values()].map((r) => r.reference));
    const touched = new Map<string, Order>();
    const paidNow = new Set<string>();
    const newException = new Set<string>();
    let recorded = 0;

    const inLedgerOrder = incoming
      .flatMap((entry) => entry.transfers.map((transfer) => ({ entry, transfer })))
      .sort((a, b) => (a.transfer.opId < b.transfer.opId ? -1 : a.transfer.opId > b.transfer.opId ? 1 : a.transfer.subIndex - b.transfer.subIndex));

    for (const { entry, transfer } of inLedgerOrder) {
      if (known.has(`${entry.tx.hash}:${transfer.opIndex}:${transfer.subIndex}`)) continue;
      const reference = references.get(entry.tx.hash);
      const order = reference && byReference.get(reference.reference);
      const verdict = evaluate(
        {
          txSuccessful: entry.tx.successful,
          opType: transfer.opType,
          receivingAccountId: account.id,
          assetKey: transfer.assetKey,
          amount: transfer.amount,
          closedAt: entry.tx.closedAt,
          incomingCount: entry.transfers.length + entry.unreadable,
        },
        order && reference
          ? { method: reference.method, order: { ...order, alreadyPaid: order.paidTransferId !== null || paidNow.has(order.id) } }
          : null,
      );

      await tx
        .insert(transactions)
        .values({ ...entry.tx, epochId: account.epochId })
        .onConflictDoNothing();
      const [row] = await tx
        .insert(transfers)
        .values({
          txHash: entry.tx.hash,
          opIndex: transfer.opIndex,
          subIndex: transfer.subIndex,
          opId: transfer.opId,
          txSuccessful: entry.tx.successful,
          receivingAccountId: account.id,
          opType: transfer.opType,
          fromAddress: transfer.from,
          assetKey: transfer.assetKey,
          amount: transfer.amount,
          orderId: order?.id ?? null,
          outcome: verdict.outcome,
          matchMethod: order ? reference!.method : null,
          raw: transfer.raw,
        })
        .returning({ id: transfers.id });
      await tx.insert(verificationResults).values({
        transferId: row!.id,
        engineVersion: ENGINE_VERSION,
        outcome: verdict.outcome,
        checks: verdict.checks,
      });
      recorded++;
      if (order) {
        touched.set(order.id, order);
        if (verdict.outcome === 'verified') paidNow.add(order.id);
        if (isException(verdict.outcome)) newException.add(order.id);
      }
    }

    for (const order of touched.values()) {
      // A closed review covers only what the merchant had seen. New money reopens it.
      const reopen = order.closedAt !== null && newException.has(order.id);
      if (reopen) {
        await tx.insert(resolutions).values({
          merchantId: order.merchantId,
          orderId: order.id,
          action: 'reopened',
          note: 'Another payment arrived that needs review.',
          actor: 'system',
        });
      }
      await recomputeOrder(tx, order, reopen ? null : order.closedAt);
    }
    return recorded;
  }

  /** Only this merchant's orders, and only from this network lifetime. Locked in a fixed order. */
  private async lockOrders(tx: Tx, account: ReceivingAccount, references: string[]): Promise<Map<string, Order>> {
    if (references.length === 0) return new Map();
    const rows = await tx
      .select({ order: orders })
      .from(orders)
      .innerJoin(receivingAccounts, eq(receivingAccounts.id, orders.receivingAccountId))
      .where(
        and(
          inArray(orders.reference, references),
          eq(orders.merchantId, account.merchantId),
          eq(receivingAccounts.epochId, account.epochId),
        ),
      )
      .orderBy(orders.id)
      .for('update', { of: orders });
    return new Map(rows.map(({ order }) => [order.reference, order]));
  }
}
