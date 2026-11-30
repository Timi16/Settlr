import { randomUUID } from 'node:crypto';
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { networkEpochs, orders, receivingAccounts } from '../../src/database/schema.js';
import { newAddress, payment, text } from '../support/fake-chain.js';
import { api, ORIGIN, type Api, type TestMerchant } from '../support/api.js';

let s: Api;
let m: TestMerchant;
const issuer = newAddress();
const payer = newAddress();

beforeAll(async () => { s = await api(); });
afterAll(() => s.close());
beforeEach(async () => {
  m = await s.merchant();
});

async function account(who = m, ...assets: string[]) {
  const address = s.chain.fund(newAddress(), ...assets);
  return (await who.post('/accounts', { address, label: 'Till' }).expect(201)).body as { id: string; address: string };
}
async function order(acct: { id: string }, body: object = {}, who = m) {
  return (await who.post('/orders', { accountId: acct.id, assetKey: 'XLM', amount: '10', ...body }).expect(201)).body;
}
const pay = async (acct: { id: string; address: string }, amount: string, memo?: string, asset = 'XLM', successful = true) => {
  const hash = s.chain.close(payment(payer, acct.address, amount, asset), memo ? text(memo) : { type: 'none' }, { successful });
  await s.sync(acct.id);
  return hash;
};
const transactions = async (query = '', who = m) => (await who.get(`/transactions${query}`).expect(200)).body.items;

describe('login', () => {
  it('is required everywhere except health, pay and auth', async () => {
    for (const path of ['/me', '/accounts', '/orders', '/transactions', '/reports/overview', '/reports/reconciliation', '/reports/activity', '/exports/orders.csv', '/exports/transactions.csv']) {
      const r = await s.anonymous().get(`/api${path}`);
      expect([path, r.status, r.body.error.code]).toEqual([path, 401, 'not_signed_in']);
    }
    await s.anonymous().post('/api/orders').send({}).expect(401);
  });
  it('gives each user one merchant, even for simultaneous first requests', async () => {
    const who = await s.merchant('Corner Shop');
    const ids = await Promise.all(Array.from({ length: 5 }, () => who.get('/me')));
    expect(new Set(ids.map((r) => r.body.id)).size).toBe(1);
    expect(ids[0]!.body).toMatchObject({ businessName: 'Corner Shop', network: 'testnet' });
  });
  it('rejects a wrong password and short passwords', async () => {
    await s.anonymous().post('/api/auth/sign-in/email').set('origin', ORIGIN).send({ email: m.email, password: 'nope nope nope' }).expect(401);
    await s.anonymous().post('/api/auth/sign-up/email').set('origin', ORIGIN).send({ name: 'x', email: 'x@example.com', password: 'short' }).expect(400);
  });
  it('signs out', async () => {
    await m.post('/auth/sign-out').expect(200);
    await m.get('/me').expect(401);
  });
});

