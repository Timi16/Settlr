import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { toCsv } from '../../src/common/csv.js';
import { deriveStatus } from '../../src/engine/derive.js';
import { evaluate, OUTCOMES, type OrderFacts, type TransferFacts } from '../../src/engine/evaluate.js';
import { formatAmount, MAX_STROOPS, parseAmount } from '../../src/engine/money.js';
import { ALPHABET, checkCharacter, editDistance, newReference, readReference } from '../../src/engine/reference.js';

describe('money', () => {
  it('parses exactly', () => {
    expect(parseAmount('0.0000001')).toBe(1n);
    expect(parseAmount('10')).toBe(100_000_000n);
    expect(parseAmount('922337203685.4775807')).toBe(MAX_STROOPS);
  });
  it.each(['', '-1', '+1', '1e3', '1.', '.5', '1.00000001', ' 1', '1 ', '1,000', 'NaN', '0x10', '٣', '922337203685.4775808'])(
    'refuses %j', (bad) => expect(() => parseAmount(bad)).toThrow(),
  );
  it('round-trips every amount', () => {
    fc.assert(fc.property(fc.bigInt(0n, MAX_STROOPS), (n) => parseAmount(formatAmount(n)) === n));
  });
  it('formats negatives', () => expect(formatAmount(-1n)).toBe('-0.0000001'));
});

