import { createHash } from 'node:crypto';
import { Keypair, Networks } from '@stellar/stellar-sdk';
import { ChainUnavailable, type AccountInfo, type ChainSource, type SubmitResult } from '../../src/chain/types.js';

export const newAddress = () => Keypair.random().publicKey();

type Op = Record<string, unknown> & { type: string };
export type Memo = { type: 'none' | 'text' | 'id' | 'hash'; value?: string; bytes?: Buffer };

export const text = (value: string): Memo => ({ type: 'text', value });

const assetFields = (key: string) => {
  if (key === 'XLM') return { asset_type: 'native' };
  const [asset_code, asset_issuer] = key.split(':');
  return { asset_type: asset_code!.length > 4 ? 'credit_alphanum12' : 'credit_alphanum4', asset_code, asset_issuer };
};

export const payment = (from: string, to: string, amount: string, asset = 'XLM'): Op => ({
  type: 'payment', from, to, amount, ...assetFields(asset),
});

/** An in-memory ledger that answers in Horizon's shape. */
export class FakeChain implements ChainSource {
  passphrase: string = Networks.TESTNET;
  ledger = 1000;
  elder = 1;
  now = Date.now();
  down = false;
  pageDelay: (() => Promise<void>) | undefined;
  calls = { payments: 0 };
  accounts = new Map<string, AccountInfo>();
  merges = new Map<string, string>();
  private records: { paging_token: string; hash: string; touches: string[]; body: Record<string, unknown> }[] = [];
  private lifetime = 'a';

  fund(address: string, ...assets: string[]) {
    this.accounts.set(address, {
      sequence: '1000',
      balances: ['XLM', ...assets].map((assetKey) => ({
        assetKey, balance: '1000.0000000', authorized: true, room: assetKey === 'XLM' ? null : '900000000000.0000000',
      })),
    });
    return address;
  }

  /** Closes a ledger holding one transaction. Returns its hash. */
  close(ops: Op | Op[], memo: Memo = { type: 'none' }, options: { successful?: boolean } = {}): string {
    const list = Array.isArray(ops) ? ops : [ops];
    this.ledger += 1;
    this.now += 5000;
    const successful = options.successful ?? true;
    const hash = createHash('sha256').update(`${this.lifetime}:${this.ledger}`).digest('hex');
    const created_at = new Date(this.now).toISOString();
    const bytes = memo.bytes ?? (memo.value === undefined ? undefined : Buffer.from(memo.value));
    const transaction = {
      hash, ledger: this.ledger, created_at, successful, operation_count: list.length,
      source_account: newAddress(), memo_type: memo.type, result_xdr: 'AAAA',
      ...(memo.type === 'text' ? { memo: bytes!.toString('utf8'), memo_bytes: bytes!.toString('base64') } : {}),
      ...(memo.type === 'id' || memo.type === 'hash' ? { memo: memo.value } : {}),
    };
    list.forEach((op, i) => {
      const paging_token = ((BigInt(this.ledger) << 32n) | (1n << 12n) | BigInt(i + 1)).toString();
      this.records.push({
        paging_token, hash,
        touches: JSON.stringify(op).match(/G[A-Z2-7]{55}/g) ?? [],
        body: { id: paging_token, paging_token, created_at, transaction_hash: hash, transaction_successful: successful, transaction, _links: {}, ...op },
      });
    });
    return hash;
  }

  reset() {
    this.lifetime += 'x';
    this.records = [];
    this.accounts.clear();
    this.ledger = 100;
  }

  private check() {
    if (this.down) throw new ChainUnavailable('down');
  }
  async network() {
    this.check();
    return { passphrase: this.passphrase, latestLedger: this.ledger, elderLedger: this.elder };
  }
  async ledgerHash(sequence: number) {
    this.check();
    if (sequence > this.ledger || sequence < this.elder) return null;
    return createHash('sha256').update(`${this.lifetime}-${sequence}`).digest('hex');
  }
  async payments(address: string, cursor: string, limit: number) {
    this.check();
    this.calls.payments++;
    const page = this.records
      .filter((r) => r.touches.includes(address) && BigInt(r.paging_token) > BigInt(cursor))
      .slice(0, this.pageLimit ?? limit)
      .map((r) => structuredClone(r.body));
    await this.pageDelay?.();
    return page;
  }
  /** Forces small pages, to split transactions across them. */
  pageLimit: number | undefined;

  async transactionPayments(hash: string) {
    this.check();
    return this.records.filter((r) => r.hash === hash).map((r) => structuredClone(r.body));
  }
  async latestCursor(address: string) {
    this.check();
    return this.records.filter((r) => r.touches.includes(address)).at(-1)?.paging_token ?? '0';
  }
  async account(address: string) {
    this.check();
    return this.accounts.get(address) ?? null;
  }
  /** What the network will say to the next submission. */
  answer: SubmitResult = { status: 'accepted' };
  submitted: string[] = [];
  async submit(xdr: string) {
    this.check();
    this.submitted.push(xdr);
    return this.answer;
  }
  async mergeAmount(operationId: string) {
    this.check();
    return this.merges.get(operationId) ?? '0';
  }
  lastOperationId() {
    return this.records.at(-1)!.paging_token;
  }
}