describe('accounts', () => {
  it('refuses a secret key and does not repeat it', async () => {
    const secret = Keypair.random().secret();
    const r = await m.post('/accounts', { address: secret, label: 'x' }).expect(422);
    expect(r.body.error.code).toBe('secret_key_submitted');
    expect(JSON.stringify(r.body)).not.toContain(secret);
  });
  it.each(['', 'G', 'GABC', 'M' + 'A'.repeat(68), 'C' + 'A'.repeat(55), 'G' + 'A'.repeat(55)])('refuses %j', async (address) => {
    await m.post('/accounts', { address, label: 'x' }).expect(422);
  });
  it('refuses an account that does not exist', async () => {
    const r = await m.post('/accounts', { address: newAddress(), label: 'x' }).expect(422);
    expect(r.body.error.code).toBe('account_not_found');
  });
  it('belongs to one merchant at a time', async () => {
    const acct = await account();
    const other = await s.merchant();
    const r = await other.post('/accounts', { address: acct.address, label: 'x' }).expect(409);
    expect(r.body.error.code).toBe('address_in_use');
    await m.post(`/accounts/${acct.id}/archive`).expect(200);
    await other.post('/accounts', { address: acct.address, label: 'x' }).expect(201);
  });
  it('adding it again resumes where it stopped', async () => {
    const acct = await account();
    await m.post(`/accounts/${acct.id}/archive`).expect(200);
    s.chain.close(payment(payer, acct.address, '3'));
    const again = (await m.post('/accounts', { address: acct.address, label: 'Back' }).expect(201)).body;
    expect(again.id).toBe(acct.id);
    expect((await m.post(`/accounts/${acct.id}/sync`).expect(200)).body).toEqual({ status: 'ok', recorded: 1 });
  });
  it('cannot be archived with open orders', async () => {
    const acct = await account();
    const o = await order(acct);
    await m.post(`/accounts/${acct.id}/archive`).expect(409);
    await pay(acct, '1', o.reference);
    await m.post(`/accounts/${acct.id}/archive`).expect(409);
    await m.post(`/orders/${o.id}/close`, { note: 'settled in cash' }).expect(200);
    await m.post(`/accounts/${acct.id}/archive`).expect(200);
    await m.post('/orders', { accountId: acct.id, assetKey: 'XLM', amount: '1' }).expect(422);
  });
  it('lists its assets', async () => {
    const acct = await account(m, `USDC:${issuer}`);
    expect((await m.get(`/accounts/${acct.id}/assets`).expect(200)).body.map((a: { assetKey: string }) => a.assetKey)).toEqual(['XLM', `USDC:${issuer}`]);
  });
});

