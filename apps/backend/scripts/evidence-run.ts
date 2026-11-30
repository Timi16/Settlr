/**
 * Plays every scenario in docs/TESTING.md against a running API and worker, on real Testnet,
 * then checks each hash against Horizon and Stellar RPC and writes docs/EVIDENCE.md.
 *
 *   API_URL=http://localhost:4000 APP_URL=http://localhost:3000 pnpm evidence:run
 *
 * Wallet keys are Testnet-only and written to evidence/wallets.secret.json, which git ignores.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Asset, BASE_FEE, Keypair, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { API, fundWallet, getJson, horizon, HORIZON, keyOf, payOp, settle, signUp, sleep, steady, submit, type Any, type Client } from './testnet.js';

const RPC = 'https://soroban-testnet.stellar.org';
const EXPLORER = 'https://stellar.expert/explorer/testnet/tx/';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const WAIT_MS = 900_000;
const log = (...a: unknown[]) => console.log(...a);

// ---- Wallets ----
const names = ['M1', 'M1b', 'M2', 'P1', 'P2', 'P3', 'I'] as const;
const w = Object.fromEntries(names.map((n) => [n, Keypair.random()])) as Record<(typeof names)[number], Keypair>;
const SUSD = new Asset('SUSD', w.I.publicKey());
const FAKE = new Asset('USDC', w.I.publicKey());

// ---- Scenarios ----
type Row = { id: string; what: string; hash: string; outcome: string; expectOutcome: string; order: string; status: string; expectStatus: string; seconds: number; checks: string };
const rows: Row[] = [];

async function transferOf(client: Client, hash: string): Promise<{ list: Any[]; seconds: number }> {
  const started = Date.now();
  while (Date.now() - started < WAIT_MS) {
    const { items } = await client.get(`/transactions?q=${hash}`);
    if (items.length) return { list: items, seconds: Math.round((Date.now() - started) / 1000) };
    await sleep(2000);
  }
  throw new Error(`The worker did not record ${hash}`);
}

async function scenario(
  id: string, what: string, client: Client, order: Any,
  send: () => Promise<string>, expectOutcome: string, expectStatus: string,
) {
  const hash = await send();
  const { list, seconds } = await transferOf(client, hash);
  const outcome = [...new Set(list.map((t) => t.outcome))].join(',');
  const now = await client.get(`/orders/${order.id}`);
  const checks = await independent(hash, list[0]);
  rows.push({ id, what, hash, outcome, expectOutcome, order: order.id, status: now.status, expectStatus, seconds, checks });
  log(`${outcome === expectOutcome && now.status === expectStatus ? 'ok  ' : 'FAIL'} ${id} ${what}: ${outcome}, ${now.status} (${seconds}s) ${checks}`);
  return list[0];
}

/** The same transaction, asked of two services Settlr does not control. */
async function independent(hash: string, seen: Any): Promise<string> {
  const h: Any = await getJson(`${HORIZON}/transactions/${hash}`);
  const r: Any = await getJson(RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: { hash } }),
  });
  await writeFile(`${ROOT}evidence/${hash}.json`, JSON.stringify({ horizon: h, rpc: r.result, settlr: seen }, null, 2));
  const horizonOk = h.successful === seen.successful;
  const rpcOk = r.result?.status === (seen.successful ? 'SUCCESS' : 'FAILED');
  return `Horizon ${horizonOk ? 'agrees' : 'DISAGREES'}, RPC ${rpcOk ? 'agrees' : `DISAGREES (${r.result?.status})`}`;
}

await mkdir(`${ROOT}evidence`, { recursive: true });
await writeFile(`${ROOT}evidence/wallets.secret.json`, JSON.stringify(Object.fromEntries(names.map((n) => [n, { public: w[n].publicKey(), secret: w[n].secret() }])), null, 2));

log('Funding wallets…');
for (const n of names) await fundWallet(w[n].publicKey());
for (const n of ['M1', 'M1b', 'M2', 'P1', 'P2', 'P3'] as const) {
  await submit(w[n], [SUSD, FAKE].map((asset) => Operation.changeTrust({ asset })));
}
await submit(w.I, (['P1', 'P2', 'P3'] as const).flatMap((n) => [payOp(w[n], '1000', SUSD), payOp(w[n], '1000', FAKE)]));
// Liquidity for the path payment: the issuer sells SUSD for XLM, one for one.
await submit(w.I, [Operation.manageSellOffer({ selling: SUSD, buying: Asset.native(), amount: '1000', price: '1' })]);

