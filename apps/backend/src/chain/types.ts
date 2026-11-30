/** Everything Settlr asks of the network. Only `horizon.ts` knows how the answers are fetched. */
export interface ChainSource {
  network(): Promise<{ passphrase: string; latestLedger: number; elderLedger: number }>;
  /** null when the ledger does not exist. */
  ledgerHash(sequence: number): Promise<string | null>;
  /** Payment-like records touching the account, oldest first, failed ones included. */
  payments(address: string, cursor: string, limit: number): Promise<unknown[]>;
  /** Every payment-like record in one transaction. */
  transactionPayments(hash: string): Promise<unknown[]>;
  /** Cursor of the newest record, so watching starts from now. */
  latestCursor(address: string): Promise<string>;
  /** null when the account does not exist. */
  account(address: string): Promise<AccountInfo | null>;
  /** Amount credited by an account merge, which the payment record leaves out. */
  mergeAmount(operationId: string, address: string): Promise<string>;
  /** Sends a signed transaction. Sending the same one again is harmless. */
  submit(xdr: string): Promise<SubmitResult>;
}

/** pending: the network has not said yet, so it may still go through. */
export type SubmitResult = { status: 'accepted' } | { status: 'pending' } | { status: 'rejected'; codes: string[] };

export type AccountInfo = {
  sequence: string;
  balances: {
    assetKey: string;
    balance: string;
    authorized: boolean;
    /** How much more the account can accept. null for XLM. */
    room: string | null;
  }[];
};

/** Injection token. */
export const CHAIN = Symbol('CHAIN');

/** The network did not answer properly. Safe to retry. */
export class ChainUnavailable extends Error {}

export type TransactionFacts = {
  hash: string;
  ledger: number;
  closedAt: Date;
  successful: boolean;
  sourceAccount: string;
  operationCount: number;
  memoType: string;
  memoBytes: string | null;
  memo: string | null;
  resultXdr: string;
  raw: unknown;
};

export type IncomingTransfer = {
  opId: bigint;
  opIndex: number;
  subIndex: number;
  opType: string;
  from: string | null;
  assetKey: string;
  amount: bigint;
  raw: unknown;
};