describe('orders', () => {
  it('get a unique ID and reference, and full detail', async () => {
    const acct = await account();
    const list = await Promise.all(Array.from({ length: 10 }, () => order(acct, { label: 'Two coffees', amount: '12.5' })));
    expect(new Set(list.map((o) => o.id)).size).toBe(10);
    expect(new Set(list.map((o) => o.reference)).size).toBe(10);
    expect(list[0]).toMatchObject({ status: 'pending', expectedAmount: '12.5000000', receivedAmount: '0.0000000', assetKey: 'XLM', receivingAddress: acct.address, label: 'Two coffees', transactions: [] });
    expect(list[0].payUrl).toMatch(/^http:\/\/localhost:3000\/pay\/[\w-]{22}$/);
    expect(list[0].payUrl).not.toContain(list[0].reference);
  });
  it.each([['0'], ['-1'], ['1.00000001'], ['abc'], ['1e5'], ['999999999999999'], [''], [5]])('refuse amount %j', async (amount) => {
    const acct = await account();
    await m.post('/orders', { accountId: acct.id, assetKey: 'XLM', amount }).expect(422);
  });
  it('need a trustline, authorisation and room', async () => {
    const acct = await account(m, `USDC:${issuer}`);
    const attempt = async (assetKey: string, amount = '10') => (await m.post('/orders', { accountId: acct.id, assetKey, amount })).body.error?.code;
    expect(await attempt(`USDC:${newAddress()}`)).toBe('no_trustline');
    expect(await attempt(`USDC:${issuer}`)).toBeUndefined();
    const line = s.chain.accounts.get(acct.address)!.balances[1]!;
    line.room = '9.9999999';
    expect(await attempt(`USDC:${issuer}`)).toBe('trustline_limit');
    line.authorized = false;
    expect(await attempt(`USDC:${issuer}`)).toBe('not_authorized');
  });
  it('need a due date in the future', async () => {
    const acct = await account();
    await m.post('/orders', { accountId: acct.id, assetKey: 'XLM', amount: '1', dueAt: '2020-01-01T00:00:00Z' }).expect(422);
  });
  it('become Paid with a hash and Explorer link, with no one setting it', async () => {
    const acct = await account();
    const o = await order(acct);
    const hash = await pay(acct, '10', o.reference);
    const now = (await m.get(`/orders/${o.id}`).expect(200)).body;
    expect(now).toMatchObject({ status: 'paid', paidTxHash: hash, receivedAmount: '10.0000000', explorerUrl: `https://stellar.expert/explorer/testnet/tx/${hash}` });
    expect(now.transactions).toHaveLength(1);
    const proof = await m.get(`/transactions/${now.transactions[0].id}/proof`).expect(302);
    expect(proof.headers.location).toBe(now.explorerUrl);
    await s.anonymous().get(`/api/pay/${o.payUrl.split('/').pop()}/proof`).expect(302);
    expect(now).toMatchObject({ reasons: [], accountLabel: 'Till' });
    expect(now.transactions[0]).toMatchObject({ outcome: 'verified', difference: '0.0000000', needsReview: false, order: { id: o.id, linkedBy: 'reference' } });
  });
  it('count received money in the order asset only', async () => {
    const acct = await account(m, `USDC:${issuer}`);
    const o = await order(acct);
    await pay(acct, '4', o.reference);
    await pay(acct, '5', o.reference, `USDC:${issuer}`);
    await pay(acct, '3', o.reference, 'XLM', false);
    expect((await m.get('/orders')).body.items[0].reasons).toEqual(['underpaid', 'wrong_asset']);
    expect((await transactions())[0]).toMatchObject({ accountLabel: 'Till', order: { accountLabel: 'Till' } });
    expect((await m.get(`/orders/${o.id}`)).body).toMatchObject({ receivedAmount: '4.0000000', openExceptions: 2, status: 'needs_review' });
    expect((await m.get('/orders')).body.items[0]).toMatchObject({ receivedAmount: '4.0000000', openExceptions: 2 });
  });
  it('are searched and filtered', async () => {
    const acct = await account(m, `USDC:${issuer}`);
    const coffee = await order(acct, { label: '100% coffee' });
    const tea = await order(acct, { label: 'tea', assetKey: `USDC:${issuer}`, dueAt: new Date(Date.now() + 60_000).toISOString() });
    const hash = await pay(acct, '10', coffee.reference);
    const ids = async (query: string) => (await m.get(`/orders${query}`).expect(200)).body.items.map((o: { id: string }) => o.id);
    expect(await ids(`?q=${coffee.id}`)).toEqual([coffee.id]);
    expect(await ids(`?q=${tea.reference.toLowerCase()}`)).toEqual([tea.id]);
    expect(await ids(`?q=${hash.slice(0, 20)}`)).toEqual([coffee.id]);
    expect(await ids('?q=100%25')).toEqual([coffee.id]);
    expect(await ids('?q=%25')).toEqual([coffee.id]);
    expect(await ids('?q=_ea')).toEqual([]);
    expect(await ids('?status=paid')).toEqual([coffee.id]);
    expect(await ids('?status=pending&q=')).toEqual([tea.id]);
    expect(await ids(`?assetKey=USDC:${issuer}`)).toEqual([tea.id]);
    expect(await ids('?view=overdue')).toEqual([]);
    await s.db.update(orders).set({ dueAt: new Date(Date.now() - 1000) }).where(eq(orders.publicId, tea.id));
    expect(await ids('?view=overdue')).toEqual([tea.id]);
    expect(await ids('?pageSize=1&page=2')).toHaveLength(1);
    await m.get('/orders?status=nonsense').expect(422);
    await m.get('/orders?pageSize=1000').expect(422);
  });
  it('cancel only while pending, after looking for a payment', async () => {
    const acct = await account();
    const [a, b] = [await order(acct), await order(acct)];
    expect((await m.post(`/orders/${a.id}/cancel`, { note: 'customer left' }).expect(200)).body).toMatchObject({ status: 'cancelled', history: [{ action: 'cancelled' }] });
    s.chain.close(payment(payer, acct.address, '10'), text(b.reference));
    await m.post(`/orders/${b.id}/cancel`, { note: 'x' }).expect(409);
    expect((await m.get(`/orders/${b.id}`)).body.status).toBe('paid');
    await m.post(`/orders/${a.id}/cancel`, { note: 'again' }).expect(409);
  });
});