log('Creating merchants and accounts…');
const shop = await signUp('Evidence Shop One');
const shop2 = await signUp('Evidence Shop Two');
const m1 = await shop.post('/accounts', { address: w.M1.publicKey(), label: 'Main till' });
const m1b = await shop.post('/accounts', { address: w.M1b.publicKey(), label: 'Second till' });
const m2 = await shop2.post('/accounts', { address: w.M2.publicKey(), label: 'Main till' });
const order = (c: Client, account: Any, amount: string, asset = Asset.native()) =>
  c.post('/orders', { accountId: account.id, assetKey: keyOf(asset), amount, label: 'Evidence' });
const ref = (o: Any) => Memo.text(o.reference);

const e1 = await order(shop, m1, '10');
await scenario('E1', 'Exact XLM', shop, e1, () => submit(w.P1, [payOp(w.M1, '10')], ref(e1)), 'verified', 'paid');
const e2 = await order(shop, m1, '25.5', SUSD);
await scenario('E2', 'Exact issued asset', shop, e2, () => submit(w.P2, [payOp(w.M1, '25.5', SUSD)], ref(e2)), 'verified', 'paid');
const e3 = await order(shop2, m2, '7.25');
await scenario('E3', 'Exact, second merchant', shop2, e3, () => submit(w.P3, [payOp(w.M2, '7.25')], ref(e3)), 'verified', 'paid');
const e4 = await order(shop, m1, '5', SUSD);
await scenario('E4', 'Path payment: pays XLM, merchant gets exact SUSD', shop, e4, () =>
  submit(w.P2, [Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: '20', destination: w.M1.publicKey(), destAsset: SUSD, destAmount: '5', path: [] })], ref(e4)), 'verified', 'paid');
const e5 = await order(shop, m1, '10');
await scenario('E5', 'Underpaid by one stroop', shop, e5, () => submit(w.P1, [payOp(w.M1, '9.9999999')], ref(e5)), 'underpaid', 'needs_review');
const e6 = await order(shop, m1, '10');
await scenario('E6', 'Overpaid', shop, e6, () => submit(w.P2, [payOp(w.M1, '12')], ref(e6)), 'overpaid', 'needs_review');
const e7 = await order(shop, m1, '10', SUSD);
await scenario('E7', 'Look-alike USDC from another issuer', shop, e7, () => submit(w.P3, [payOp(w.M1, '10', FAKE)], ref(e7)), 'wrong_asset', 'needs_review');
const e8 = await order(shop, m1, '11');
await scenario('E8', 'No memo', shop, e8, () => submit(w.P1, [payOp(w.M1, '11')]), 'unmatched', 'pending');
const e9 = await order(shop, m1, '13');
await scenario('E9', 'Unknown reference', shop, e9, () => submit(w.P3, [payOp(w.M1, '13')], Memo.text('STL-000000000')), 'unmatched', 'pending');
const e10 = await order(shop, m1, '5000', SUSD);
await scenario('E10', 'Failed in a ledger (underfunded), exact amount and reference', shop, e10, () => submit(w.P3, [payOp(w.M1, '5000', SUSD)], ref(e10)), 'failed', 'pending');
await scenario('E11', "Pays E1's order a second time", shop, e1, () => submit(w.P1, [payOp(w.M1, '10')], ref(e1)), 'duplicate_payment', 'paid');
const e12 = await order(shop, m1, '8');
await scenario('E12', 'Two payments in one transaction', shop, e12, () => submit(w.P2, [payOp(w.M1, '8'), payOp(w.M1, '8')], ref(e12)), 'multiple_transfers', 'needs_review');
const e13 = await order(shop, m1, '9');
await scenario('E13', "Sent to the merchant's other account", shop, e13, () => submit(w.P1, [payOp(w.M1b, '9')], ref(e13)), 'wrong_account', 'needs_review');
const e15 = await order(shop, m1, '14');
await scenario('E15a', 'Underpaid first', shop, e15, () => submit(w.P2, [payOp(w.M1, '4')], ref(e15)), 'underpaid', 'needs_review');
await scenario('E15b', 'then paid exactly', shop, e15, () => submit(w.P2, [payOp(w.M1, '14')], ref(e15)), 'verified', 'paid');
const e16 = await order(shop, m1, '15');
await scenario('E16', 'Reference inside a hash memo', shop, e16, () =>
  submit(w.P3, [payOp(w.M1, '15')], Memo.hash(Buffer.alloc(32, e16.reference))), 'unmatched', 'pending');
