import type { Transfer, transactions } from '../../database/schema.js';
import { formatAmount } from '../../engine/money.js';

export type TransferRow = {
  transfer: Transfer;
  tx: Pick<typeof transactions.$inferSelect, 'ledger' | 'closedAt' | 'memo' | 'memoType' | 'memoBytes'>;
  address: string;
  accountId: string;
  accountLabel: string;
  order: { label: string | null; accountLabel: string; publicId: string; reference: string; amount: bigint; assetKey: string; closedAt: Date | null } | null;
};

export const explorerTx = (explorer: string, hash: string) => `${explorer}/tx/${hash}`;

export function transferView({ transfer: t, tx, address, accountId, accountLabel, order }: TransferRow, explorer: string) {
  return {
    id: t.id,
    txHash: t.txHash,
    explorerUrl: explorerTx(explorer, t.txHash),
    operationIndex: t.opIndex,
    type: t.opType,
    successful: t.txSuccessful,
    outcome: t.outcome,
    matchMethod: t.matchMethod,
    from: t.fromAddress,
    to: address,
    accountId,
    accountLabel,
    assetKey: t.assetKey,
    // A failed transfer moved nothing. What it attempted is kept apart so it is never summed.
    receivedAmount: formatAmount(t.txSuccessful ? t.amount : 0n),
    attemptedAmount: formatAmount(t.amount),
    ledger: tx.ledger,
    closedAt: tx.closedAt,
    memoType: tx.memoType,
    memo: tx.memo,
    memoBytes: tx.memoBytes,
    order: order && {
      id: order.publicId,
      label: order.label,
      accountLabel: order.accountLabel,
      reference: order.reference,
      expectedAmount: formatAmount(order.amount),
      expectedAsset: order.assetKey,
      linkedBy: t.manualOrderId ? ('merchant' as const) : ('reference' as const),
    },
    difference:
      order && t.txSuccessful && order.assetKey === t.assetKey ? formatAmount(t.amount - order.amount) : null,
    dismissed: t.dismissedAt !== null,
    needsReview: t.txSuccessful && t.outcome !== 'verified' && !t.dismissedAt && !order?.closedAt,
  };
}
