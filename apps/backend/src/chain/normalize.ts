import { z } from 'zod';
import { parseAmount } from '../engine/money.js';
import type { IncomingTransfer, TransactionFacts } from './types.js';

const id = z.string().regex(/^\d+$/);
const asset = {
  asset_type: z.string(),
  asset_code: z.string().optional(),
  asset_issuer: z.string().optional(),
};

const transactionSchema = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  ledger: z.number().int().positive(),
  created_at: z.string(),
  successful: z.boolean(),
  source_account: z.string(),
  operation_count: z.number().int().positive(),
  memo_type: z.string(),
  memo_bytes: z.string().optional(),
  memo: z.string().optional(),
  result_xdr: z.string(),
});

const recordSchema = z.object({
  id,
  type: z.string(),
  transaction_hash: z.string().regex(/^[0-9a-f]{64}$/),
  transaction_successful: z.boolean(),
  transaction: z.unknown(),
});

const paymentSchema = z.object({ ...asset, from: z.string(), to: z.string(), amount: z.string() });
const createSchema = z.object({ funder: z.string(), account: z.string(), starting_balance: z.string() });
const mergeSchema = z.object({ account: z.string(), into: z.string() });
const invokeSchema = z.object({
  asset_balance_changes: z
    .array(z.object({ ...asset, type: z.string(), from: z.string().optional(), to: z.string().optional(), amount: z.string() }))
    .nullish(),
});

export function assetKeyOf(a: { asset_type: string; asset_code?: string; asset_issuer?: string }): string {
  if (a.asset_type === 'native') return 'XLM';
  if (!a.asset_code || !a.asset_issuer) throw new Error('Asset has no code or issuer.');
  // A failed, malformed operation can carry an impossible code.
  if (!/^[A-Za-z0-9]{1,12}$/.test(a.asset_code)) throw new Error('Asset code is malformed.');
  return `${a.asset_code}:${a.asset_issuer}`;
}

/** Memo text that is safe to store and show, or null. The raw bytes are always kept separately. */
export function cleanMemo(bytesBase64: string | undefined): string | null {
  if (bytesBase64 === undefined) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(bytesBase64, 'base64'));
    // Control, format, surrogate, private-use and unassigned characters can hide or reorder text.
    return /\p{C}/u.test(text) ? null : text;
  } catch {
    return null;
  }
}

/** The cursor position of a record. Without it the feed cannot be followed, so this must not be skipped. */
export function pagingToken(record: unknown): string {
  return z.object({ paging_token: id }).parse(record).paging_token;
}

export function transactionOf(record: unknown): TransactionFacts {
  const outer = recordSchema.parse(record);
  const tx = transactionSchema.parse(outer.transaction);
  if (tx.hash !== outer.transaction_hash || tx.successful !== outer.transaction_successful) {
    throw new Error('Record and transaction disagree.');
  }
  const closedAt = new Date(tx.created_at);
  if (Number.isNaN(closedAt.getTime())) throw new Error('Transaction has no valid time.');
  return {
    hash: tx.hash,
    ledger: tx.ledger,
    closedAt,
    successful: tx.successful,
    sourceAccount: tx.source_account,
    operationCount: tx.operation_count,
    memoType: tx.memo_type,
    memoBytes: tx.memo_bytes ?? null,
    memo: tx.memo_type === 'text' ? cleanMemo(tx.memo_bytes) : (tx.memo ?? null),
    resultXdr: tx.result_xdr,
    raw: outer.transaction,
  };
}

/**
 * Transfers a record brings into `address`. Empty when the record is outgoing, internal, or not a credit.
 * `mergeAmount` supplies the figure that Horizon omits from account merges.
 */
export async function incomingTransfers(
  record: unknown,
  address: string,
  mergeAmount: (operationId: string) => Promise<string>,
): Promise<IncomingTransfer[]> {
  const r = recordSchema.parse(record);
  const opId = BigInt(r.id);
  const base = { opId, opIndex: Number(opId & 0xfffn), subIndex: 0, opType: r.type, raw: withoutLinks(record) };

  switch (r.type) {
    case 'payment':
    case 'path_payment_strict_send':
    case 'path_payment_strict_receive': {
      const p = paymentSchema.parse(record);
      if (p.to !== address || p.from === address) return [];
      return [{ ...base, from: p.from, assetKey: assetKeyOf(p), amount: parseAmount(p.amount) }];
    }
    case 'create_account': {
      const c = createSchema.parse(record);
      if (c.account !== address || c.funder === address) return [];
      return [{ ...base, from: c.funder, assetKey: 'XLM', amount: parseAmount(c.starting_balance) }];
    }
    case 'account_merge': {
      const m = mergeSchema.parse(record);
      if (m.into !== address || m.account === address) return [];
      const amount = r.transaction_successful ? parseAmount(await mergeAmount(r.id)) : 0n;
      return [{ ...base, from: m.account, assetKey: 'XLM', amount }];
    }
    case 'invoke_host_function': {
      const changes = invokeSchema.parse(record).asset_balance_changes ?? [];
      return changes.flatMap((change, subIndex) =>
        change.to === address && change.from !== address
          ? [{ ...base, subIndex, from: change.from ?? null, assetKey: assetKeyOf(change), amount: parseAmount(change.amount) }]
          : [],
      );
    }
    default:
      throw new Error(`Unknown record type ${r.type.slice(0, 40)}.`);
  }
}

function withoutLinks(record: unknown): unknown {
  const { _links, transaction, ...rest } = record as Record<string, unknown>;
  return rest;
}
