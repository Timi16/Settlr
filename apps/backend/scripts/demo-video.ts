/// <reference lib="dom" />
/**
 * Records the captioned demonstration, on real Testnet payments, scene by scene, and takes the screenshots.
 *
 *   SITE=https://usesettlr.xyz pnpm demo:video
 *
 * The customer's wallet is a stand-in that signs with a real test key.
 */
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Asset, Keypair, Memo, Operation } from '@stellar/stellar-sdk';
import { fill, installWallet, launch, press, waitFor } from './browser.js';
import { fundWallet, payOp, sleep, submit } from './testnet.js';

const SITE = process.env.SITE ?? 'http://localhost:3100';
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SHOTS = `${ROOT}demo/screenshots`;
const started = { at: 0 };
const chapters: string[] = [];

console.log('Preparing wallets…');
const [shop, stall, customer, other, issuer] = Array.from({ length: 5 }, () => Keypair.random()) as [Keypair, Keypair, Keypair, Keypair, Keypair];
const fake = Keypair.random();
const USDC = new Asset('USDC', issuer.publicKey());
const FAKE = new Asset('USDC', fake.publicKey());
const all = [shop, stall, customer, other, issuer, fake];
await Promise.all(all.map((k) => fundWallet(k.publicKey())));
await Promise.all([shop, stall, customer, other].map((k) => submit(k, [USDC, FAKE].map((asset) => Operation.changeTrust({ asset })))));
await submit(issuer, [payOp(customer, '1000', USDC), payOp(other, '1000', USDC)]);
await submit(fake, [payOp(other, '1000', FAKE)]);

await mkdir(SHOTS, { recursive: true });
const browser = await launch();
process.on('uncaughtException', async (e) => { console.error(e); await browser.close().catch(() => undefined); process.exit(1); });
const p = await browser.newPage();
await p.setViewport({ width: 1440, height: 810 });
await installWallet(p, customer);

