import type { MatchMethod } from './reference.js';

/** Raise when a rule changes, so stored results say which rules produced them. */
export const ENGINE_VERSION = '1.0.0';

export const OUTCOMES = [
  'verified',
  'underpaid',
  'overpaid',
  'wrong_asset',
  'wrong_account',
  'duplicate_payment',
  'multiple_transfers',
  'order_cancelled',
  'unmatched',
  'unsupported_type',
  'failed',
] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type TransferFacts = {
  txSuccessful: boolean;
  opType: string;
  receivingAccountId: string;
  assetKey: string;
  amount: bigint;
  closedAt: Date;
  /** Transfers into this account in the same transaction, including any that could not be parsed. */
  incomingCount: number;
};

export type OrderFacts = {
  id: string;
  receivingAccountId: string;
  assetKey: string;
  amount: bigint;
  cancelledAt: Date | null;
  alreadyPaid: boolean;
};

export type CheckName =
  | 'tx_successful'
  | 'type_supported'
  | 'reference_found'
  | 'account_match'
  | 'single_transfer'
  | 'order_open'
  | 'asset_match'
  | 'not_already_paid'
  | 'amount_match';
export type Check = { name: CheckName; result: 'pass' | 'fail' | 'not_applicable' };

export type Verdict = { outcome: Outcome; checks: Check[] };

const SUPPORTED = new Set(['payment', 'path_payment_strict_send', 'path_payment_strict_receive']);

/**
 * Judges one transfer. Pure: the same facts always give the same verdict.
 * Every check runs. The first failed check decides the outcome.
 */
export function evaluate(
  transfer: TransferFacts,
  match: { order: OrderFacts; method: MatchMethod } | null,
): Verdict {
  const order = match?.order;
  const rules: [CheckName, Outcome, boolean | null][] = [
    ['tx_successful', 'failed', transfer.txSuccessful],
    ['type_supported', 'unsupported_type', SUPPORTED.has(transfer.opType)],
    ['reference_found', 'unmatched', order !== undefined],
    ['account_match', 'wrong_account', order ? order.receivingAccountId === transfer.receivingAccountId : null],
    ['single_transfer', 'multiple_transfers', transfer.incomingCount === 1],
    [
      'order_open',
      'order_cancelled',
      order ? order.cancelledAt === null || transfer.closedAt < order.cancelledAt : null,
    ],
    ['asset_match', 'wrong_asset', order ? order.assetKey === transfer.assetKey : null],
    ['not_already_paid', 'duplicate_payment', order ? !order.alreadyPaid : null],
    [
      'amount_match',
      order && transfer.amount > order.amount ? 'overpaid' : 'underpaid',
      order ? transfer.amount === order.amount : null,
    ],
  ];
  return {
    outcome: rules.find(([, , passed]) => passed === false)?.[1] ?? 'verified',
    checks: rules.map(([name, , passed]) => ({
      name,
      result: passed === null ? 'not_applicable' : passed ? 'pass' : 'fail',
    })),
  };
}
