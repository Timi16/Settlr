import type { Outcome } from './evaluate.js';

export type OrderStatus = 'pending' | 'paid' | 'needs_review' | 'cancelled';

/** Order status is always computed from its transfers. Nothing else sets it. */
export function deriveStatus(
  order: { cancelledAt: Date | null },
  transfers: readonly { outcome: Outcome; dismissed: boolean }[],
): OrderStatus {
  if (transfers.some((t) => t.outcome === 'verified')) return 'paid';
  if (order.cancelledAt) return 'cancelled';
  return transfers.some((t) => isException(t.outcome) && !t.dismissed) ? 'needs_review' : 'pending';
}

/** Money that arrived but did not meet every check. */
export function isException(outcome: Outcome): boolean {
  return outcome !== 'verified' && outcome !== 'failed';
}
