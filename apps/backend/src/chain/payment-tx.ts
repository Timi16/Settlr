import { Account, Asset, Memo, Networks, Operation, TransactionBuilder, FeeBumpTransaction } from '@stellar/stellar-sdk';
import { formatAmount, parseAmount } from '../engine/money.js';

export type PaymentTerms = { destination: string; assetKey: string; amount: bigint; memo: string };

const FEE = '10000'; // stroops; the most it may cost, not what it usually does
const TIMEOUT_SECONDS = 300;

function assetOf(key: string): Asset {
  const [code, issuer] = key.split(':');
  return issuer ? new Asset(code!, issuer) : Asset.native();
}

/** The exact payment an order asks for, unsigned. Only the customer's wallet can sign it. */
export function buildPayment(from: string, sequence: string, terms: PaymentTerms): string {
  return new TransactionBuilder(new Account(from, sequence), { fee: FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: terms.destination, asset: assetOf(terms.assetKey), amount: formatAmount(terms.amount) }))
    .addMemo(Memo.text(terms.memo))
    .setTimeout(TIMEOUT_SECONDS)
    .build()
    .toXDR();
}

/** True only for a signed transaction that is exactly the payment above, so this server relays nothing else. */
export function isThisPayment(xdr: string, terms: PaymentTerms): boolean {
  try {
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    if (tx instanceof FeeBumpTransaction || tx.signatures.length === 0 || tx.operations.length !== 1) return false;
    const [op] = tx.operations;
    return (
      op!.type === 'payment' &&
      op!.destination === terms.destination &&
      op!.asset.equals(assetOf(terms.assetKey)) &&
      parseAmount(op!.amount) === terms.amount &&
      tx.memo.type === 'text' &&
      // The SDK gives text memos as bytes once decoded.
      Buffer.from(tx.memo.value as string | Uint8Array).toString('utf8') === terms.memo
    );
  } catch {
    return false;
  }
}

const REASONS: Record<string, string> = {
  op_underfunded: 'Your wallet does not have enough to send this amount.',
  op_src_no_trust: 'Your wallet does not hold this asset.',
  op_src_not_authorized: 'Your wallet is not allowed to send this asset.',
  op_no_trust: 'The shop’s account cannot receive this asset right now. Contact them.',
  op_no_destination: 'The shop’s account does not exist right now. Contact them.',
  op_line_full: 'The shop’s account cannot receive any more of this asset. Contact them.',
  tx_bad_seq: 'Your wallet was used while you were paying. Try again.',
  tx_too_late: 'That took too long to approve. Try again.',
  tx_bad_auth: 'The payment was not signed by the right wallet. Check your wallet and try again.',
  tx_insufficient_balance: 'Your wallet does not have enough XLM for the network fee.',
  tx_insufficient_fee: 'The network is busy. Try again in a minute.',
};

/** A sentence a customer can act on. */
export function explainRejection(codes: string[]): string {
  for (const code of [...codes].reverse()) if (REASONS[code]) return REASONS[code];
  return 'The network did not accept this payment. Nothing was sent.';
}