describe('reference', () => {
  it('matches the documented example', () => expect(checkCharacter('7K3QM9XW')).toBe('4'));
  it('reads its own references exactly', () => {
    for (let i = 0; i < 500; i++) {
      const reference = newReference();
      expect(readReference(reference)).toEqual({ reference, method: 'exact' });
    }
  });
  it.each([' STL-7K3QM9XW4 ', 'stl-7k3qm9xw4', 'STL7K3QM9XW4', 'STL 7K3Q M9XW 4', 'stl-7k3q-m9xw-4'])('normalises %j', (memo) =>
    expect(readReference(memo)).toEqual({ reference: 'STL-7K3QM9XW4', method: 'normalized' }),
  );
  it('reads look-alike letters', () => {
    const body = '10000000';
    const good = `STL-${body}${checkCharacter(body)}`;
    expect(readReference(good.replace('STL-10', 'STL-IO'))?.reference).toBe(good);
    expect(readReference(good.replace('STL-10', 'STL-lo'))?.reference).toBe(good);
  });
  it.each(['', 'STL-', 'STL', 'hello', 'STL-7K3QM9XW', 'STL-7K3QM9XW44', 'XTL-7K3QM9XW4', 'stl-7k3qm9xw5', 'STL-UUUUUUUUU'])(
    'refuses %j', (memo) => expect(readReference(memo)).toBeNull(),
  );
  it('never turns one wrong character into a different reference', () => {
    const body = '7K3QM9XW';
    for (let i = 0; i < 8; i++)
      for (const c of ALPHABET)
        if (c !== body[i]) expect(readReference(`stl-${body.slice(0, i)}${c}${body.slice(i + 1)}4`)).toBeNull();
  });
  it('measures edits', () => {
    expect(editDistance('abc', 'abc')).toBe(0);
    expect(editDistance('abc', 'abd')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
  });
});

const t: TransferFacts = {
  txSuccessful: true, opType: 'payment', receivingAccountId: 'A', assetKey: 'XLM', amount: 100n,
  closedAt: new Date(1000), incomingCount: 1,
};
const o: OrderFacts = { id: 'o', receivingAccountId: 'A', assetKey: 'XLM', amount: 100n, cancelledAt: null, alreadyPaid: false };
const run = (tt: Partial<TransferFacts> = {}, oo: Partial<OrderFacts> | null = {}) =>
  evaluate({ ...t, ...tt }, oo && { order: { ...o, ...oo }, method: 'exact' });

describe('evaluate', () => {
  it('verifies only when every check passes', () => {
    const v = run();
    expect(v.outcome).toBe('verified');
    expect(v.checks).toHaveLength(9);
    expect(v.checks.every((c) => c.result === 'pass')).toBe(true);
  });
  it.each([
    ['failed', { txSuccessful: false }, {}],
    ['unsupported_type', { opType: 'invoke_host_function' }, {}],
    ['unsupported_type', { opType: 'create_account' }, {}],
    ['unsupported_type', { opType: 'account_merge' }, {}],
    ['unmatched', {}, null],
    ['wrong_account', {}, { receivingAccountId: 'B' }],
    ['multiple_transfers', { incomingCount: 2 }, {}],
    ['order_cancelled', {}, { cancelledAt: new Date(1000) }],
    ['order_cancelled', {}, { cancelledAt: new Date(999) }],
    ['verified', {}, { cancelledAt: new Date(1001) }],
    ['wrong_asset', { assetKey: 'USDC:GA' }, {}],
    ['wrong_asset', { assetKey: 'USDC:GA' }, { assetKey: 'USDC:GB' }],
    ['duplicate_payment', {}, { alreadyPaid: true }],
    ['duplicate_payment', { amount: 1n }, { alreadyPaid: true }],
    ['underpaid', { amount: 99n }, {}],
    ['overpaid', { amount: 101n }, {}],
    ['verified', { opType: 'path_payment_strict_send' }, {}],
    ['verified', { opType: 'path_payment_strict_receive' }, {}],
  ] as const)('%s for %o / %o', (outcome, tt, oo) => expect(run(tt, oo).outcome).toBe(outcome));

  it('keeps evaluating after a failure', () => {
    const v = run({ txSuccessful: false, amount: 1n, assetKey: 'X:G' });
    expect(v.outcome).toBe('failed');
    expect(v.checks.filter((c) => c.result === 'fail').map((c) => c.name)).toEqual(['tx_successful', 'asset_match', 'amount_match']);
  });
  it('marks order checks not applicable without an order', () =>
    expect(run({}, null).checks.filter((c) => c.result === 'not_applicable')).toHaveLength(5));

  it('verified implies every condition, for any input', () => {
    const transfer = fc.record({
      txSuccessful: fc.boolean(), opType: fc.constantFrom('payment', 'path_payment_strict_send', 'invoke_host_function', 'create_account', 'new_type'),
      receivingAccountId: fc.constantFrom('A', 'B'), assetKey: fc.constantFrom('XLM', 'USDC:G1', 'USDC:G2'),
      amount: fc.bigInt(98n, 102n), closedAt: fc.date({ min: new Date(0), max: new Date(5), noInvalidDate: true }), incomingCount: fc.integer({ min: 1, max: 3 }),
    });
    const order = fc.record({
      id: fc.constant('o'), receivingAccountId: fc.constantFrom('A', 'B'), assetKey: fc.constantFrom('XLM', 'USDC:G1', 'USDC:G2'),
      amount: fc.bigInt(98n, 102n), cancelledAt: fc.option(fc.date({ min: new Date(0), max: new Date(5), noInvalidDate: true })), alreadyPaid: fc.boolean(),
    });
    fc.assert(
      fc.property(transfer, fc.option(order), (tr, or) => {
        const { outcome } = evaluate(tr, or && { order: or, method: 'exact' });
        const shouldPay =
          tr.txSuccessful && tr.opType.startsWith('pa') && !!or && or.receivingAccountId === tr.receivingAccountId &&
          tr.incomingCount === 1 && (!or.cancelledAt || tr.closedAt < or.cancelledAt) &&
          or.assetKey === tr.assetKey && !or.alreadyPaid && or.amount === tr.amount;
        return (outcome === 'verified') === shouldPay;
      }),
      { numRuns: 20_000 },
    );
  });
});

describe('deriveStatus', () => {
  const one = (outcome: (typeof OUTCOMES)[number], dismissed = false) => ({ outcome, dismissed });
  it.each([
    ['pending', null, []],
    ['pending', null, [one('failed')]],
    ['pending', null, [one('underpaid', true)]],
    ['needs_review', null, [one('underpaid')]],
    ['needs_review', null, [one('underpaid', true), one('overpaid')]],
    ['paid', null, [one('underpaid'), one('verified')]],
    ['paid', null, [one('verified'), one('duplicate_payment')]],
    ['cancelled', new Date(), [one('order_cancelled')]],
    ['paid', new Date(), [one('verified')]],
  ] as const)('%s', (status, cancelledAt, list) => expect(deriveStatus({ cancelledAt }, [...list])).toBe(status));

  it('is paid exactly when something verified, whatever else happened', () => {
    const list = fc.array(fc.record({ outcome: fc.constantFrom(...OUTCOMES), dismissed: fc.boolean() }));
    fc.assert(fc.property(list, fc.option(fc.date()), (l, cancelledAt) =>
      (deriveStatus({ cancelledAt }, l) === 'paid') === l.some((x) => x.outcome === 'verified')));
  });
});

describe('csv', () => {
  it('defuses formulas and quotes', () =>
    expect(toCsv(['a'], [['=1+1'], ['-2'], ['a,"b"\n'], [null]])).toBe('a\r\n\'=1+1\r\n\'-2\r\n"a,""b""\n"\r\n\r\n'));
});
