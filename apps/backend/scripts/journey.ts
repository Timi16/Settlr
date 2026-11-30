/// <reference lib="dom" />
/**
 * The whole product in a real browser, on real Testnet payments, from a new merchant to a closed book.
 * Needs the app running (`pnpm dev`). Records the screen to demo/journey.webm.
 *
 *   pnpm journey
 */
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Asset, Keypair, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import puppeteer, { type Page } from 'puppeteer-core';
import { fundWallet, payOp, sleep, submit } from './testnet.js';

const SITE = process.env.SITE ?? 'http://localhost:3100';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let failures = 0;
const check = (name: string, ok: boolean, extra = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? `  (${extra})` : ''}`); };

console.log('Preparing wallets…');
const shop = Keypair.random();
const customer = Keypair.random();
const issuer = Keypair.random();
const USDC = new Asset('USDC', issuer.publicKey());
await Promise.all([shop, customer, issuer].map((k) => fundWallet(k.publicKey())));
await Promise.all([shop, customer].map((k) => submit(k, [Operation.changeTrust({ asset: USDC })])));
await submit(issuer, [payOp(customer, '200', USDC)]);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
process.on('uncaughtException', async (e) => { console.error(e); await browser.close().catch(() => undefined); process.exit(1); });
const merchantView = await browser.createBrowserContext();
const customerView = await browser.createBrowserContext();
const m = await merchantView.newPage();
const c = await customerView.newPage();
const problems: string[] = [];
for (const p of [m, c]) {
  await p.setViewport({ width: 1440, height: 900 });
  p.on('pageerror', (e) => problems.push(String(e).slice(0, 200)));
  p.on('console', (x) => x.type() === 'error' && !/401|404|409|422/.test(x.text()) && problems.push(x.text().slice(0, 200)));
}

// ---- A stand-in for the wallet extension: same messages, a real key, approval on request ----
let mode: 'approve' | 'decline' | 'wrong-network' = 'approve';
await c.exposeFunction('testWallet', (type: string, xdr?: string) => {
  if (type === 'REQUEST_CONNECTION_STATUS') return { isConnected: true };
  if (type === 'REQUEST_ALLOWED_STATUS') return { isAllowed: true };
  if (type === 'REQUEST_ACCESS' || type === 'REQUEST_PUBLIC_KEY') return { publicKey: customer.publicKey() };
  if (type === 'REQUEST_NETWORK_DETAILS') return { networkDetails: { network: 'X', networkName: 'X', networkUrl: '', networkPassphrase: mode === 'wrong-network' ? Networks.PUBLIC : Networks.TESTNET } };
  if (type === 'SUBMIT_TRANSACTION') {
    if (mode === 'decline') return { signedTransaction: '', signerAddress: '', apiError: { code: -4, message: 'The user rejected this request.' } };
    const tx = TransactionBuilder.fromXDR(xdr!, Networks.TESTNET);
    tx.sign(customer);
    return { signedTransaction: tx.toXDR(), signerAddress: customer.publicKey() };
  }
  return {};
});
await c.evaluateOnNewDocument(() => {
  addEventListener('message', async (e) => {
    if (e.data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST') return;
    const answer = await (window as any).testWallet(e.data.type, e.data.transactionXdr);
    postMessage({ source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: e.data.messageId, ...answer }, location.origin);
  });
});

// ---- Helpers ----
// A page that is navigating has nothing to say yet.
const has = (p: Page, text: string | RegExp): Promise<boolean> => p.evaluate((s, f) => new RegExp(s, f).test(document.body.innerText), typeof text === 'string' ? text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : text.source, 'i').catch(() => false);
async function waitFor(p: Page, text: string | RegExp, seconds = 60): Promise<number> {
  const started = Date.now();
  while (Date.now() - started < seconds * 1000) { if (await has(p, text)) return Math.round((Date.now() - started) / 100) / 10; await sleep(300); }
  console.log(`--- screen while waiting for ${text}:\n${(await p.evaluate(() => document.body.innerText)).slice(0, 900)}`);
  throw new Error(`Never saw ${text}`);
}
async function press(p: Page, name: string) {
  for (let i = 0; i < 40; i++) {
    const h = await p.evaluateHandle((n) => {
      const open = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
      return [...open.querySelectorAll('button, a')].filter((b) => (b as HTMLElement).offsetParent !== null && !(b as HTMLButtonElement).disabled && (b as HTMLElement).innerText.trim().startsWith(n))[0] ?? null;
    }, name).catch(() => null);
    const el = h?.asElement();
    if (el) { await (el as any).click(); await sleep(350); return; }
    await sleep(250);
  }
  throw new Error(`No button "${name}"`);
}
async function fill(p: Page, label: string, value: string) {
  for (let i = 0; i < 60; i++) {
    const h = await p.evaluateHandle((l) => {
      const open = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
      const tag = [...open.querySelectorAll('label')].find((x) => x.innerText.trim().startsWith(l));
      return tag ? (tag.htmlFor ? document.getElementById(tag.htmlFor) : tag.querySelector('input,textarea')) : null;
    }, label).catch(() => null);
    const el = h?.asElement() as any;
    if (el) {
      await el.click({ count: 3 });
      await p.keyboard.press('Backspace');
      await el.type(value, { delay: 8 });
      return;
    }
    await sleep(250);
  }
  throw new Error(`No field "${label}"`);
}
const go = (p: Page, path: string) => p.goto(SITE + path, { waitUntil: 'networkidle2' });
async function newOrder(amount: string, label: string): Promise<{ id: string; pay: string; reference: string }> {
  await press(m, 'New order');
  await waitFor(m, 'exactly this amount');
  await sleep(900);
  await fill(m, 'Amount', amount);
  await fill(m, 'Label', label);
  await press(m, 'Create order');
  await waitFor(m, 'Order created');
  const pay = await m.evaluate(() => /\/pay\/[\w-]{22}/.exec(document.querySelector('dialog[open]')!.textContent!)![0]);
  await press(m, 'View order');
  await waitFor(m, 'Waiting for payment');
  const id = m.url().split('/').pop()!;
  const reference = await m.evaluate(async (i) => (await (await fetch(`/api/orders/${i}`)).json()).reference, id);
  return { id, pay, reference };
}

await mkdir(`${ROOT}demo`, { recursive: true });
const recording = await m.screencast({ path: `${ROOT}demo/journey.webm` }).catch((e) => { console.log('No recording:', String(e).slice(0, 80)); return null; });

// ---- 1. A new merchant ----
await go(m, '/');
await press(m, 'Create account');
await waitFor(m, 'Create your account');
await fill(m, 'Business name', 'Zuri Textiles');
await fill(m, 'Email', `journey-${Date.now()}@settlr.test`);
await fill(m, 'Password', 'journey-password');
await press(m, 'Create account');
await waitFor(m, 'Three steps to your first checked payment');
check('a new merchant signs up and lands on the overview', true);

await press(m, 'Add account');
await waitFor(m, 'Add an account');
let posted = false;
m.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/accounts')) posted = true; });
await fill(m, 'Public address', shop.secret());
check('a pasted secret key is refused before it leaves the browser', (await has(m, 'That is a secret key')) && !posted);
await press(m, 'Clear the field');
await fill(m, 'Public address', shop.publicKey());
await fill(m, 'Name', 'Shop account');
await m.evaluate(() => (document.querySelector('dialog[open] form') as HTMLFormElement).requestSubmit());
await waitFor(m, 'Settlr is watching it now');
check('the receiving account is added and watched', true);

// ---- 2. Paid by wallet, from the payment page ----
const one = await newOrder('48', 'Ankara, 6 yards');
check('an order is created with a payment link', /^\/pay\//.test(one.pay));
await go(c, one.pay);
await waitFor(c, 'with Freighter', 20);
mode = 'decline';
await press(c, 'Pay 48.00');
check('declining in the wallet sends nothing', (await waitFor(c, 'You did not approve the payment. Nothing was sent.')) >= 0);
mode = 'wrong-network';
await press(c, 'Pay 48.00');
check('a wallet on another network is refused', (await waitFor(c, 'on a different network')) >= 0);
mode = 'approve';
await sleep(800);
await c.screenshot({ path: `${ROOT}demo/pay.png` });
await press(c, 'Pay 48.00');
await waitFor(c, 'Payment sent. Checking it now.', 60);
const paidIn = await waitFor(c, 'has received 48.00 USDC', 120);
check('the customer pays in one click and the page turns Paid', true, `${paidIn}s after sending`);
const seen = await waitFor(m, 'Paid in full', 60);
check('the merchant’s open screen turns Paid without a reload', m.url().includes(one.id), `${seen}s later`);
check('and says so with a notice', (await waitFor(m, /Paid: Ankara, 6 yards, 48\.00 USDC/, 12)) >= 0);
await c.screenshot({ path: `${ROOT}demo/paid.png` });
await go(c, one.pay);
check('the link cannot be paid twice', (await waitFor(c, 'Nothing more to pay')) >= 0);
const proof = await m.evaluate(async (i) => { const o = await (await fetch(`/api/orders/${i}`)).json(); const r = await fetch(`/api/transactions/${o.transactions[0].id}/proof`, { redirect: 'manual' }); return r.type; }, one.id);
check('proof leads to the public record', proof === 'opaqueredirect');

// ---- 3. Short payment, held, decided ----
const two = await newOrder('86', 'Adire bedding set');
await submit(customer, [payOp(shop, '80', USDC)], Memo.text(two.reference));
await waitFor(m, 'Do not release yet', 120);
check('a short payment holds the order, live, with the exact reason', await has(m, '6.00 USDC less than the order asked for'));
await press(m, 'New order for 6.00');
await sleep(900);
const prefilled = await m.evaluate(() => [...document.querySelectorAll('dialog[open] input')].map((i) => (i as HTMLInputElement).value));
check('the balance can be asked for in one click', prefilled.includes('6') && prefilled.some((v) => v.includes('balance')));
await m.keyboard.press('Escape');
await sleep(400);
await go(m, '/app/review');
await waitFor(m, 'To decide');
await press(m, 'Close with a note');
await fill(m, 'Note', 'Customer paid the rest\nin cash');
await press(m, 'Close order');
await waitFor(m, 'Order closed.');
await go(m, `/app/orders/${two.id}`);
await waitFor(m, 'Closed by you');
check('closing it with a note never makes it Paid', !(await has(m, 'Paid in full')) && (await has(m, 'It was not verified as paid')));

// ---- 4. Money with no reference ----
const three = await newOrder('31', 'Suit lining');
await submit(customer, [payOp(shop, '31', USDC)]);
await waitFor(m, /No matching order: 31\.00 USDC/, 120);
check('money with no reference is announced and the order stays waiting', await has(m, 'Waiting for payment'));
await go(m, '/app/review');
await waitFor(m, 'To decide');
await waitFor(m, 'Same account and amount', 30);
await press(m, 'Link');
await fill(m, 'Note', 'Confirmed with customer');
await press(m, 'Link payment');
await waitFor(m, 'Payment linked to');
await go(m, `/app/orders/${three.id}`);
await waitFor(m, 'Do not release yet');
check('linking it by hand does not make the order Paid either', !(await has(m, 'Paid in full')));

// ---- 5. Not enough in the wallet, and a failure recorded on the ledger ----
const four = await newOrder('5000', 'Wedding order');
await go(c, four.pay);
await waitFor(c, 'with Freighter', 20);
await press(c, 'Pay 5,000.00');
check('a wallet without the money is told so before anything is sent', (await waitFor(c, 'does not have enough to send this amount')) >= 0);
await submit(customer, [payOp(shop, '5000', USDC)], Memo.text(four.reference));
await waitFor(m, /A payment failed for Wedding order/, 120);
check('a payment that failed on the ledger leaves the order waiting', await has(m, 'Waiting for payment'));

// ---- 6. Books, settings, sign out ----
await go(m, '/app/reports');
await waitFor(m, 'It adds up');
const balance = await m.evaluate(async () => (await (await fetch('/api/reports/reconciliation')).json()).assets.find((a: any) => a.assetKey.startsWith('USDC')));
check('the report adds up to what the ledger says arrived', balance.received === '159.0000000' && balance.verified === '48.0000000', `${balance.received} received, ${balance.verified} matched`);
const csv = await m.evaluate(async () => (await fetch('/api/exports/transactions.csv')).text());
check('the export has every payment', csv.trim().split('\n').length === 5 && csv.includes('verified') && csv.includes('failed'));
await go(m, '/app');
await waitFor(m, 'Where it went');
check('the overview shows it', (await has(m, '159.00')) && (await has(m, '48.00')));
await go(m, '/app/settings');
await waitFor(m, 'Business name');
await sleep(500);
await fill(m, 'Business name', 'Zuri & Daughters');
await press(m, 'Save');
await waitFor(m, 'Business name saved.');
await go(c, four.pay);
await m.screenshot({ path: `${ROOT}demo/settings.png` });
check('a new business name reaches customers', (await waitFor(c, 'Pay Zuri & Daughters')) >= 0);
await m.evaluate(() => (document.querySelector('button[aria-label="Sign out"]') as HTMLButtonElement).click());
await waitFor(m, 'See which orders were paid.');
await go(m, `/app/orders/${one.id}`);
await waitFor(m, 'See which orders were paid.');
check('signing out closes the door', m.url().includes('/signin?next='));
check('no errors on any page', problems.length === 0, problems.slice(0, 3).join(' | '));

await recording?.stop();
await browser.close();
console.log(failures ? `\n${failures} step(s) failed.` : '\nThe whole journey works.');
process.exit(failures ? 1 : 0);