const e17 = await order(shop, m1, '16');
await scenario('E17', 'Fee-sponsored payment', shop, e17, async () => {
  const account = await steady(() => horizon.loadAccount(w.P1.publicKey()));
  const inner = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(payOp(w.M1, '16')).addMemo(ref(e17)).setTimeout(120).build();
  inner.sign(w.P1);
  const bump = TransactionBuilder.buildFeeBumpTransaction(w.P3, String(Number(BASE_FEE) * 100), inner, Networks.TESTNET);
  bump.sign(w.P3);
  return settle(bump);
}, 'verified', 'paid');

// Reconciliation, and merchants cannot see each other.
const report = await shop.get('/reports/reconciliation');
const seenByTwo = (await shop2.get('/transactions')).total;
log('Reconciliation balanced:', report.balanced, '| second merchant sees', seenByTwo, 'transaction(s)');

// Money in, according to Horizon's balances, against what Settlr recorded.
const balances: string[] = [];
for (const name of ['M1'] as const) {
  const onLedger = (await steady(() => horizon.loadAccount(w[name].publicKey()))).balances as Any[];
  for (const asset of [SUSD, FAKE]) {
    const b = onLedger.find((x) => x.asset_code === asset.getCode() && x.asset_issuer === asset.getIssuer())?.balance ?? '0.0000000';
    const s = report.assets.find((x: Any) => x.assetKey === keyOf(asset))?.received ?? '0.0000000';
    balances.push(`${name} ${asset.getCode()}: ledger balance ${b}, Settlr received ${s} — ${b === s ? 'equal' : 'DIFFERENT'}`);
  }
}
balances.forEach((b) => log(b));

const passed = rows.filter((r) => r.outcome === r.expectOutcome && r.status === r.expectStatus && !r.checks.includes('DISAGREES'));
const ok = passed.length === rows.length && report.balanced && balances.every((b) => b.endsWith('equal')) && seenByTwo === 1;
await writeFile(
  `${ROOT}docs/EVIDENCE.md`,
  `# Testnet evidence

Generated ${new Date().toISOString()} by \`pnpm evidence:run\` against ${API.includes('localhost') || API.includes('127.0.0.1') ? 'a local API and worker' : API}, on live Stellar Testnet. Result: **${passed.length} of ${rows.length} scenarios as expected**.

Every hash was also fetched from Horizon and from Stellar RPC, and both agreed with Settlr on success or failure unless noted. Raw responses are in [evidence/](../evidence/). Explorer links stop working after the next Testnet reset.

| # | Scenario | Transfer outcome | Order status | Transaction | Seconds to record |
|---|---|---|---|---|---|
${rows.map((r) => `| ${r.id} | ${r.what} | \`${r.outcome}\`${r.outcome === r.expectOutcome ? '' : ` (expected ${r.expectOutcome})`} | ${r.status}${r.status === r.expectStatus ? '' : ` (expected ${r.expectStatus})`} | [${r.hash.slice(0, 10)}…](${EXPLORER}${r.hash}) | ${r.seconds} |`).join('\n')}

E14 (replaying the feed adds nothing) has no transaction of its own. It is proven by the automated tests.

## Reconciliation

Buckets equal received, and verified equals paid orders: **${report.balanced ? 'yes' : 'NO'}**.

| Asset | Received | Verified | Buckets |
|---|---|---|---|
${report.assets.map((a: Any) => `| ${a.assetKey.split(':')[0]} | ${a.received} | ${a.verified} | ${a.buckets.map((b: Any) => `${b.outcome} ${b.amount}`).join(', ')} |`).join('\n')}

Compared with the ledger itself (issued assets start at zero in the account, so its balance is exactly what it received):

${balances.map((b) => `- ${b}`).join('\n')}

## Wallets

| Role | Address |
|---|---|
${names.map((n) => `| ${n} | \`${w[n].publicKey()}\` |`).join('\n')}

## Full hashes

${rows.map((r) => `- ${r.id}: \`${r.hash}\``).join('\n')}
`,
);
log(ok ? `\nAll ${rows.length} scenarios as expected.` : '\nSome scenarios did not match.');
process.exit(ok ? 0 : 1);