describe('review', () => {
  it('nothing a merchant can do makes an order Paid', async () => {
    const acct = await account();
    const o = await order(acct);
    await pay(acct, '10');
    const [t] = await transactions('?group=unmatched');
    await m.post(`/transactions/${t.id}/link`, { orderId: o.id, note: 'customer confirmed' }).expect(200);
    let now = (await m.get(`/orders/${o.id}`)).body;
    expect(now).toMatchObject({ status: 'needs_review', receivedAmount: '10.0000000' });
    expect(now.transactions[0].order.linkedBy).toBe('merchant');
    await m.post(`/orders/${o.id}/close`, { note: 'accepted' }).expect(200);
    now = (await m.get(`/orders/${o.id}`)).body;
    expect(now).toMatchObject({ status: 'needs_review', closedByMerchant: true, openExceptions: 0, paidTxHash: null });
    for (const body of [{ status: 'paid' }, { paidTransferId: t.id }]) {
      await m.post(`/orders/${o.id}`, body).expect(404);
    }
    const r = (await m.get('/reports/reconciliation')).body.assets[0];
    expect(r).toMatchObject({ received: '10.0000000', verified: '0.0000000', orders: { closedWithException: '10.0000000' } });
    expect((await m.get('/orders?status=needs_review')).body.total).toBe(0);
    expect((await m.get('/orders?view=closed')).body.total).toBe(1);
    await m.post(`/orders/${o.id}/reopen`, { note: 'hm' }).expect(200);
    await m.post(`/transactions/${t.id}/reopen`, { note: 'wrong order' }).expect(200);
    expect((await m.get(`/orders/${o.id}`)).body).toMatchObject({ status: 'pending', transactions: [] });
  });
  it('dismissing returns an order to pending but keeps the money in totals', async () => {
    const acct = await account();
    const o = await order(acct);
    await pay(acct, '0.0000001', o.reference);
    const [t] = await transactions('?group=review');
    await m.post(`/transactions/${t.id}/dismiss`, { note: 'dust' }).expect(200);
    await m.post(`/transactions/${t.id}/dismiss`, { note: 'dust' }).expect(409);
    expect((await m.get(`/orders/${o.id}`)).body.status).toBe('pending');
    const bucket = (await m.get('/reports/reconciliation')).body.assets[0].buckets[0];
    expect(bucket).toMatchObject({ outcome: 'underpaid', amount: '0.0000001', dismissed: '0.0000001' });
    await m.post(`/transactions/${t.id}/reopen`, { note: 'undo' }).expect(200);
    expect((await m.get(`/orders/${o.id}`)).body.status).toBe('needs_review');
  });
  it('verified and failed transactions cannot be dismissed or linked', async () => {
    const acct = await account();
    const [o, spare] = [await order(acct), await order(acct)];
    await pay(acct, '10', o.reference);
    await pay(acct, '10', undefined, 'XLM', false);
    for (const t of await transactions()) {
      await m.post(`/transactions/${t.id}/dismiss`, { note: 'x' }).expect(409);
      await m.post(`/transactions/${t.id}/link`, { orderId: spare.id, note: 'x' }).expect(409);
    }
  });
  it('requires a note', async () => {
    const acct = await account();
    await pay(acct, '1');
    const [t] = await transactions();
    for (const note of [undefined, '', '   ', 'x'.repeat(501)]) await m.post(`/transactions/${t.id}/dismiss`, { note }).expect(422);
  });
  it('suggests by amount and by near-miss reference, and applies nothing', async () => {
    const acct = await account();
    const [a, b] = [await order(acct, { amount: '7' }), await order(acct, { amount: '8' })];
    const typo = b.reference.slice(0, -2) + (b.reference.at(-2) === '0' ? '1' : '0') + b.reference.at(-1);
    await pay(acct, '7', typo);
    const [t] = await transactions('?group=unmatched');
    const list = (await m.get(`/transactions/${t.id}/suggestions`).expect(200)).body;
    expect(Object.fromEntries(list.map((x: { orderId: string; reasons: string[] }) => [x.orderId, x.reasons]))).toEqual({
      [a.id]: ['same_account_asset_amount'], [b.id]: ['similar_reference'],
    });
    expect((await m.get('/orders?status=pending')).body.total).toBe(2);
  });
});

