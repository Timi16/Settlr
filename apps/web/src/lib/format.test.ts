import { describe, expect, it } from 'vitest';
import { ago, fromStroops, money, percent, stroops } from './format';
import type { Order, Payment } from './api';
import { holdReason, nextStep, orderBadge, verdict } from './words';

describe('money', () => {
  it.each([['10.0000000', '10.00'], ['1234567.5000000', '1,234,567.50'], ['0.0000001', '0.0000001'], ['-6.0000000', '−6.00'], ['922337203685.4775807', '922,337,203,685.4775807']])('%s', (a, b) => expect(money(a)).toBe(b));
  it('round-trips exactly', () => { for (const v of ['0.0000000', '922337203685.4775807', '-0.0000001']) expect(fromStroops(stroops(v))).toBe(v); });
  it('never divides by zero', () => expect(percent('5.0000000', '0.0000000')).toBe(0));
  it('ago', () => expect([ago('2026-01-01T00:00:00Z', Date.parse('2026-01-01T00:00:01Z')), ago('2026-01-01T00:00:00Z', Date.parse('2026-01-03T01:00:00Z'))]).toEqual(['1 second ago', '2 days ago']));
});

const order = (o: object) => ({ status: 'pending', closedByMerchant: false, overdue: false, openExceptions: 0, assetKey: 'USDC:G', expectedAmount: '10.0000000', receivedAmount: '0.0000000', transactions: [], ...o }) as unknown as Order & { transactions: Payment[] };
const pay = (p: object) => ({ outcome: 'underpaid', successful: true, dismissed: false, assetKey: 'USDC:G', receivedAmount: '6.0000000', attemptedAmount: '6.0000000', difference: '-4.0000000', accountLabel: 'Till', order: { id: 'ORD', accountLabel: 'Stall', expectedAsset: 'USDC:G', linkedBy: 'reference' }, ...p }) as unknown as Payment;

describe('verdict', () => {
  it('only says safe to hand over when paid', () => {
    const states = [order({}), order({ overdue: true }), order({ status: 'needs_review', transactions: [pay({})] }), order({ status: 'cancelled' }), order({ status: 'needs_review', closedByMerchant: true }), order({ networkReset: true })];
    for (const s of states) expect(verdict(s).line + verdict(s).title).not.toMatch(/safe|paid in full/i);
    expect(verdict(order({ status: 'paid' })).line).toMatch(/Safe to hand over/);
  });
  it('gives the real reason', () => {
    expect(verdict(order({ status: 'needs_review', transactions: [pay({})] })).line).toBe('4.00 USDC less than the order asked for.');
    expect(verdict(order({ status: 'needs_review', receivedAmount: '10.0000000', transactions: [pay({ outcome: 'wrong_account' })] })).line).toMatch(/arrived in Till, not Stall/);
    expect(verdict(order({ status: 'needs_review', receivedAmount: '10.0000000', transactions: [pay({}), pay({})] })).line).toMatch(/not as one exact payment/);
    expect(verdict(order({ status: 'needs_review', transactions: [pay({ outcome: 'wrong_asset', assetKey: 'USDC:X' })] })).line).toMatch(/different issuer/);
  });
  it('does not claim nothing arrived when a payment was dismissed', () => expect(verdict(order({ receivedAmount: '6.0000000', transactions: [pay({ dismissed: true })] })).line).not.toMatch(/No payment has arrived/));
  it('says when money reached a cancelled order', () => expect(verdict(order({ status: 'cancelled', transactions: [pay({ outcome: 'order_cancelled' })] })).title).toMatch(/money arrived/));
});
it('never advises closing an order that cannot be closed', () => {
  for (const s of ['paid', 'cancelled'] as const) expect(nextStep(pay({}), s)).not.toMatch(/close the order/);
});
it('a closed order never looks paid', () => expect(orderBadge(order({ status: 'needs_review', closedByMerchant: true }))).toEqual({ label: 'Closed by you', tone: 'off' }));

it('says why an order is held', () => {
  const held = (reasons: string[], receivedAmount: string) => holdReason(order({ reasons, receivedAmount }));
  expect(held(['underpaid'], '4.0000000')).toBe('6.00 short');
  expect(held(['overpaid'], '12.0000000')).toBe('2.00 over');
  expect(held(['wrong_asset'], '0.0000000')).toBe('Wrong asset');
  expect(held(['underpaid', 'underpaid'], '10.0000000')).toBe('2 payments');
});
