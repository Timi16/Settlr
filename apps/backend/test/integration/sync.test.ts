import { and, eq, sql } from 'drizzle-orm';
import fc from 'fast-check';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ingestErrors, networkEpochs, orders, receivingAccounts, transactions, transfers, verificationResults, type Merchant, type Order, type ReceivingAccount } from '../../src/database/schema.js';
import { ChainUnavailable } from '../../src/chain/types.js';
import { formatAmount } from '../../src/engine/money.js';
import { NetworkReset } from '../../src/sync/epoch.service.js';
import { newAddress, payment, text } from '../support/fake-chain.js';
import { world, type World } from '../support/world.js';

let w: World;
let m: Merchant;
let a: ReceivingAccount;
const payer = newAddress();
const issuer = newAddress();

beforeAll(async () => { w = await world(); });
afterAll(() => w.close());
beforeEach(async () => {
  w.chain.pageLimit = undefined;
  w.chain.pageDelay = undefined;
  m = await w.merchant();
  a = await w.account(m.id);
});

const sync = (account = a) => w.sync.syncAccount(account.id);
const status = async (o: Order) => (await w.orderNow(o.id)).status;
const send = (o: Order, amount = formatAmount(o.amount), asset = o.assetKey) =>
  w.chain.close(payment(payer, a.address, amount, asset), text(o.reference));