describe('transactions and reports', () => {
  it('show matched, unmatched, failed and review groups with every check', async () => {
    const acct = await account();
    const [a, b] = [await order(acct), await order(acct)];
    await pay(acct, '10', a.reference);
    await pay(acct, '12', b.reference);
    await pay(acct, '5');
    await pay(acct, '10', b.reference, 'XLM', false);
    const outcomes = async (g: string) => (await transactions(`?group=${g}`)).map((t: { outcome: string }) => t.outcome);
    expect(await outcomes('matched')).toEqual(['verified']);
    expect(await outcomes('unmatched')).toEqual(['unmatched']);
    expect(await outcomes('failed')).toEqual(['failed']);
    expect((await outcomes('review')).sort()).toEqual(['overpaid', 'unmatched']);
    const [over] = await transactions('?outcome=overpaid');
    expect(over).toMatchObject({ difference: '2.0000000', receivedAmount: '12.0000000' });
    const [failed] = await transactions('?group=failed');
    expect(failed).toMatchObject({ receivedAmount: '0.0000000', attemptedAmount: '10.0000000', successful: false, needsReview: false, difference: null });
    const newest = (await transactions()).map((t: { id: string }) => t.id);
    expect((await transactions('?oldest=true')).map((t: { id: string }) => t.id)).toEqual(newest.reverse());
    const detail = (await m.get(`/transactions/${over.id}`).expect(200)).body;
    expect(detail.verifications[0].checks).toHaveLength(9);
    expect(detail.verifications[0].engineVersion).toBe('1.0.0');
    expect(await transactions(`?q=${over.txHash}`)).toHaveLength(1);

    const r = (await m.get('/reports/reconciliation').expect(200)).body;
    expect(r.balanced).toBe(true);
    expect(r.assets[0]).toMatchObject({
      assetKey: 'XLM', received: '27.0000000', verified: '10.0000000', failedCount: 1,
      orders: { count: 2, expected: '20.0000000', outstanding: '10.0000000' },
    });
    expect((await m.get('/reports/overview').expect(200)).body).toMatchObject({
      orders: { pending: 0, paid: 1, needsReview: 1 }, transactions: { unmatched: 1, openExceptions: 2, failed: 1 },
    });
    expect((await m.get('/reports/reconciliation?from=2100-01-01T00:00:00Z')).body.assets).toEqual([]);
  });
  it('count payments per day, in the merchant timezone', async () => {
    const acct = await account();
    const o = await order(acct);
    await pay(acct, '10', o.reference);
    await pay(acct, '5');
    await pay(acct, '5', undefined, 'XLM', false);
    const tz = 'Africa/Lagos';
    const list = (await m.get(`/reports/activity?n=3&tz=${tz}`).expect(200)).body;
    expect(list).toHaveLength(3);
    const hours = (await m.get(`/reports/activity?unit=hour&n=24&tz=${tz}`).expect(200)).body;
    expect(hours).toHaveLength(24);
    expect(hours.reduce((n: number, d: Record<string, number>) => n + d.verified! + d.review! + d.failed!, 0)).toBe(3);
    const total = (k: string) => list.reduce((n: number, d: Record<string, number>) => n + d[k]!, 0);
    expect([total('verified'), total('review'), total('failed')]).toEqual([1, 1, 1]);
    const other = await s.merchant();
    expect((await other.get('/reports/activity')).body.every((d: Record<string, number>) => d.verified === 0 && d.review === 0)).toBe(true);
    await m.get("/reports/activity?tz=x'--").expect(422);
    await m.get('/reports/activity?n=9999').expect(422);
  });
  it('never add two assets together', async () => {
    const acct = await account(m, `USDC:${issuer}`);
    await pay(acct, '1');
    await pay(acct, '2', undefined, `USDC:${issuer}`);
    expect((await m.get('/reports/reconciliation')).body.assets.map((a: { received: string }) => a.received)).toEqual(['2.0000000', '1.0000000']);
  });
  it('export CSV, with formulas defused', async () => {
    const acct = await account();
    const o = await order(acct, { label: '=HYPERLINK("x")' });
    await pay(acct, '3', '=cmd()');
    await pay(acct, '10', o.reference);
    const csv = await m.get('/exports/orders.csv').expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain(`"'=HYPERLINK(""x"")"`);
    const tx = (await m.get('/exports/transactions.csv?group=unmatched').expect(200)).text;
    expect(tx).toContain(`'=cmd()`);
    expect(tx.trim().split('\r\n')).toHaveLength(2);
  });
});

