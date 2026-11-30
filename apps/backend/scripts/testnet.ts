import { randomBytes } from 'node:crypto';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { BASE_FEE, Asset, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder, type FeeBumpTransaction, type Transaction, type xdr } from '@stellar/stellar-sdk';

/** Testnet helpers shared by the evidence run and the demo data. */
setDefaultAutoSelectFamilyAttemptTimeout(3000);
export const HORIZON = 'https://horizon-testnet.stellar.org';
export const API = process.env.API_URL ?? 'http://localhost:4000';
export const APP = process.env.APP_URL ?? 'http://localhost:3000';
export const horizon = new Horizon.Server(HORIZON);
export type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const keyOf = (a: Asset) => (a.isNative() ? 'XLM' : `${a.getCode()}:${a.getIssuer()}`);

export async function fundWallet(address: string) {
  await steady(async () => {
    const r = await fetch(`https://friendbot.stellar.org/?addr=${address}`);
    // A repeat after a lost answer is refused because the account now exists.
    if (!r.ok && !(await fetch(`${HORIZON}/accounts/${address}`)).ok) throw new Error(`Friendbot: ${r.status}`);
  });
}

/** Retries dropped connections and 5xx. Safe because everything sent through it can be repeated. */
export async function steady<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === 8) throw error;
      await sleep(2000 * attempt);
    }
  }
}
export const getJson = (url: string, init?: RequestInit): Promise<Any> =>
  steady(async () => {
    const r = await fetch(url, init);
    if (r.status >= 500 || r.status === 429) throw new Error(`${url}: ${r.status}`);
    return r.json();
  });

/** Submits one signed transaction until it is in a ledger, failed or not. The same bytes are resent, so it can only happen once. */
export async function settle(tx: Transaction | FeeBumpTransaction): Promise<string> {
  const hash = Buffer.from(tx.hash()).toString('hex');
  const body = new URLSearchParams({ tx: tx.toXDR() });
  for (let attempt = 1; attempt <= 12; attempt++) {
    const answer: Any = await fetch(`${HORIZON}/transactions`, { method: 'POST', body }).then((r) => r.json()).catch(() => null);
    if (answer?.hash) return hash;
    for (let i = 0; i < 3; i++) {
      if ((await getJson(`${HORIZON}/transactions/${hash}`)).hash) return hash;
      await sleep(2500);
    }
    if (attempt >= 4 && answer?.extras) throw new Error(`Rejected: ${JSON.stringify(answer.extras.result_codes)}`);
  }
  throw new Error(`Could not submit ${hash}`);
}

export async function submit(signer: Keypair, ops: xdr.Operation[], memo?: Memo): Promise<string> {
  const account = await steady(() => horizon.loadAccount(signer.publicKey()));
  const builder = new TransactionBuilder(account, { fee: String(Number(BASE_FEE) * 100), networkPassphrase: Networks.TESTNET }).setTimeout(300);
  ops.forEach((op) => builder.addOperation(op));
  if (memo) builder.addMemo(memo);
  const tx = builder.build();
  tx.sign(signer);
  return settle(tx);
}
export const payOp = (to: Keypair, amount: string, asset = Asset.native()) => Operation.payment({ destination: to.publicKey(), amount, asset });

// ---- API client ----
let visitors = 0;
export async function signUp(name: string, email = `${randomBytes(6).toString('hex')}@example.com`, password = randomBytes(12).toString('hex')) {
  const ip = `10.9.0.${++visitors}`;
  const headers = { 'content-type': 'application/json', origin: APP, 'x-forwarded-for': ip };
  const r = await fetch(`${API}/api/auth/sign-up/email`, {
    method: 'POST', headers, body: JSON.stringify({ name, email, password }),
  });
  if (!r.ok) throw new Error(`Sign up failed: ${r.status} ${await r.text()}`);
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const call = async (method: string, path: string, body?: object): Promise<Any> => {
    const res = await fetch(`${API}/api${path}`, { method, headers: { ...headers, cookie }, body: body && JSON.stringify(body) });
    const data: Any = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(data)}`);
    return data;
  };
  return { get: (p: string) => call('GET', p), post: (p: string, b: object = {}) => call('POST', p, b) };
}
export type Client = Awaited<ReturnType<typeof signUp>>;