// ---- A caption and a visible cursor, above everything including open dialogs ----
let caption = { title: '', line: '' };
async function paint() {
  await p.evaluate(({ title, line }) => {
    let box = document.getElementById('demo-caption');
    if (!box) {
      box = document.createElement('div');
      box.id = 'demo-caption';
      box.setAttribute('popover', 'manual');
      box.style.cssText = 'position:fixed;inset:auto auto 26px 50%;transform:translateX(-50%);margin:0;border:1px solid rgb(255 255 255/.16);border-radius:14px;padding:12px 22px;background:rgb(10 10 12/.94);color:#fff;font:500 17px/1.4 Geist,system-ui;text-align:center;max-width:980px;width:max-content;box-shadow:0 20px 60px rgb(0 0 0/.5);pointer-events:none';
      document.documentElement.append(box);
      const dot = document.createElement('div');
      dot.id = 'demo-cursor';
      dot.setAttribute('popover', 'manual');
      dot.style.cssText = 'position:fixed;inset:0 auto auto 0;margin:-9px 0 0 -9px;width:18px;height:18px;border-radius:50%;border:2px solid #fff;background:rgb(242 107 29/.85);padding:0;pointer-events:none;box-shadow:0 2px 10px rgb(0 0 0/.5);transition:left .12s linear,top .12s linear';
      document.documentElement.append(dot);
      dot.style.left = sessionStorage.getItem('cx') ?? '720px';
      dot.style.top = sessionStorage.getItem('cy') ?? '405px';
      addEventListener('mousemove', (e) => { dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px`; sessionStorage.setItem('cx', dot.style.left); sessionStorage.setItem('cy', dot.style.top); }, true);
    }
    box.replaceChildren();
    const a = document.createElement('div');
    a.textContent = title;
    a.style.cssText = 'color:#ff9d66;font-size:13px;font-weight:600';
    const b = document.createElement('div');
    b.textContent = line;
    box.append(a, b);
    for (const id of ['demo-caption', 'demo-cursor']) { const el = document.getElementById(id) as any; if (el.matches(':popover-open')) el.hidePopover(); if (id !== 'demo-caption' || line) el.showPopover(); }
  }, caption).catch(() => undefined);
}
async function say(title: string, line: string, hold = 3200) {
  if (title !== caption.title) chapters.push(`${clock()}  ${title}`);
  caption = { title, line };
  await paint();
  await sleep(hold);
}
const clock = () => { const s = Math.round((Date.now() - started.at) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
async function go(path: string) { await p.goto(path.startsWith('http') ? path : SITE + path, { waitUntil: 'networkidle2', timeout: 60_000 }).catch(() => undefined); await sleep(700); await paint(); }
async function shot(name: string) {
  await p.evaluate(() => { for (const id of ['demo-caption', 'demo-cursor']) (document.getElementById(id) as any)?.hidePopover?.(); }).catch(() => undefined);
  await sleep(120);
  await p.screenshot({ path: `${SHOTS}/${name}.png` });
  await paint();
}
async function card(title: string, lines: string[], hold: number) {
  caption = { title: '', line: '' };
  await p.goto('about:blank');
  await p.evaluate((t, ls) => {
    document.body.style.cssText = 'margin:0;height:100vh;display:grid;place-items:center;background:#0c0c0d;color:#f5f5f6;font:500 22px/1.6 Geist,system-ui;text-align:center';
    const d = document.createElement('div');
    const h = document.createElement('div');
    h.textContent = t;
    h.style.cssText = 'font-size:64px;font-weight:600;letter-spacing:-.045em;line-height:1.1;margin-bottom:18px';
    d.append(h, ...ls.map((l) => { const x = document.createElement('div'); x.textContent = l; x.style.color = '#b0b0b8'; return x; }));
    document.body.append(d);
  }, title, lines);
  await sleep(hold);
}
async function order(amount: string, label: string) {
  await press(p, 'New order');
  await waitFor(p, 'exactly this amount');
  await paint();
  await p.waitForFunction(() => [...document.querySelectorAll('dialog[open] option')].some((o) => o.textContent === 'Shop account'), { timeout: 30_000 });
  await p.evaluate(() => { const o = [...document.querySelectorAll('dialog[open] option')].find((x) => x.textContent === 'Shop account') as HTMLOptionElement; const s = o.parentElement as HTMLSelectElement; s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await sleep(900);
  await p.waitForFunction(() => [...document.querySelectorAll('dialog[open] option')].some((o) => o.textContent!.startsWith('USDC')), { timeout: 30_000 });
  // The genuine issuer, whichever order the wallet lists them in.
  await p.evaluate((key) => { const s = [...document.querySelectorAll('dialog[open] select')].find((x) => [...(x as HTMLSelectElement).options].some((o) => o.value === key)) as HTMLSelectElement; s.value = key; s.dispatchEvent(new Event('change', { bubbles: true })); }, `USDC:${issuer.publicKey()}`);
  await fill(p, 'Amount', amount);
  await fill(p, 'Label', label);
  await sleep(600);
  await press(p, 'Create order');
  await waitFor(p, 'Order created');
  await paint();
  await sleep(1100);
  const pay = await p.evaluate(() => /\/pay\/[\w-]{22}/.exec(document.querySelector('dialog[open]')!.textContent!)![0]);
  await press(p, 'View order');
  await waitFor(p, 'Waiting for payment');
  await paint();
  const id = p.url().split('/').pop()!;
  const reference: string = await p.evaluate(async (i) => (await (await fetch(`/api/orders/${i}`)).json()).reference, id);
  return { id, pay, reference };
}
const send = (to: Keypair, amount: string, reference: string | null, asset = USDC, from = other) => submit(from, [payOp(to, amount, asset)], reference ? Memo.text(reference) : undefined);

await go('/');
await card('Settlr', [], 100);
const film = await p.screencast({ path: `${ROOT}demo/demo.webm`, fps: 30 });
started.at = Date.now();
await card('Settlr', ['Merchant payment verification and reconciliation on Stellar', 'usesettlr.xyz'], 4200);

await go('/');
await say('The product', 'Know it’s paid before it leaves the shop.', 3000);
await shot('01-landing');
await p.evaluate(() => document.querySelector('#checks')!.scrollIntoView({ behavior: 'smooth' }));
await sleep(1300);
await say('The product', 'Nine checks decide every payment. A look-alike asset fails just one, and that is enough.', 3600);
for (const name of ['Three short', 'No reference', 'Exact']) { await press(p, name); await sleep(1300); }
await shot('02-checks');

// ---- 1 ----
await go('/signup');
await say('1. A merchant opens the dashboard', 'Signing up with a business name, email and password.', 1200);
await fill(p, 'Business name', 'Amara Fabrics');
await fill(p, 'Email', `demo-${Date.now()}@settlr.test`);
await fill(p, 'Password', 'demo-video-password');
await press(p, 'Create account');
await waitFor(p, 'Three steps to your first checked payment');
await paint();
await sleep(1600);
for (const [k, name] of [[shop, 'Shop account'], [stall, 'Market stall']] as const) {
  await go('/app/accounts?add=1');
  await say('1. A merchant opens the dashboard', 'Adding a receiving account. Only its public address is needed.', 600);
  await fill(p, 'Public address', k.publicKey());
  await fill(p, 'Name', name);
  await sleep(500);
  await p.evaluate(() => (document.querySelector('dialog[open] form') as HTMLFormElement).requestSubmit());
  await waitFor(p, 'Settlr is watching it now');
  await paint();
  await sleep(1200);
}

// ---- 2 ----
await say('2. Payment orders', 'Creating an order: amount, asset, label and receiving account.', 900);
const one = await order('48', 'Ankara, 6 yards');
await say('2. Payment orders', `Its own order ID, ${one.id}, and its own payment reference, ${one.reference}.`, 5200);
await shot('03-order-waiting');

// ---- 3 ----
await go(one.pay);
await waitFor(p, 'with Freighter', 20);
await say('3. The customer pays', 'The payment page carries the exact amount, asset and reference.', 3600);
await shot('04-pay-page');
await say('3. The customer pays', 'One click. A test wallet signs a real transaction on the Stellar test network.', 1600);
await press(p, 'Pay 48.00');
await waitFor(p, 'has received 48.00 USDC', 120);
await paint();
await say('3. The customer pays', 'The page turned Paid by itself, after the payment was found and checked.', 3600);
await shot('05-pay-paid');

// ---- 4 ----
await go(`/app/orders/${one.id}`);
await waitFor(p, 'Paid in full');
await say('4. Verified and matched', 'The order is Paid: right account, right asset, exact amount, matched by its reference.', 4600);
await shot('06-order-paid');
await p.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));
await say('4. Verified and matched', 'All nine checks are kept with the payment. Nobody can mark an order Paid by hand.', 4600);
const proof: string = await p.evaluate(async (i) => (await (await fetch(`/api/orders/${i}`)).json()).explorerUrl, one.id);
await go(proof);
await say('4. Verified and matched', 'View proof opens the same transaction on a public explorer, independent of Settlr.', 6500);
await shot('07-explorer-proof');

// ---- 5 to 10: exceptions, each seen live on an open screen ----
await go('/app/orders');
const two = await order('86', 'Adire bedding set');
await say('5. Underpaid', 'The order asks for 86. The customer sends 80.', 1500);
await send(shop, '80', two.reference);
await waitFor(p, 'Do not release yet', 120);
await paint();
await say('5. Underpaid', 'Held, live, with the exact shortfall: 6.00 USDC. Not Paid.', 5000);
await shot('08-underpaid');

const three = await order('175', 'Velvet, 10 yards');
await say('6. Overpaid', 'The order asks for 175. The customer sends 185.', 1500);
await send(shop, '185', three.reference, USDC, customer);
await waitFor(p, 'Do not release yet', 120);
await paint();
await say('6. Overpaid', 'Held for review: 10.00 USDC more than the order asked for.', 4600);
await shot('09-overpaid');

const four = await order('72', 'Cotton voile, 8 yards');
await say('7. Unmatched', 'The customer sends the right amount but forgets the reference.', 1500);
await send(shop, '72', null);
await waitFor(p, /No matching order: 72\.00 USDC/, 120);
await paint();
await say('7. Unmatched', 'Announced and flagged. The order stays Waiting, because nothing proves it is this one.', 4800);
await go('/app/review');
await waitFor(p, 'To decide');
await paint();
await say('7. Unmatched', 'Everything that needs a decision is in Review, with the reason and what to do.', 5200);
await shot('10-review');

await go('/app/orders');
const five = await order('40', 'Beaded gele');
await say('8. Wrong asset', 'A look-alike: 40 “USDC” from a different issuer.', 1500);
await send(shop, '40', five.reference, FAKE);
await waitFor(p, 'Do not release yet', 120);
await paint();
await say('8. Wrong asset', 'Same name, different issuer. Caught.', 4200);
await shot('11-wrong-asset');

const six = await order('5000', 'Wedding order');
await say('9. Failed', 'The customer tries to send 5,000 they do not have. It fails on the ledger.', 1500);
await send(shop, '5000', six.reference);
await waitFor(p, /A payment failed for Wedding order/, 120);
await paint();
await say('9. Failed', 'Recorded as failed, zero received. The order is still Waiting.', 5000);
await shot('12-failed');

await go(`/app/orders/${one.id}`);
await waitFor(p, 'Paid in full');
await say('10. Paid twice', 'The first customer’s order is paid a second time.', 1500);
await send(shop, '48', one.reference);
await waitFor(p, 'Extra payment', 120);
await paint();
await say('10. Paid twice', 'The order stays Paid once. The extra payment is flagged on its own.', 4800);
await shot('13-paid-twice');

const count = async () => p.evaluate(async () => (await (await fetch('/api/transactions')).json()).total);
await go('/app/accounts');
const before = await count();
await say('11. Never counted twice', 'Asking Settlr to read the ledger again, on demand.', 1500);
await press(p, 'Check now');
await waitFor(p, 'No new payments', 60);
await paint();
const after = await count();
if (before !== after) throw new Error('Counted twice');
await say('11. Never counted twice', `Nothing is added: ${before} payments before, ${after} after. The database refuses a repeat.`, 4800);
await shot('14-accounts');

// ---- 12 ----
await go('/app/payments');
await waitFor(p, 'No matching order');
await say('12. Transaction history', 'Every payment: expected order, amount received, result, account, time and proof.', 5000);
await shot('15-payments');
await go('/app/payments?group=failed');
await say('12. Transaction history', 'Filtered to failures: received nothing, tried to send 5,000.', 3600);
await go('/app/orders');
await say('12. Transaction history', 'Orders by status. Cards move only when a payment is checked.', 4600);
await shot('16-board');
await go('/app/reports');
await waitFor(p, 'It adds up');
await say('13. Reconciliation', 'Matched, underpaid, overpaid, extra and unmatched add up to everything received.', 5600);
await shot('17-reports');
await go('/app');
await waitFor(p, 'Where it went');
await say('13. Reconciliation', 'Built from verification results only, never from manual confirmation.', 5000);
await shot('18-overview');

await card('Settlr', ['usesettlr.xyz', 'github.com/Timi16/Settlr', 'Every evidence hash, with explorer links: docs/EVIDENCE.md'], 4600);
await film.stop();
await browser.close();
console.log(chapters.join('\n'));
process.exit(0);