describe('pay page', () => {
  it('shows a customer how to pay, and stops when the order is settled', async () => {
    const acct = await account(m, `USDC:${issuer}`);
    const o = await order(acct, { assetKey: `USDC:${issuer}`, amount: '4.5' });
    const path = `/api/pay/${o.payUrl.split('/').pop()}`;
    const r = (await s.anonymous().get(path).expect(200)).body;
    expect(r).toMatchObject({ payable: true, amount: '4.5000000', assetCode: 'USDC', assetIssuer: issuer, instructions: { destination: acct.address, memo: o.reference, memoRequired: true } });
    const uri = new URL(r.instructions.sep7Uri);
    expect(uri.protocol).toBe('web+stellar:');
    expect(uri.searchParams.get('network_passphrase')).toBe('Test SDF Network ; September 2015');
    expect(r.instructions.sep7Uri).not.toContain('+;');
    const hash = await pay(acct, '4.5', o.reference, `USDC:${issuer}`);
    expect((await s.anonymous().get(path)).body).toMatchObject({ payable: false, instructions: null, status: 'paid', paidTxHash: hash });
  });
  it('cannot be reached with public identifiers', async () => {
    const o = await order(await account());
    for (const guess of [o.reference, o.id, 'x'.repeat(22)]) expect([404, 422]).toContain((await s.anonymous().get(`/api/pay/${guess}`)).status);
  });
});

