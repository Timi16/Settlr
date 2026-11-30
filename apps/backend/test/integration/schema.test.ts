import { randomUUID as uuid } from 'node:crypto';
import { getTableColumns, is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../src/database/schema.js';
import { migrate } from '../../src/database/migrate.js';
import { freshDatabase, type TestDatabase } from '../support/database.js';

const G = 'G' + 'A'.repeat(55);
const G2 = 'G' + 'B'.repeat(55);
const ok = 'a'.repeat(64);
const bad = 'b'.repeat(64);
let d: TestDatabase;
let n = 0;
const m = uuid(), m2 = uuid(), ra = uuid(), ra2 = uuid();
let paid: string, unpaid: string, paying: string, under: string;

const q = (sql: string, args: unknown[] = []) => d.pool.query(sql, args);
const account = (id: string, merchant: string, address: string) =>
  q(`insert into receiving_accounts(id,merchant_id,epoch_id,address,label,cursor) values($1,$2,1,$3,'l','0')`, [id, merchant, address]);
async function order(merchant = m, reference?: string, publicId?: string) {
  const id = uuid();
  const serial = String(++n).padStart(2, '0');
  await q(
    `insert into orders(id,public_id,reference,pay_token,merchant_id,receiving_account_id,receiving_address,asset_key,amount_stroops) values($1,$2,$3,$4,$5,$6,$7,'XLM',100)`,
    [id, publicId ?? `ORD-00000000${serial}`, reference ?? `STL-0000000${serial}`, uuid(), merchant, ra, G],
  );
  return id;
}
async function transfer(hash: string, op: number, success: boolean, orderId: string | null, outcome: string, o: { amount?: number; asset?: string; account?: string } = {}) {
  const id = uuid();
  await q(
    `insert into transfers(id,tx_hash,op_index,op_id,tx_successful,receiving_account_id,op_type,asset_key,amount_stroops,order_id,outcome,match_method,raw) values($1,$2,$3,1,$4,$5,'payment',$6,$7,$8,$9,'exact','{}')`,
    [id, hash, op, success, o.account ?? ra, o.asset ?? 'XLM', o.amount ?? 100, orderId, outcome],
  );
  return id;
}
const pay = (o: string, t: string | null, outcome: string | null = 'verified') =>
  q(`update orders set status='paid', paid_transfer_id=$2, paid_outcome=$3 where id=$1`, [o, t, outcome]);
const tx = (hash: string, success: boolean) =>
  q(`insert into transactions(hash,epoch_id,ledger,closed_at,successful,source_account,operation_count,memo_type,result_xdr,raw) values($1,1,1,now(),$2,'G',1,'text','x','{}')`, [hash, success]);
/** Each refusal must come from the rule under test, not from some other mistake in the statement. */
const refused = (work: () => Promise<unknown>, rule: RegExp) =>
  expect(work()).rejects.toSatisfy((e: { constraint?: string; message: string }) => rule.test(`${e.constraint} ${e.message}`), String(rule));

beforeAll(async () => {
  d = await freshDatabase();
  await q(`insert into auth_users(id,name,email) values('u','u','u@x'),('v','v','v@x')`);
  await q(`insert into merchants(id,user_id,business_name) values($1,'u','x'),($2,'v','y')`, [m, m2]);
  await q(`insert into network_epochs(network,check_ledger,check_ledger_hash,last_ledger) values('testnet',1,'h',1)`);
  await account(ra, m, G);
  await account(ra2, m, G2);
  paid = await order();
  unpaid = await order();
  await tx(ok, true);
  await tx(bad, false);
  paying = await transfer(ok, 1, true, paid, 'verified');
  under = await transfer(ok, 2, true, unpaid, 'underpaid');
  await pay(paid, paying);
});
afterAll(() => d.close());

describe('an order cannot be Paid', () => {
  it('without a transfer', () => refused(() => q(`update orders set status='paid' where id=$1`, [unpaid]), /orders_check/));
  it('by an underpaid transfer', () => refused(() => pay(unpaid, under), /paid_by_exact/));
  it('by claiming another outcome', () => refused(() => pay(unpaid, under, 'underpaid'), /paid_outcome_check/));
  it('by leaving the outcome empty', () => refused(() => pay(unpaid, under, null), /orders_check/));
  it("by another order's transfer", () => refused(() => pay(unpaid, paying), /paid_by_exact|paid_transfer_id_key/));
  it.each([
    ['wrong amount', { amount: 99 }, 10],
    ['wrong asset', { asset: `USDC:${G}` }, 11],
    ['wrong account', { account: ra2 }, 12],
  ])('by a transfer mislabelled verified: %s', async (_, o, op) => {
    const target = await order();
    const t = await transfer(ok, op, true, target, 'verified', o);
    await refused(() => pay(target, t), /paid_by_exact/);
  });
});

describe('transfers', () => {
  it('failed cannot be verified', () => refused(() => transfer(bad, 1, false, unpaid, 'verified'), /transfers_check/));
  it('failed cannot claim success', () => refused(() => transfer(bad, 1, true, unpaid, 'underpaid'), /transfers_tx_hash/));
  it('cannot repeat', () => refused(() => transfer(ok, 1, true, unpaid, 'underpaid'), /tx_hash_op_index_sub_index/));
  it('cannot verify one order twice', () => refused(() => transfer(ok, 3, true, paid, 'verified'), /one_verified_per_order/));
  it('cannot verify without an order', () => refused(() => transfer(ok, 3, true, null, 'verified'), /transfers_check/));
  it('keep their verdict', () => refused(() => q(`update transfers set outcome='overpaid' where id=$1`, [under]), /facts are fixed/));
  it('keep their amount', () => refused(() => q(`update transfers set amount_stroops=1 where id=$1`, [under]), /facts are fixed/));
  it('cannot be deleted once they paid an order', () => refused(() => q('delete from transfers where id=$1', [paying]), /paid_by_exact/));
  it('cannot be dismissed when verified', () => refused(() => q('update transfers set dismissed_at=now() where id=$1', [paying]), /transfers_check/));
});

describe('orders', () => {
  it.each(['amount_stroops=1', `asset_key='USDC:${G}'`, `reference='STL-ZZZZZZZZZ'`, `receiving_address='${G2}'`])('keep their terms: %s', (set) =>
    refused(() => q(`update orders set ${set} where id=$1`, [unpaid]), /terms are fixed/));
  it('have unique references', () => refused(() => order(m, 'STL-000000001'), /orders_reference_key/));
  it('have unique order IDs', () => refused(() => order(m, undefined, 'ORD-0000000001'), /orders_public_id_key/));
  it("cannot use another merchant's account", () => refused(() => order(m2), /orders_receiving_account_id/));
});

describe('accounts and network', () => {
  it.each(['S', 'M', 'C'])('refuse %s addresses', (p) => refused(() => account(uuid(), m, p + 'A'.repeat(55)), /address_check/));
  it('have one owner at a time', () => refused(() => account(uuid(), m2, G), /one_owner_per_address/));
  it('are Testnet only', () => refused(() => q(`insert into network_epochs(network,check_ledger,check_ledger_hash,last_ledger,ended_at) values('public',1,'h',1,now())`), /network_check/));
  it('have one open epoch', () => refused(() => q(`insert into network_epochs(network,check_ledger,check_ledger_hash,last_ledger) values('testnet',1,'h',1)`), /one_open_epoch/));
});

describe('records', () => {
  it('transactions are append-only', async () => {
    await refused(() => q('update transactions set successful=false where hash=$1', [ok]), /append-only/);
    await refused(() => q('delete from transactions where hash=$1', [bad]), /append-only/);
  });
  it('verification results are append-only', async () => {
    await q(`insert into verification_results(transfer_id,engine_version,outcome,checks) values($1,'1','verified','[]')`, [paying]);
    await refused(() => q(`update verification_results set outcome='failed'`), /append-only/);
    await refused(() => q('delete from verification_results'), /append-only/);
  });
  it('resolutions are append-only', async () => {
    await q(`insert into resolutions(merchant_id,order_id,action,note,actor) values($1,$2,'reopened','n','a')`, [m, unpaid]);
    await refused(() => q(`update resolutions set note='x'`), /append-only/);
  });
});

it('migrating again changes nothing', async () => expect(await migrate(d.url)).toEqual([]));

it('the Drizzle schema matches the database', async () => {
  const { rows } = await q(`select table_name, column_name, is_nullable from information_schema.columns where table_schema='public'`);
  const actual = new Map<string, string[]>();
  for (const r of rows) (actual.get(r.table_name) ?? actual.set(r.table_name, []).get(r.table_name)!).push(`${r.column_name}:${r.is_nullable === 'NO'}`);
  const tables = Object.values(schema).filter((t) => is(t, PgTable)) as PgTable[];
  expect(tables).toHaveLength(13);
  for (const table of tables) {
    const expected = Object.values(getTableColumns(table)).map((c) => `${c.name}:${c.notNull}`);
    expect(actual.get(getTableConfig(table).name)?.sort(), getTableConfig(table).name).toEqual(expected.sort());
  }
});