describe('matching', () => {
  it('marks an exact payment Paid and keeps its hash', async () => {
    const o = await w.order(a);
    const hash = send(o);
    await sync();
    const now = await w.orderNow(o.id);
    expect(now.status).toBe('paid');
    const [t] = await w.transfersOf(a.id);
    expect(t).toMatchObject({ id: now.paidTransferId, txHash: hash, outcome: 'verified', matchMethod: 'exact', orderId: o.id });
    const [v] = await w.db.select().from(verificationResults).where(eq(verificationResults.transferId, t!.id));
    expect(v!.checks.every((c) => c.result === 'pass')).toBe(true);
  });

  it('reads a padded, lower-case reference', async () => {
    const o = await w.order(a);
    w.chain.close(payment(payer, a.address, '10'), text(` ${o.reference.toLowerCase()} `));
    await sync();
    expect((await w.transfersOf(a.id))[0]).toMatchObject({ outcome: 'verified', matchMethod: 'normalized' });
  });

  it.each([
    ['underpaid', '9.9999999', 'XLM'],
    ['overpaid', '10.0000001', 'XLM'],
    ['wrong_asset', '10', `USDC:${issuer}`],
  ])('%s goes to review', async (outcome, amount, asset) => {
    const o = await w.order(a);
    send(o, amount, asset);
    await sync();
    expect(await w.outcomes(a.id)).toEqual([outcome]);
    expect(await status(o)).toBe('needs_review');
  });

  it('a look-alike asset is wrong_asset', async () => {
    const o = await w.order(a, '10', `USDC:${issuer}`);
    send(o, '10', `USDC:${newAddress()}`);
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['wrong_asset']);
  });

  it('a failed payment changes nothing, even for the exact amount', async () => {
    const o = await w.order(a);
    w.chain.close(payment(payer, a.address, '10'), text(o.reference), { successful: false });
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['failed']);
    expect(await status(o)).toBe('pending');
    send(o);
    await sync();
    expect(await status(o)).toBe('paid');
  });

  it.each([
    ['no memo', { type: 'none' as const }],
    ['unknown reference', text('STL-000000000')],
    ['other text', text('invoice 7')],
    ['numeric memo', { type: 'id' as const, value: '7' }],
  ])('%s is unmatched and the order stays pending', async (_, memo) => {
    const o = await w.order(a);
    w.chain.close(payment(payer, a.address, '10'), memo);
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['unmatched']);
    expect(await status(o)).toBe('pending');
  });

  it('a reference inside a hash memo does not match', async () => {
    const o = await w.order(a);
    w.chain.close(payment(payer, a.address, '10'), { type: 'hash', value: o.reference });
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['unmatched']);
  });

  it("another merchant's reference reveals nothing", async () => {
    const otherAccount = await w.account((await w.merchant()).id);
    const theirs = await w.order(otherAccount);
    w.chain.close(payment(payer, a.address, '10'), text(theirs.reference));
    await sync();
    expect((await w.transfersOf(a.id))[0]).toMatchObject({ outcome: 'unmatched', orderId: null });
    expect(await status(theirs)).toBe('pending');
  });

  it('the wrong account of the same merchant goes to review', async () => {
    const b = await w.account(m.id);
    const o = await w.order(a);
    w.chain.close(payment(payer, b.address, '10'), text(o.reference));
    await sync(b);
    expect(await w.outcomes(b.id)).toEqual(['wrong_account']);
    expect(await status(o)).toBe('needs_review');
  });

  it('a second payment keeps the order Paid and is flagged', async () => {
    const o = await w.order(a);
    send(o);
    send(o);
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['verified', 'duplicate_payment']);
    expect(await status(o)).toBe('paid');
  });

  it('top-ups never add up to Paid', async () => {
    const o = await w.order(a);
    send(o, '6');
    send(o, '4');
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['underpaid', 'underpaid']);
    expect(await status(o)).toBe('needs_review');
    send(o);
    await sync();
    expect(await status(o)).toBe('paid');
  });

  it('two payments in one transaction are never guessed at', async () => {
    const o = await w.order(a);
    w.chain.close([payment(payer, a.address, '5'), payment(payer, a.address, '5')], text(o.reference));
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['multiple_transfers', 'multiple_transfers']);
  });

  it('outgoing operations beside one payment do not matter', async () => {
    const o = await w.order(a);
    w.chain.close([payment(payer, newAddress(), '3'), payment(payer, a.address, '10'), payment(a.address, payer, '1')], text(o.reference));
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['verified']);
  });

  it('one transaction can pay two merchants', async () => {
    const b = await w.account((await w.merchant()).id);
    const o = await w.order(a);
    w.chain.close([payment(payer, a.address, '10'), payment(payer, b.address, '10')], text(o.reference));
    await sync();
    await sync(b);
    expect(await w.outcomes(a.id)).toEqual(['verified']);
    expect(await w.outcomes(b.id)).toEqual(['unmatched']);
  });

  it('a split transaction is judged whole, even across pages', async () => {
    const o = await w.order(a);
    w.chain.close([payment(payer, a.address, '10'), payment(payer, a.address, '10')], text(o.reference));
    w.chain.pageLimit = 1;
    for (let i = 0; i < 3; i++) await sync();
    expect(await w.outcomes(a.id)).toEqual(['multiple_transfers', 'multiple_transfers']);
    expect(await status(o)).toBe('needs_review');
  });

  it('contract, merge and create-account credits are recorded but never verify', async () => {
    const o = await w.order(a);
    w.chain.close({ type: 'invoke_host_function', asset_balance_changes: [{ type: 'transfer', asset_type: 'native', from: payer, to: a.address, amount: '10.0000000' }] }, text(o.reference));
    w.chain.close({ type: 'account_merge', account: payer, into: a.address }, text(o.reference));
    w.chain.merges.set(w.chain.lastOperationId(), '10.0000000');
    w.chain.close({ type: 'create_account', funder: payer, account: a.address, starting_balance: '10.0000000' }, text(o.reference));
    await sync();
    const list = await w.transfersOf(a.id);
    expect(list.map((t) => [t.outcome, t.amount])).toEqual(Array(3).fill(['unsupported_type', 100_000_000n]));
    expect(await status(o)).toBe('needs_review');
  });

  it('respects when an order was cancelled, by ledger time', async () => {
    const early = await w.order(a);
    const late = await w.order(a);
    const hash = send(early);
    await w.db.update(orders).set({ cancelledAt: new Date(w.chain.now + 1), status: 'cancelled' }).where(eq(orders.id, early.id));
    await w.db.update(orders).set({ cancelledAt: new Date(w.chain.now + 1), status: 'cancelled' }).where(eq(orders.id, late.id));
    send(late);
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['verified', 'order_cancelled']);
    expect(hash).toBeTruthy();
    expect(await status(early)).toBe('paid');
    expect(await status(late)).toBe('cancelled');
  });

  it('new money reopens a closed review', async () => {
    const o = await w.order(a);
    send(o, '6');
    await sync();
    await w.db.update(orders).set({ closedAt: new Date() }).where(eq(orders.id, o.id));
    send(o, '1');
    await sync();
    expect((await w.orderNow(o.id)).closedAt).toBeNull();
  });
});

