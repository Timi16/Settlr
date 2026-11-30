import { eq, or } from 'drizzle-orm';
import type { Tx } from '../database/database.module.js';
import { orders, transfers, type Order } from '../database/schema.js';
import { deriveStatus } from '../engine/derive.js';

/** Recomputes one order's status from its transfers. The caller must hold the order's row lock. */
export async function recomputeOrder(tx: Tx, order: Order, closedAt: Date | null = order.closedAt): Promise<void> {
  const linked = await tx
    .select({ id: transfers.id, outcome: transfers.outcome, dismissedAt: transfers.dismissedAt })
    .from(transfers)
    .where(or(eq(transfers.orderId, order.id), eq(transfers.manualOrderId, order.id)));
  const status = deriveStatus(
    order,
    linked.map((t) => ({ outcome: t.outcome, dismissed: t.dismissedAt !== null })),
  );
  const paidBy = linked.find((t) => t.outcome === 'verified');
  await tx
    .update(orders)
    .set({
      status,
      paidTransferId: paidBy?.id ?? null,
      paidOutcome: paidBy ? 'verified' : null,
      // "Closed" only means something while the order is in review.
      closedAt: status === 'needs_review' ? closedAt : null,
    })
    .where(eq(orders.id, order.id));
}
