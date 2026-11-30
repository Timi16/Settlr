import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { z } from 'zod';
import { formatAmount, parseAmount } from '../engine/money.js';
import { assetKeyOf } from './normalize.js';
import { ChainUnavailable, type AccountInfo, type ChainSource, type SubmitResult } from './types.js';

const root = z.object({
  network_passphrase: z.string(),
  history_latest_ledger: z.number(),
  history_elder_ledger: z.number(),
});
const page = z.object({ _embedded: z.object({ records: z.array(z.unknown()) }) });
const accountSchema = z.object({
  sequence: z.string().regex(/^\d+$/),
  balances: z.array(
    z.object({
      asset_type: z.string(),
      asset_code: z.string().optional(),
      asset_issuer: z.string().optional(),
      balance: z.string(),
      limit: z.string().optional(),
      buying_liabilities: z.string().optional(),
      is_authorized: z.boolean().optional(),
    }),
  ),
});
const effects = z.object({
  _embedded: z.object({
    records: z.array(z.object({ type: z.string(), account: z.string(), amount: z.string().optional() })),
  }),
});

const rejection = z.object({
  extras: z.object({ result_codes: z.object({ transaction: z.string().optional(), operations: z.array(z.string()).optional() }) }),
});

const TIMEOUT_MS = 20_000;
const BURST = 60;

// Node gives each address 250 ms to connect. Horizon is further away than that from much of the world.
setDefaultAutoSelectFamilyAttemptTimeout(3000);

export class HorizonSource implements ChainSource {
  private tokens = BURST;
  private refilledAt = Date.now();
  private pausedUntil = 0;

  constructor(
    private readonly baseUrl: string,
    /** Horizon allows 3,600 requests per hour per address by default. */
    private readonly requestsPerHour: number,
  ) {}

  async network() {
    const body = root.parse(await this.must('/'));
    return {
      passphrase: body.network_passphrase,
      latestLedger: body.history_latest_ledger,
      elderLedger: body.history_elder_ledger,
    };
  }

  async ledgerHash(sequence: number) {
    const body = await this.get(`/ledgers/${sequence}`);
    return body === null ? null : z.object({ hash: z.string() }).parse(body).hash;
  }

  async payments(address: string, cursor: string, limit: number) {
    const query = new URLSearchParams({
      cursor,
      order: 'asc',
      limit: String(limit),
      include_failed: 'true',
      join: 'transactions',
    });
    // An account that does not exist yet simply has no payments.
    const body = await this.get(`/accounts/${address}/payments?${query}`);
    return body === null ? [] : page.parse(body)._embedded.records;
  }

  async transactionPayments(hash: string) {
    const body = await this.must(
      `/transactions/${hash}/payments?limit=200&order=asc&include_failed=true&join=transactions`,
    );
    return page.parse(body)._embedded.records;
  }

  async latestCursor(address: string) {
    const body = await this.get(`/accounts/${address}/payments?order=desc&limit=1&include_failed=true`);
    const [latest] = body === null ? [] : page.parse(body)._embedded.records;
    return latest ? z.object({ paging_token: z.string().regex(/^\d+$/) }).parse(latest).paging_token : '0';
  }

  async account(address: string): Promise<AccountInfo | null> {
    const body = await this.get(`/accounts/${address}`);
    if (body === null) return null;
    const account = accountSchema.parse(body);
    return {
      sequence: account.sequence,
      balances: account.balances.filter((b) => b.asset_type !== 'liquidity_pool_shares')
        .map((b) => ({
          assetKey: assetKeyOf(b),
          balance: b.balance,
          authorized: b.asset_type === 'native' || b.is_authorized === true,
          room:
            b.limit === undefined
              ? null
              : formatAmount(parseAmount(b.limit) - parseAmount(b.balance) - parseAmount(b.buying_liabilities ?? '0')),
        })),
    };
  }

  async mergeAmount(operationId: string, address: string) {
    const body = effects.parse(await this.must(`/operations/${operationId}/effects?limit=200`));
    const credit = body._embedded.records.find((e) => e.type === 'account_credited' && e.account === address);
    // Merging an empty account credits nothing, so there is no effect.
    return credit?.amount ?? '0';
  }

  async submit(xdr: string): Promise<SubmitResult> {
    await this.takeToken();
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/transactions`, {
        method: 'POST',
        body: new URLSearchParams({ tx: xdr }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch {
      return { status: 'pending' };
    }
    if (response.ok) return { status: 'accepted' };
    const body = rejection.safeParse(await response.json().catch(() => null));
    if (response.status === 400 && body.success) {
      const { transaction, operations = [] } = body.data.extras.result_codes;
      return { status: 'rejected', codes: [transaction, ...operations].filter((c) => c !== undefined) };
    }
    return { status: 'pending' };
  }

  private async must(path: string): Promise<unknown> {
    const body = await this.get(path);
    if (body === null) throw new ChainUnavailable(`Horizon has no ${path.split('?')[0]}`);
    return body;
  }

  /** null on 404. Anything else that is not a normal answer throws ChainUnavailable. */
  private async get(path: string): Promise<unknown> {
    await this.takeToken();
    let response: Response;
    try {
      response = await fetch(this.baseUrl + path, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 404) return null;
      if (response.ok) return await response.json();
    } catch (error) {
      const e = error as Error & { cause?: { code?: string } };
      throw new ChainUnavailable(`Horizon request failed: ${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}`);
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'));
      this.pausedUntil = Date.now() + (seconds > 0 && seconds < 3600 ? seconds : 30) * 1000;
    }
    throw new ChainUnavailable(`Horizon answered ${response.status}`);
  }

  private async takeToken(): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.tokens = Math.min(BURST, this.tokens + ((now - this.refilledAt) * this.requestsPerHour) / 3_600_000);
      this.refilledAt = now;
      const wait = Math.max(this.pausedUntil - now, this.tokens >= 1 ? 0 : 250);
      if (wait <= 0) {
        this.tokens -= 1;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 1000)));
    }
  }
}