describe('paying with a wallet', () => {
  const wallet = Keypair.random();
  const sign = (xdr: string, key = wallet) => { const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET); tx.sign(key); return tx.toXDR(); };
  async function ready(body: object = {}) {
    const acct = await account(m, `USDC:${issuer}`);
    const o = await order(acct, { assetKey: `USDC:${issuer}`, amount: '4.5', ...body });
    s.chain.fund(wallet.publicKey(), `USDC:${issuer}`);
    s.chain.answer = { status: 'accepted' };
    const path = `/api/pay/${o.payUrl.split('/').pop()}`;
    const ip = `10.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    const post = (p: string, b: object) => s.anonymous().post(path + p).set('x-forwarded-for', ip).send(b);
    return { acct, o, path, post };
  }
  it('builds exactly the payment the order asks for', async () => {
    const { acct, o, post } = await ready();
    const { xdr, networkPassphrase } = (await post('/transaction', { from: wallet.publicKey() }).expect(200)).body;
    expect(networkPassphrase).toBe(Networks.TESTNET);
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction;
    expect(tx.source).toBe(wallet.publicKey());
    expect(Buffer.from(tx.memo.value as Uint8Array).toString()).toBe(o.reference);
    expect(tx.operations).toHaveLength(1);
    expect(tx.operations[0]).toMatchObject({ type: 'payment', destination: acct.address, amount: '4.5000000' });
    expect(tx.signatures).toHaveLength(0);
  });
  it('relays it signed, and being sent does not make the order Paid', async () => {
    const { acct, o, post, path } = await ready();
    const { xdr } = (await post('/transaction', { from: wallet.publicKey() })).body;
    const before = s.chain.submitted.length;
    expect((await post('/submit', { xdr: sign(xdr) }).expect(200)).body).toEqual({ status: 'accepted' });
    expect(s.chain.submitted).toHaveLength(before + 1);
    expect((await s.anonymous().get(path)).body.status).toBe('pending');
    await pay(acct, '4.5', o.reference, `USDC:${issuer}`);
    expect((await s.anonymous().get(path)).body.status).toBe('paid');
    expect((await post('/submit', { xdr: sign(xdr) })).status).toBe(409);
    expect((await post('/transaction', { from: wallet.publicKey() })).body.error.code).toBe('not_payable');
  });
  it('refuses to relay anything else', async () => {
    const { o, acct, post } = await ready();
    const build = (amount: string, memo: Memo, to = acct.address, asset = new Asset('USDC', issuer), extra = false) => {
      const b = new TransactionBuilder(new Account(wallet.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET }).setTimeout(60).addMemo(memo);
      b.addOperation(Operation.payment({ destination: to, amount, asset }));
      if (extra) b.addOperation(Operation.payment({ destination: to, amount, asset }));
      return b.build();
    };
    const ref = Memo.text(o.reference);
    const bad = [build('4.4', ref), build('4.5', Memo.text('STL-000000000')), build('4.5', Memo.none()), build('4.5', ref, newAddress()), build('4.5', ref, acct.address, Asset.native()), build('4.5', ref, acct.address, new Asset('USDC', newAddress())), build('4.5', ref, acct.address, undefined, true)];
    const before = s.chain.submitted.length;
    for (const tx of bad) {
      tx.sign(wallet);
      expect((await post('/submit', { xdr: tx.toXDR() })).body.error.code).toBe('not_this_payment');
    }
    const unsigned = build('4.5', ref).toXDR();
    for (const xdr of [unsigned, 'garbage', '']) expect((await post('/submit', { xdr })).body.error.code).toBe('not_this_payment');
    expect(s.chain.submitted).toHaveLength(before);
  });
  it('explains why a wallet cannot pay', async () => {
    const { acct, post } = await ready();
    const code = async (from: string) => (await post('/transaction', { from })).body.error.code;
    expect(await code('nonsense')).toBe('invalid_address');
    expect(await code(acct.address)).toBe('same_wallet');
    expect(await code(newAddress())).toBe('payer_not_found');
    expect(await code(s.chain.fund(newAddress()))).toBe('payer_no_asset');
    s.chain.accounts.get(wallet.publicKey())!.balances[1]!.balance = '4.4999999';
    expect(await code(wallet.publicKey())).toBe('payer_underfunded');
  });
  it('passes on a rejection in words, and an unknown result as pending', async () => {
    const { post } = await ready();
    const { xdr } = (await post('/transaction', { from: wallet.publicKey() })).body;
    s.chain.answer = { status: 'rejected', codes: ['tx_failed', 'op_underfunded'] };
    expect((await post('/submit', { xdr: sign(xdr) })).body.error).toEqual({ code: 'payment_rejected', message: 'Your wallet does not have enough to send this amount.' });
    s.chain.answer = { status: 'pending' };
    expect((await post('/submit', { xdr: sign(xdr) })).body).toEqual({ status: 'pending' });
  });
});

describe('one request, one order', () => {
  it('even when it is sent five times at once', async () => {
    const acct = await account();
    const key = randomUUID();
    const body = { accountId: acct.id, assetKey: 'XLM', amount: '3' };
    const ids = (await Promise.all(Array.from({ length: 5 }, () => m.post('/orders', body).set('idempotency-key', key)))).map((r) => r.body.id);
    expect(new Set(ids).size).toBe(1);
    expect((await m.get('/orders')).body.total).toBe(1);
    await m.post('/orders', body).set('idempotency-key', randomUUID()).expect(201);
    const other = await s.merchant();
    const theirs = await account(other);
    const r = await other.post('/orders', { ...body, accountId: theirs.id }).set('idempotency-key', key).expect(201);
    expect(ids).not.toContain(r.body.id);
  });
});

describe('settings', () => {
  it('rename the business, as customers see it', async () => {
    const o = await order(await account());
    await m.patch('/me', { businessName: '  Amara & Sons ' }).expect(200);
    expect((await m.get('/me')).body.businessName).toBe('Amara & Sons');
    expect((await s.anonymous().get(`/api/pay/${o.payUrl.split('/').pop()}`)).body.merchant).toBe('Amara & Sons');
    for (const businessName of ['', ' ', 'x'.repeat(101), 5]) await m.patch('/me', { businessName } as object).expect(422);
  });
  it('change the password only with the old one', async () => {
    await m.post('/auth/change-password', { currentPassword: 'wrong wrong wrong', newPassword: 'another good one' }).expect(400);
    await m.post('/auth/change-password', { currentPassword: 'correct horse', newPassword: 'another good one', revokeOtherSessions: true }).expect(200);
    await s.anonymous().post('/api/auth/sign-in/email').set('origin', ORIGIN).set('x-forwarded-for', '10.8.0.1').send({ email: m.email, password: 'correct horse' }).expect(401);
    await s.anonymous().post('/api/auth/sign-in/email').set('origin', ORIGIN).set('x-forwarded-for', '10.8.0.2').send({ email: m.email, password: 'another good one' }).expect(200);
  });
});

describe('another merchant', () => {
  it('gets 404 from every route that names something of mine', async () => {
    const acct = await account();
    const o = await order(acct);
    await pay(acct, '3');
    const [t] = await transactions();
    const thief = await s.merchant();
    const mine = await order(await account(thief), {}, thief);
    const note = { note: 'x' };
    for (const r of [
      thief.get(`/accounts/${acct.id}/assets`), thief.post(`/accounts/${acct.id}/sync`), thief.post(`/accounts/${acct.id}/archive`),
      thief.post('/orders', { accountId: acct.id, assetKey: 'XLM', amount: '1' }),
      thief.get(`/orders/${o.id}`), thief.post(`/orders/${o.id}/cancel`, note), thief.post(`/orders/${o.id}/close`, note), thief.post(`/orders/${o.id}/reopen`, note),
      thief.get(`/transactions/${t.id}`), thief.get(`/transactions/${t.id}/proof`), thief.get(`/transactions/${t.id}/suggestions`), thief.post(`/transactions/${t.id}/dismiss`, note),
      thief.post(`/transactions/${t.id}/reopen`, note), thief.post(`/transactions/${t.id}/link`, { ...note, orderId: mine.id }),
      m.post(`/transactions/${t.id}/link`, { ...note, orderId: mine.id }),
    ]) expect((await r).status).toBe(404);
    expect((await thief.get('/transactions')).body.total).toBe(0);
    expect((await thief.get(`/transactions?accountId=${acct.id}`)).body.total).toBe(0);
    expect((await thief.get(`/transactions?orderId=${o.id}`)).body.total).toBe(0);
    expect((await thief.get(`/orders?accountId=${acct.id}`)).body.total).toBe(0);
    expect((await thief.get('/reports/reconciliation')).body.assets.every((a: { received: string }) => a.received === '0.0000000')).toBe(true);
    expect((await thief.get('/exports/transactions.csv')).text).not.toContain(t.txHash);
  });
});

describe('failures', () => {
  it('answer 503 while Testnet is down', async () => {
    const acct = await account();
    s.chain.down = true;
    const r = await m.post('/orders', { accountId: acct.id, assetKey: 'XLM', amount: '1' });
    s.chain.down = false;
    expect([r.status, r.body.error.code]).toEqual([503, 'network_unavailable']);
  });
  it('reject malformed requests without leaking details', async () => {
    for (const r of [
      m.post('/orders', []), m.get('/orders/not-an-id'), m.get(`/transactions/${randomUUID()}`), m.get('/transactions/x'),
      s.anonymous().post('/api/orders').set('content-type', 'application/json').send('{bad'),
    ]) {
      const res = await r;
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expect(Object.keys(res.body.error)).toEqual(['code', 'message']);
    }
  });
  it('limit how often a sync can be forced', async () => {
    const acct = await account();
    const codes = [];
    for (let i = 0; i < 8; i++) codes.push((await m.post(`/accounts/${acct.id}/sync`)).status);
    expect(codes.filter((c) => c === 429)).toHaveLength(2);
  });
});

describe('health', () => {
  it('is bad when nobody is watching, good when someone is, bad after a reset', async () => {
    expect((await s.anonymous().get('/api/health')).status).toBe(503);
    await s.db.update(networkEpochs).set({ workerSeenAt: new Date() });
    await s.db.update(receivingAccounts).set({ lastSyncedAt: sql`now()` });
    expect((await s.anonymous().get('/api/health')).body).toMatchObject({ ok: true, worker: true });
    await s.db.update(receivingAccounts).set({ lastSyncedAt: new Date(Date.now() - 3_600_000) });
    expect((await s.anonymous().get('/api/health')).body.overdueAccounts).toBeGreaterThan(0);
    await s.db.update(receivingAccounts).set({ lastSyncedAt: sql`now()` });
    await s.db.update(networkEpochs).set({ resetDetectedAt: new Date() });
    const r = await s.anonymous().get('/api/health');
    await s.db.update(networkEpochs).set({ resetDetectedAt: null });
    expect([r.status, r.body.networkReset]).toEqual([503, true]);
  });
});
