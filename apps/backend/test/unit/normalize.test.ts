import { describe, expect, it } from 'vitest';
import { cleanMemo, incomingTransfers, transactionOf } from '../../src/chain/normalize.js';
import { newAddress } from '../support/fake-chain.js';

const me = newAddress();
const other = newAddress();
const issuer = newAddress();
const record = (extra: object) => ({
  id: '25731144775467009', paging_token: '25731144775467009', transaction_hash: 'a'.repeat(64), transaction_successful: true, transaction: {}, ...extra,
});
const read = (extra: object) => incomingTransfers(record(extra), me, async () => '7.5');

describe('incomingTransfers', () => {
  it('takes the operation index from the id', async () => {
    const [one] = await read({ type: 'payment', from: other, to: me, amount: '1.0000000', asset_type: 'native' });
    expect(one).toMatchObject({ opIndex: 1, subIndex: 0, assetKey: 'XLM', amount: 10_000_000n, from: other });
  });
  it('uses the received side of a path payment', async () => {
    const [one] = await read({
      type: 'path_payment_strict_send', from: other, to: me, amount: '5.0000000', asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: issuer,
      source_amount: '99.0000000', source_asset_type: 'native',
    });
    expect(one).toMatchObject({ assetKey: `USDC:${issuer}`, amount: 50_000_000n });
  });
  it('ignores outgoing and internal payments', async () => {
    expect(await read({ type: 'payment', from: me, to: other, amount: '1', asset_type: 'native' })).toEqual([]);
    expect(await read({ type: 'payment', from: me, to: me, amount: '1', asset_type: 'native' })).toEqual([]);
  });
  it('fills in the merge amount Horizon leaves out, only when it succeeded', async () => {
    expect((await read({ type: 'account_merge', account: other, into: me }))[0]!.amount).toBe(75_000_000n);
    expect((await read({ type: 'account_merge', account: other, into: me, transaction_successful: false }))[0]!.amount).toBe(0n);
  });
  it('reads account creation', async () =>
    expect((await read({ type: 'create_account', funder: other, account: me, starting_balance: '3' }))[0]!.amount).toBe(30_000_000n));
  it('reads every credit in a contract call', async () => {
    const list = await read({
      type: 'invoke_host_function',
      asset_balance_changes: [
        { type: 'transfer', asset_type: 'native', from: other, to: me, amount: '1' },
        { type: 'transfer', asset_type: 'native', from: me, to: other, amount: '1' },
        { type: 'burn', asset_type: 'native', from: me, amount: '1' },
        { type: 'mint', asset_type: 'native', to: me, amount: '2' },
      ],
    });
    expect(list.map((x) => [x.subIndex, x.amount])).toEqual([[0, 10_000_000n], [3, 20_000_000n]]);
  });
  it('accepts a contract call with no balance changes', async () => expect(await read({ type: 'invoke_host_function' })).toEqual([]));
  it.each([
    ['unknown type', { type: 'something_new' }],
    ['negative amount', { type: 'payment', from: other, to: me, amount: '-1.0000000', asset_type: 'native' }],
    ['bad asset code', { type: 'payment', from: other, to: me, amount: '1', asset_type: 'credit_alphanum4', asset_code: 'A B', asset_issuer: issuer }],
    ['no issuer', { type: 'payment', from: other, to: me, amount: '1', asset_type: 'credit_alphanum4', asset_code: 'A' }],
  ])('throws on %s', async (_, extra) => expect(read(extra)).rejects.toThrow());
});

describe('transactionOf', () => {
  it('refuses a record that disagrees with its transaction', () =>
    expect(() => transactionOf(record({ type: 'payment', transaction: {
      hash: 'a'.repeat(64), ledger: 1, created_at: '2026-11-29T00:00:00Z', successful: false, source_account: me, operation_count: 1, memo_type: 'none', result_xdr: 'A',
    } }))).toThrow('disagree'));
});

describe('cleanMemo', () => {
  const b64 = (b: Buffer | string) => Buffer.from(b as string).toString('base64');
  it.each([['hello', 'hello'], ['', ''], ['Ẹ ṣé', 'Ẹ ṣé'], ['a\u0000b', null], ['a\nb', null], ['‮evil', null]])('%j', (input, out) =>
    expect(cleanMemo(b64(input))).toBe(out));
  it('refuses invalid UTF-8', () => expect(cleanMemo(Buffer.from([0xff, 0xfe]).toString('base64'))).toBeNull());
  it('has nothing to say without bytes', () => expect(cleanMemo(undefined)).toBeNull());
});