describe('counting once', () => {
  it('replaying the whole feed adds nothing', async () => {
    const o = await w.order(a);
    send(o);
    send(o, '3');
    w.chain.close([payment(payer, a.address, '1'), payment(payer, a.address, '2')]);
    await sync();
    const before = await w.transfersOf(a.id);
    const order = await w.orderNow(o.id);
    for (let i = 0; i < 3; i++) {
      await w.db.update(receivingAccounts).set({ cursor: '0' }).where(eq(receivingAccounts.id, a.id));
      expect(await sync()).toEqual({ status: 'ok', recorded: 0 });
    }
    expect(await w.transfersOf(a.id)).toEqual(before);
    expect(await w.orderNow(o.id)).toEqual(order);
  });

  it('twenty syncs at once record each payment once', async () => {
    const list = await Promise.all(Array.from({ length: 5 }, () => w.order(a)));
    list.forEach((o) => send(o));
    const results = await Promise.all(Array.from({ length: 20 }, () => sync()));
    expect(results.reduce((n, r) => n + r.recorded, 0)).toBe(5);
    expect(results.filter((r) => r.status === 'stale').length).toBeGreaterThan(0);
    expect(await w.outcomes(a.id)).toEqual(Array(5).fill('verified'));
  });

  it('two accounts touching one order at once do not deadlock', async () => {
    const b = await w.account(m.id);
    for (let round = 0; round < 10; round++) {
      const [x, y] = [await w.order(a), await w.order(b)];
      for (const [acct, o] of [[a, x], [a, y], [b, y], [b, x]] as const) w.chain.close(payment(payer, acct.address, '10'), text(o.reference));
      await Promise.all([sync(a), sync(b)]);
      expect([await status(x), await status(y)]).toEqual(['paid', 'paid']);
    }
  });

  it('a crash between writing and committing leaves nothing behind, and the retry is clean', async () => {
    const o = await w.order(a);
    send(o);
    await w.pool.query(`create function boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$`);
    await w.pool.query(`create trigger boom before update of cursor on receiving_accounts for each row when (old.cursor is distinct from new.cursor) execute function boom()`);
    await expect(sync()).rejects.toThrow();
    expect(await w.transfersOf(a.id)).toEqual([]);
    expect(await status(o)).toBe('pending');
    await w.pool.query('drop trigger boom on receiving_accounts');
    await sync();
    expect(await status(o)).toBe('paid');
  });

  it('starts from now, not from history', async () => {
    const address = newAddress();
    w.chain.close(payment(payer, address, '1'));
    const fresh = await w.account(m.id, address);
    w.chain.close(payment(payer, address, '2'));
    await sync(fresh);
    expect((await w.transfersOf(fresh.id)).map((t) => t.amount)).toEqual([20_000_000n]);
  });

  it('an archived account is not read', async () => {
    await w.db.update(receivingAccounts).set({ archivedAt: new Date() }).where(eq(receivingAccounts.id, a.id));
    expect(await sync()).toEqual({ status: 'inactive', recorded: 0 });
  });
});

