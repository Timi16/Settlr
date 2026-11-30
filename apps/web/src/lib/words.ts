import type { Order, Outcome, Payment } from './api';
import { assetCode, fromStroops, money, stroops } from './format';

export type Tone = 'paid' | 'review' | 'wait' | 'off' | 'bad';

export const ORDER_STATUS = {
  pending: { label: 'Waiting', tone: 'wait', line: 'No payment has arrived that needs a decision.' },
  paid: { label: 'Paid', tone: 'paid', line: 'One payment passed all nine checks.' },
  needs_review: { label: 'On hold', tone: 'review', line: 'Money arrived that did not pass every check.' },
  cancelled: { label: 'Cancelled', tone: 'off', line: 'You cancelled this order.' },
} as const satisfies Record<string, { label: string; tone: Tone; line: string }>;

export function orderBadge(o: Pick<Order, 'status' | 'closedByMerchant' | 'overdue'>): { label: string; tone: Tone } {
  if (o.closedByMerchant) return { label: 'Closed by you', tone: 'off' };
  if (o.overdue) return { label: 'Overdue', tone: 'bad' };
  return ORDER_STATUS[o.status];
}

export const OUTCOME: Record<Outcome, { label: string; tone: Tone; line: string; next: string }> = {
  verified: { label: 'Matched', tone: 'paid', line: 'This payment passed all nine checks.', next: 'Nothing to do.' },
  underpaid: { label: 'Underpaid', tone: 'review', line: 'Less arrived than the order asked for.', next: 'Ask for the rest with a new order, then close this one with a note.' },
  overpaid: { label: 'Overpaid', tone: 'review', line: 'More arrived than the order asked for.', next: 'Settle the difference with your customer, then close this order with a note.' },
  wrong_asset: { label: 'Wrong asset', tone: 'review', line: 'The payment was in a different asset, or the same name from a different issuer.', next: 'Contact your customer, then close this order with a note.' },
  wrong_account: { label: 'Wrong account', tone: 'review', line: 'The payment reached another of your accounts.', next: 'Confirm the money is there, then close the order with a note.' },
  duplicate_payment: { label: 'Extra payment', tone: 'review', line: 'This order was already paid when this payment was checked.', next: 'Settle it with your customer, then dismiss it with a note.' },
  multiple_transfers: { label: 'Several transfers', tone: 'review', line: 'One payment held more than one transfer to this account, so it was not matched.', next: 'Check the amounts, then close the order with a note.' },
  order_cancelled: { label: 'Paid after cancelling', tone: 'review', line: 'The money arrived after you cancelled the order.', next: 'Settle it with your customer, then dismiss it with a note.' },
  unmatched: { label: 'No matching order', tone: 'review', line: 'The payment has no reference that belongs to one of your orders.', next: 'Link it to an order, or dismiss it if it is not from a customer.' },
  unsupported_type: { label: 'Unsupported transfer', tone: 'review', line: 'The money arrived in a form Settlr records but cannot verify.', next: 'Check the amount, then close or dismiss it with a note.' },
  failed: { label: 'Failed', tone: 'bad', line: 'The payment did not go through. No money arrived.', next: 'Nothing to review. Your customer may need to pay again.' },
};

export const CHECKS: Record<string, { label: string; pass: string; fail: string }> = {
  tx_successful: { label: 'Went through', pass: 'The payment went through.', fail: 'The payment failed. No money arrived.' },
  type_supported: { label: 'Payment type', pass: 'This type of payment can be matched.', fail: 'This type of transfer cannot be verified.' },
  reference_found: { label: 'Reference', pass: 'The reference belongs to this order.', fail: 'No reference for one of your orders was found.' },
  account_match: { label: 'Account', pass: 'It reached the account on the order.', fail: 'It reached a different account.' },
  single_transfer: { label: 'Single transfer', pass: 'It held one transfer to this account.', fail: 'It held more than one transfer to this account.' },
  order_open: { label: 'Order open', pass: 'The order had not been cancelled.', fail: 'The order had already been cancelled.' },
  asset_match: { label: 'Asset', pass: 'The asset and issuer match.', fail: 'The asset or its issuer does not match.' },
  not_already_paid: { label: 'First payment', pass: 'The order had not been paid before.', fail: 'The order was already paid.' },
  amount_match: { label: 'Amount', pass: 'The amount is exact.', fail: 'The amount is different from the order.' },
};

/** The reason an order is held, short enough for a chip. */
export function holdReason(o: Pick<Order, 'reasons' | 'receivedAmount' | 'expectedAmount' | 'assetKey'>): string {
  const [first] = o.reasons;
  if (!first) return 'On hold';
  if (o.reasons.length > 1) return `${o.reasons.length} payments`;
  const diff = stroops(o.receivedAmount) - stroops(o.expectedAmount);
  if (first === 'underpaid') return `${money(fromStroops(-diff))} short`;
  if (first === 'overpaid') return `${money(fromStroops(diff))} over`;
  return OUTCOME[first].label;
}

