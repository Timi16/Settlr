/**
 * Fills a local demo merchant with real Testnet orders and payments.
 *
 *   API_URL=http://localhost:4100 APP_URL=http://localhost:3100 pnpm seed:demo
 *
 * Local test login only. Never use it on a public deployment.
 */
import { writeFile } from 'node:fs/promises';
import { Asset, Keypair, Memo, Operation } from '@stellar/stellar-sdk';
import { fundWallet, keyOf, payOp, signUp, sleep, submit, type Any } from './testnet.js';

export const DEMO = { name: 'Amara Fabrics', email: 'demo@settlr.test', password: 'demo-fabrics-2026' };

if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(process.env.API_URL ?? 'http://localhost')) throw new Error('Local API only.');

const shop = Keypair.random();
const market = Keypair.random();
const issuer = Keypair.random();
const payers = [Keypair.random(), Keypair.random(), Keypair.random()];
const USDC = new Asset('USDC', issuer.publicKey());
/** SPREAD=90 waits about that many seconds between orders, so charts have a shape. */
const SPREAD = Number(process.env.SPREAD ?? 0);
await writeFile(new URL('../.demo-wallets.secret.json', import.meta.url), JSON.stringify([shop, market, issuer, ...payers].map((k) => k.secret())));
const all = [shop, market, issuer, ...payers];
for (const k of all) await fundWallet(k.publicKey());
for (const k of [shop, market, ...payers]) await submit(k, [Operation.changeTrust({ asset: USDC })]);
await submit(issuer, payers.map((p) => payOp(p, '20000', USDC)));

const client = await signUp(DEMO.name, DEMO.email, DEMO.password);
const main = await client.post('/accounts', { address: shop.publicKey(), label: 'Shop account' });
const stall = await client.post('/accounts', { address: market.publicKey(), label: 'Market stall' });

type Act = 'pay' | 'under' | 'over' | 'twice' | 'nomemo' | 'fail' | 'xlm' | 'none' | 'cancel' | 'wrong';
const orders: [label: string, amount: string, act: Act, due?: number][] = [
  ['Ankara, 6 yards', '48', 'pay'], ['Aso oke headties x4', '120', 'pay'], ['Lace, champagne', '215.5', 'pay'],
  ['Adire bedding set', '86', 'under'], ['School uniforms x12', '340', 'pay'], ['Velvet, 10 yards', '175', 'over'],
  ['Tailoring deposit', '60', 'pay'], ['Kente scarf', '32.75', 'twice'], ['Silk, ivory 3 yards', '94', 'none', 2],
  ['Wedding order, balance', '620', 'none', 1], ['Buttons and trims', '14.2', 'pay'], ['Cotton voile, 8 yards', '72', 'nomemo'],
  ['Curtains, living room', '260', 'fail'], ['Table runners x10', '55', 'pay'], ['Beaded gele', '40', 'xlm'],
  ['Linen, natural 5 yards', '65', 'pay'], ['Market restock', '150', 'wrong'], ['Cushion covers x8', '58', 'cancel'],
  ['Agbada set', '310', 'pay'], ['Children\'s kaftans x3', '99', 'pay'], ['Wax print bundle', '130', 'none'],
  ['Sequin fabric, gold', '145', 'pay'], ['Aso ebi set x20', '1180', 'pay'], ['Lining, black 12 yards', '28.5', 'pay'],
  ['George wrapper', '240', 'pay'], ['Zips and thread', '9.75', 'pay'], ['Chiffon, 7 yards', '63', 'under'],
  ['Bridal train alteration', '85', 'pay'], ['Damask, 4 yards', '112', 'pay'], ['Head wrap bundle', '36', 'none', 3],
  ['Brocade, navy', '198', 'pay'], ['Choir robes x15', '720', 'pay'], ['Batik workshop kit', '44', 'nomemo'],
  ['Adire scarves x6', '78', 'pay'], ['Upholstery, 9 yards', '265', 'pay'], ['Crystal trim', '52', 'none', 1],
  ['Suit lining', '31', 'pay'], ['Tablecloths x4', '96', 'pay'], ['Naming ceremony set', '410', 'pay'],
];
let i = 0;
for (const [label, amount, act, due] of orders) {
  const payer = payers[i++ % payers.length]!;
  const order: Any = await client.post('/orders', {
    accountId: act === 'wrong' ? stall.id : main.id, assetKey: keyOf(USDC), amount, label,
    ...(due ? { dueAt: new Date(Date.now() + due * 86_400_000).toISOString() } : {}),
  });
  const memo = Memo.text(order.reference);
  const send = (value: string, asset = USDC, to = shop, m: Memo | null = memo) => submit(payer, [payOp(to, value, asset)], m ?? undefined);
  if (act === 'pay' || act === 'twice') await send(amount);
  if (act === 'twice') await send(amount);
  if (act === 'under') await send('80');
  if (act === 'over') await send('185');
  if (act === 'nomemo') await send(amount, USDC, shop, null);
  if (act === 'xlm') await send(amount, Asset.native());
  if (act === 'fail') await submit(payer, [payOp(shop, '90000', USDC)], memo);
  if (act === 'wrong') await send(amount);
  if (act === 'cancel') await client.post(`/orders/${order.id}/cancel`, { note: 'Customer changed their mind' });
  console.log(order.id, act, label);
  await sleep(SPREAD ? SPREAD * 1000 * (0.2 + Math.random() * 1.6) : 500);
}
console.log('Demo data ready. Sign in with the details at the top of scripts/seed-demo.ts');
process.exit(0);
