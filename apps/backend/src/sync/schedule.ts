import { and, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../database/database.module.js';
import { orders, receivingAccounts } from '../database/schema.js';

export const BUSY_MS = 10_000;
export const IDLE_MS = 300_000;

export type ScheduledAccount = { id: string; merchantId: string; intervalMs: number; lastSyncedAt: Date | null; createdAt: Date };

/**
 * Busy accounts are waiting for money: an open order under a week old, or not yet due.
 * Older open orders are still watched, at the idle rate.
 */
export async function scheduledAccounts(db: Db, epochId: number): Promise<ScheduledAccount[]> {
  const waiting = db
    .select({ id: orders.receivingAccountId })
    .from(orders)
    .where(
      and(
        inArray(orders.status, ['pending', 'needs_review']),
        isNull(orders.closedAt),
        or(gt(orders.createdAt, sql`now() - interval '7 days'`), gt(orders.dueAt, sql`now()`)),
      ),
    );
  const rows = await db
    .select({
      id: receivingAccounts.id,
      merchantId: receivingAccounts.merchantId,
      lastSyncedAt: receivingAccounts.lastSyncedAt,
      createdAt: receivingAccounts.createdAt,
      busy: sql<boolean>`${receivingAccounts.id} in (${waiting})`,
    })
    .from(receivingAccounts)
    .where(and(eq(receivingAccounts.epochId, epochId), isNull(receivingAccounts.archivedAt)));
  return rows.map(({ busy, ...row }) => ({ ...row, intervalMs: busy ? BUSY_MS : IDLE_MS }));
}

export function isDue(account: ScheduledAccount, now: number): boolean {
  return !account.lastSyncedAt || now - account.lastSyncedAt.getTime() >= account.intervalMs;
}

/** True when an account has missed three of its turns. */
export function isOverdue(account: ScheduledAccount, now: number): boolean {
  return now - (account.lastSyncedAt ?? account.createdAt).getTime() > account.intervalMs * 3;
}
