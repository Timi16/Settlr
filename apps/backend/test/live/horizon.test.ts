import { expect, it } from 'vitest';
import { HorizonSource } from '../../src/chain/horizon.js';
import { incomingTransfers, pagingToken, transactionOf } from '../../src/chain/normalize.js';

const source = new HorizonSource('https://horizon-testnet.stellar.org', 3600);

/** Fails when Horizon stops sending what Settlr reads. */
it('reads recent live records of every type without error', async () => {
  const response = await fetch('https://horizon-testnet.stellar.org/payments?order=desc&limit=200&include_failed=true&join=transactions');
  const { _embedded } = (await response.json()) as { _embedded: { records: Record<string, string>[] } };
  const seen = new Map<string, number>();
  let refused = 0;
  for (const record of _embedded.records) {
    pagingToken(record);
    transactionOf(record);
    const to = record.to ?? record.account ?? record.into ?? 'G';
    const target = record.type === 'account_merge' ? record.into! : record.type === 'create_account' ? record.account! : to;
    try {
      await incomingTransfers(record, target, (id) => source.mergeAmount(id, target));
    } catch (error) {
      // Only malformed failed operations may be refused.
      expect(record.transaction_successful, String(error)).toBe(false);
      refused++;
    }
    seen.set(record.type!, (seen.get(record.type!) ?? 0) + 1);
  }
  console.log(Object.fromEntries(seen), 'refused', refused);
  expect(seen.get('payment')).toBeGreaterThan(0);
}, 120_000);

it('a cursor beyond the latest ledger still looks like a quiet account', async () => {
  const { latestLedger } = await source.network();
  const [record] = (await (await fetch('https://horizon-testnet.stellar.org/payments?order=desc&limit=1')).json() as any)._embedded.records;
  const future = ((BigInt(latestLedger) + 1_000_000n) << 32n).toString();
  expect(await source.payments(record.source_account, future, 10)).toEqual([]);
}, 60_000);