describe('hostile and broken input', () => {
  it('a NUL memo does not stop the account', async () => {
    const o = await w.order(a);
    w.chain.close(payment(payer, a.address, '1'), { type: 'text', bytes: Buffer.from([0, 65]) });
    w.chain.close(payment(payer, a.address, '1'), { type: 'text', bytes: Buffer.from([0xff, 0xfe]) });
    send(o);
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['unmatched', 'unmatched', 'verified']);
    const [row] = await w.db.select().from(transactions).innerJoin(transfers, eq(transfers.txHash, transactions.hash)).where(eq(transfers.receivingAccountId, a.id)).orderBy(transfers.opId);
    expect(row!.transactions).toMatchObject({ memo: null, memoBytes: 'AEE=' });
  });

  it('an unreadable record is kept aside and later ones still count', async () => {
    const o = await w.order(a);
    w.chain.close({ type: 'brand_new_type', to: a.address });
    w.chain.close(payment(payer, a.address, '-1.0000000'), { type: 'none' }, { successful: false });
    send(o);
    await sync();
    expect(await status(o)).toBe('paid');
    expect(await w.db.select().from(ingestErrors).where(eq(ingestErrors.receivingAccountId, a.id))).toHaveLength(2);
  });

  it('an unreadable record beside a payment stops it verifying', async () => {
    const o = await w.order(a);
    w.chain.close([payment(payer, a.address, '10'), { type: 'brand_new_type', to: a.address }], text(o.reference));
    await sync();
    expect(await w.outcomes(a.id)).toEqual(['multiple_transfers']);
  });

  it('an outage loses nothing', async () => {
    const o = await w.order(a);
    send(o);
    w.chain.down = true;
    await expect(sync()).rejects.toThrow('down');
    w.chain.down = false;
    expect((await w.db.select().from(receivingAccounts).where(eq(receivingAccounts.id, a.id)))[0]!.lastError).toBe('down');
    await sync();
    expect(await status(o)).toBe('paid');
  });
});

it('an outage halfway through a record retries it instead of setting it aside', async () => {
  w.chain.close({ type: 'account_merge', account: payer, into: a.address });
  w.chain.merges.set(w.chain.lastOperationId(), '4.0000000');
  const real = w.chain.mergeAmount;
  w.chain.mergeAmount = async () => { throw new ChainUnavailable('cut off'); };
  await expect(sync()).rejects.toThrow('cut off');
  w.chain.mergeAmount = real;
  expect(await w.db.select().from(ingestErrors).where(eq(ingestErrors.receivingAccountId, a.id))).toEqual([]);
  await sync();
  expect((await w.transfersOf(a.id)).map((t) => t.amount)).toEqual([40_000_000n]);
});

describe('any history', () => {
  it('pages, repeats and concurrency never change the result, and money always adds up', async () => {
    const step = fc.record({
      kind: fc.constantFrom('exact', 'under', 'over', 'asset', 'nomemo', 'failed', 'twice'),
      order: fc.nat(2),
      syncAfter: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 12 }), fc.integer({ min: 1, max: 4 }), async (steps, pageLimit) => {
        const account = await w.account(m.id);
        const list = [await w.order(account), await w.order(account), await w.order(account)];
        w.chain.pageLimit = pageLimit;
        const first = new Set<number>();
        let received = 0n;
        for (const s of steps) {
          const ref = text(list[s.order]!.reference);
          const go = (amount: string, memo = ref, asset = 'XLM', successful = true, times = 1) => {
            w.chain.close(Array.from({ length: times }, () => payment(payer, account.address, amount, asset)), memo, { successful });
            if (successful && asset === 'XLM') received += BigInt(amount) * 10_000_000n * BigInt(times);
          };
          if (s.kind === 'exact') { go('10'); first.add(s.order); }
          if (s.kind === 'under') go('9');
          if (s.kind === 'over') go('11');
          if (s.kind === 'asset') go('10', ref, `USDC:${issuer}`);
          if (s.kind === 'nomemo') go('10', { type: 'none' } as never);
          if (s.kind === 'failed') go('10', ref, 'XLM', false);
          if (s.kind === 'twice') go('10', ref, 'XLM', true, 2);
          if (s.syncAfter) await Promise.all([sync(account), sync(account)]);
        }
        let last = '';
        for (let i = 0; i < 60; i++) {
          await sync(account);
          const { cursor } = (await w.db.select().from(receivingAccounts).where(eq(receivingAccounts.id, account.id)))[0]!;
          if (cursor === last) break;
          last = cursor;
        }
        const paid = await Promise.all(list.map((o) => status(o)));
        paid.forEach((s, i) => expect(s === 'paid').toBe(first.has(i)));
        const [sum] = await w.db
          .select({ n: sql<string>`coalesce(sum(${transfers.amount}), 0)::text` })
          .from(transfers)
          .where(and(eq(transfers.receivingAccountId, account.id), eq(transfers.txSuccessful, true), eq(transfers.assetKey, 'XLM')));
        expect(BigInt(sum!.n)).toBe(received);
      }),
      { numRuns: 25 },
    );
  }, 120_000);
});