/** One sentence that says exactly what is off, with figures. */
export function outcomeSentence(p: Payment): string {
  const code = assetCode(p.assetKey);
  if (p.outcome === 'underpaid' && p.difference) return `${money(p.difference.replace('-', ''))} ${code} less than the order asked for.`;
  if (p.outcome === 'overpaid' && p.difference) return `${money(p.difference)} ${code} more than the order asked for.`;
  if (p.outcome === 'wrong_asset' && p.order) {
    const want = assetCode(p.order.expectedAsset);
    return want === code ? `Same name, different issuer. This is not the ${want} you asked for.` : `The order asked for ${want}. This payment was in ${code}.`;
  }
  if (p.outcome === 'wrong_account' && p.order) return `${money(p.receivedAmount)} ${code} arrived in ${p.accountLabel}, not ${p.order.accountLabel}.`;
  if (p.outcome === 'failed') return `Tried to send ${money(p.attemptedAmount)} ${code}. Nothing arrived.`;
  return OUTCOME[p.outcome].line;
}

type VerdictOrder = Order & { transactions?: Payment[]; networkReset?: boolean };
const openPayments = (o: VerdictOrder) => (o.transactions ?? []).filter((p) => p.successful && p.outcome !== 'verified' && !p.dismissed);

/** The handover decision, in words. */
export function verdict(o: VerdictOrder): { title: string; line: string; tone: Tone } {
  const code = assetCode(o.assetKey);
  const open = openPayments(o);
  const arrived = o.receivedAmount !== '0.0000000' ? ` ${money(o.receivedAmount)} ${code} arrived for it.` : '';
  if (o.status === 'paid') {
    const more = open.length === 1 ? ' One other payment needs a decision.' : open.length ? ` ${open.length} other payments need a decision.` : '';
    return { title: 'Paid in full', line: `One payment passed all nine checks. Safe to hand over.${more}`, tone: 'paid' };
  }
  if (o.closedByMerchant) return { title: 'Closed by you', line: `You closed this order with a note. It was not verified as paid.${arrived}`, tone: 'off' };
  if (o.status === 'cancelled') {
    return open.length
      ? { title: 'Cancelled, but money arrived', line: `${outcomeSentence(open[0]!)} Settle it with your customer.`, tone: 'review' }
      : { title: 'Cancelled', line: `This order is no longer expected.${arrived}`, tone: 'off' };
  }
  if (o.status === 'needs_review') {
    const line =
      open.length === 1
        ? outcomeSentence(open[0]!)
        : open.length > 1 && o.receivedAmount === o.expectedAmount
          ? 'The total matches, but not as one exact payment. Orders become Paid only by one exact payment.'
          : `${open.length} payments need a decision. Read each reason below before handing anything over.`;
    return { title: 'Do not release yet', line, tone: 'review' };
  }
  if (o.networkReset) return { title: 'Can no longer be paid', line: 'This order is from before the network was reset.', tone: 'off' };
  const dismissed = arrived ? `No payment has matched.${arrived} You dismissed it.` : 'No payment has arrived. A customer’s screenshot is not proof.';
  return { title: o.overdue ? 'Overdue, not paid' : 'Waiting for payment', line: dismissed, tone: o.overdue ? 'bad' : 'wait' };
}

/** What can actually be done about a payment, given where its order stands. */
export function nextStep(p: Payment, status?: Order['status']): string {
  if (!p.order || p.outcome === 'failed' || p.outcome === 'verified') return OUTCOME[p.outcome].next;
  if (status === 'paid' || status === 'cancelled') return 'Settle it with your customer, then dismiss it with a note.';
  return p.order.linkedBy === 'merchant' ? 'You linked this payment. Close the order with a note when it is settled, or undo the link.' : OUTCOME[p.outcome].next;
}

export const ERRORS: Record<string, string> = {
  no_trustline: 'This account is not set up to receive that asset. Add the asset in your wallet, then try again.',
  not_authorized: 'The issuer has not approved this account to hold the asset. Contact the issuer, or choose another asset.',
  trustline_limit: 'This account cannot hold that much more of the asset. Raise its limit in your wallet, or use a smaller amount.',
  account_not_found: 'This account does not exist on the network yet. Fund it, then try again.',
  account_not_active: 'Settlr is no longer watching this account. Add it again, then create the order.',
  invalid_amount: 'Enter an amount above zero, with no more than 7 decimal places.',
  invalid_due_date: 'Choose a due date in the future.',
  invalid_address: 'Enter a Stellar account address. It starts with G.',
  address_in_use: 'Another business on Settlr is already using this address.',
  secret_key_submitted: 'That is a secret key. Settlr never needs it and has not saved it. If you have pasted it anywhere else, move your money to a new account. Enter the public address instead.',
  has_open_orders: 'This account has open orders. Settle its waiting and in-review orders first.',
  network_unavailable: 'The payment network is not answering. Try again shortly.',
  network_reset: 'The payment network was reset and checking is paused.',
  not_pending: 'Only a waiting order can be cancelled. A payment may have just arrived.',
  too_many_requests: 'Too many requests. Wait a minute and try again.',
  INVALID_EMAIL_OR_PASSWORD: 'That email and password do not match. Check both and try again.',
  USER_ALREADY_EXISTS: 'An account with this email already exists. Sign in instead.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account with this email already exists. Sign in instead.',
  PASSWORD_TOO_SHORT: 'Use at least 10 characters.',
};
export const explain = (e: unknown) => {
  const { code, message } = e as { code?: string; message?: string };
  return (code && ERRORS[code]) || message || 'Something went wrong on our side. Try again.';
};
