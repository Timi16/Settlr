/// <reference lib="dom" />
/** Driving the real app in a real browser. Shared by the journey test and the demo video. */
import { Networks, TransactionBuilder, type Keypair } from '@stellar/stellar-sdk';
import puppeteer, { type Page } from 'puppeteer-core';
import { sleep } from './testnet.js';

export const launch = () =>
  puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-sandbox', '--hide-scrollbars'] });

export type WalletMode = 'approve' | 'decline' | 'wrong-network';

/** A stand-in for the Freighter extension: the same messages, signing with a real key. */
export async function installWallet(c: Page, customer: Keypair, mode: () => WalletMode = () => 'approve') {
  await c.exposeFunction('testWallet', (type: string, xdr?: string) => {
    if (type === 'REQUEST_CONNECTION_STATUS') return { isConnected: true };
    if (type === 'REQUEST_ALLOWED_STATUS') return { isAllowed: true };
    if (type === 'REQUEST_ACCESS' || type === 'REQUEST_PUBLIC_KEY') return { publicKey: customer.publicKey() };
    if (type === 'REQUEST_NETWORK_DETAILS') return { networkDetails: { network: 'X', networkName: 'X', networkUrl: '', networkPassphrase: mode() === 'wrong-network' ? Networks.PUBLIC : Networks.TESTNET } };
    if (type === 'SUBMIT_TRANSACTION') {
      if (mode() === 'decline') return { signedTransaction: '', signerAddress: '', apiError: { code: -4, message: 'The user rejected this request.' } };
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
}

// A page that is navigating has nothing to say yet.
export const has = (p: Page, text: string | RegExp): Promise<boolean> => p.evaluate((s, f) => new RegExp(s, f).test(document.body.innerText), typeof text === 'string' ? text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : text.source, 'i').catch(() => false);
export async function waitFor(p: Page, text: string | RegExp, seconds = 60): Promise<number> {
  const started = Date.now();
  while (Date.now() - started < seconds * 1000) { if (await has(p, text)) return Math.round((Date.now() - started) / 100) / 10; await sleep(300); }
  console.log(`--- screen while waiting for ${text}:\n${(await p.evaluate(() => document.body.innerText)).slice(0, 900)}`);
  throw new Error(`Never saw ${text}`);
}
export async function press(p: Page, name: string) {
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
export async function fill(p: Page, label: string, value: string) {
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