describe('Testnet resets', () => {
  let r: World;
  beforeEach(async () => { r = await world(); });
  const fresh = async () => {
    const acct = await r.account((await r.merchant()).id);
    return { acct, again: () => r.services().sync.syncAccount(acct.id) };
  };

  it('stops instead of reading an empty feed as quiet', async () => {
    const { acct, again } = await fresh();
    await r.order(acct);
    r.chain.reset();
    await expect(again()).rejects.toBeInstanceOf(NetworkReset);
    await expect(again()).rejects.toBeInstanceOf(NetworkReset);
    expect((await r.db.select().from(networkEpochs))[0]!.resetDetectedAt).not.toBeNull();
    await r.close();
  });

  it('is noticed even after the new network passes the old height', async () => {
    const { again } = await fresh();
    r.chain.reset();
    r.chain.ledger = 50_000;
    await expect(again()).rejects.toBeInstanceOf(NetworkReset);
    await r.close();
  });

  it('a lagging node is not a reset', async () => {
    const { again } = await fresh();
    r.chain.ledger -= 5;
    expect((await again()).status).toBe('ok');
    await r.close();
  });

  it('trimmed history is not a reset', async () => {
    const { again } = await fresh();
    r.chain.ledger += 100_000;
    r.chain.elder = 90_000;
    expect((await again()).status).toBe('ok');
    await r.close();
  });

  it('a new epoch starts clean: the same operation ids are new payments, old references do not match', async () => {
    const { acct } = await fresh();
    const old = await r.order(acct);
    const paid = await r.order(acct);
    r.chain.close(payment(payer, acct.address, '10'), text(paid.reference));
    await r.services().sync.syncAccount(acct.id);
    const opId = (await r.transfersOf(acct.id))[0]!.opId;
    r.chain.reset();
    const { epochs, sync } = r.services();
    await epochs.startNew();
    const now = await r.account(acct.merchantId, acct.address, (await epochs.current()).id);
    r.chain.ledger = 1000;
    r.chain.close(payment(payer, acct.address, '10'), text(old.reference));
    await sync.syncAccount(now.id);
    const [t] = await r.transfersOf(now.id);
    expect(t).toMatchObject({ opId, outcome: 'unmatched' });
    expect((await r.orderNow(old.id)).status).toBe('pending');
    expect((await r.orderNow(paid.id)).status).toBe('paid');
    expect(await sync.syncAccount(acct.id)).toMatchObject({ status: 'inactive' });
    await r.close();
  });

  it('refuses any other network', async () => {
    const { again } = await fresh();
    r.chain.passphrase = 'Public Global Stellar Network ; September 2015';
    await expect(again()).rejects.toThrow('not Stellar Testnet');
    await r.close();
  });
});
