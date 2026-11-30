import { bigint, boolean, integer, json, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { Check } from '../engine/evaluate.js';
import { OUTCOMES } from '../engine/evaluate.js';

/**
 * Typed queries only. The database itself, with every constraint and trigger, is defined in
 * `migrations/`. A test compares the two.
 */
const at = (name: string) => timestamp(name, { withTimezone: true });
const stroops = (name: string) => bigint(name, { mode: 'bigint' });
const now = (name: string) => at(name).notNull().defaultNow();
const pk = () => uuid('id').primaryKey().defaultRandom();

export const orderStatus = pgEnum('order_status', ['pending', 'paid', 'needs_review', 'cancelled']);
export const transferOutcome = pgEnum('transfer_outcome', OUTCOMES);

export const authUsers = pgTable('auth_users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: now('created_at'),
  updatedAt: now('updated_at'),
});
export const authSessions = pgTable('auth_sessions', {
  id: text('id').primaryKey(),
  expiresAt: at('expires_at').notNull(),
  token: text('token').notNull(),
  createdAt: now('created_at'),
  updatedAt: now('updated_at'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull(),
});
export const authAccounts = pgTable('auth_accounts', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: at('access_token_expires_at'),
  refreshTokenExpiresAt: at('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: now('created_at'),
  updatedAt: now('updated_at'),
});
export const authVerifications = pgTable('auth_verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: at('expires_at').notNull(),
  createdAt: now('created_at'),
  updatedAt: now('updated_at'),
});

export const merchants = pgTable('merchants', {
  id: pk(),
  userId: text('user_id').notNull(),
  businessName: text('business_name').notNull(),
  createdAt: now('created_at'),
});

export const networkEpochs = pgTable('network_epochs', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  network: text('network').notNull(),
  startedAt: now('started_at'),
  endedAt: at('ended_at'),
  checkLedger: bigint('check_ledger', { mode: 'number' }).notNull(),
  checkLedgerHash: text('check_ledger_hash').notNull(),
  lastLedger: bigint('last_ledger', { mode: 'number' }).notNull(),
  resetDetectedAt: at('reset_detected_at'),
  workerSeenAt: at('worker_seen_at'),
});

export const receivingAccounts = pgTable('receiving_accounts', {
  id: pk(),
  merchantId: uuid('merchant_id').notNull(),
  epochId: integer('epoch_id').notNull(),
  address: text('address').notNull(),
  label: text('label').notNull(),
  archivedAt: at('archived_at'),
  cursor: text('cursor').notNull(),
  lastSyncedAt: at('last_synced_at'),
  lastError: text('last_error'),
  createdAt: now('created_at'),
});

export const orders = pgTable('orders', {
  id: pk(),
  publicId: text('public_id').notNull(),
  reference: text('reference').notNull(),
  payToken: text('pay_token').notNull(),
  clientKey: uuid('client_key'),
  merchantId: uuid('merchant_id').notNull(),
  receivingAccountId: uuid('receiving_account_id').notNull(),
  receivingAddress: text('receiving_address').notNull(),
  assetKey: text('asset_key').notNull(),
  amount: stroops('amount_stroops').notNull(),
  label: text('label'),
  dueAt: at('due_at'),
  cancelledAt: at('cancelled_at'),
  closedAt: at('closed_at'),
  status: orderStatus('status').notNull().default('pending'),
  paidTransferId: uuid('paid_transfer_id'),
  paidOutcome: transferOutcome('paid_outcome'),
  createdAt: now('created_at'),
});

export const transactions = pgTable('transactions', {
  hash: text('hash').primaryKey(),
  epochId: integer('epoch_id').notNull(),
  ledger: bigint('ledger', { mode: 'number' }).notNull(),
  closedAt: at('closed_at').notNull(),
  successful: boolean('successful').notNull(),
  sourceAccount: text('source_account').notNull(),
  operationCount: integer('operation_count').notNull(),
  memoType: text('memo_type').notNull(),
  memo: text('memo'),
  memoBytes: text('memo_bytes'),
  resultXdr: text('result_xdr').notNull(),
  raw: json('raw').notNull(),
  fetchedAt: now('fetched_at'),
});

export const transfers = pgTable('transfers', {
  id: pk(),
  txHash: text('tx_hash').notNull(),
  opIndex: integer('op_index').notNull(),
  subIndex: integer('sub_index').notNull().default(0),
  opId: bigint('op_id', { mode: 'bigint' }).notNull(),
  txSuccessful: boolean('tx_successful').notNull(),
  receivingAccountId: uuid('receiving_account_id').notNull(),
  opType: text('op_type').notNull(),
  fromAddress: text('from_address'),
  assetKey: text('asset_key').notNull(),
  amount: stroops('amount_stroops').notNull(),
  orderId: uuid('order_id'),
  outcome: transferOutcome('outcome').notNull(),
  matchMethod: text('match_method').$type<'exact' | 'normalized'>(),
  manualOrderId: uuid('manual_order_id'),
  dismissedAt: at('dismissed_at'),
  raw: json('raw').notNull(),
  createdAt: now('created_at'),
});

export const verificationResults = pgTable('verification_results', {
  id: pk(),
  transferId: uuid('transfer_id').notNull(),
  engineVersion: text('engine_version').notNull(),
  outcome: transferOutcome('outcome').notNull(),
  checks: jsonb('checks').$type<Check[]>().notNull(),
  evaluatedAt: now('evaluated_at'),
});

export const resolutions = pgTable('resolutions', {
  id: pk(),
  merchantId: uuid('merchant_id').notNull(),
  transferId: uuid('transfer_id'),
  orderId: uuid('order_id'),
  action: text('action').$type<'linked' | 'dismissed' | 'closed_with_exception' | 'reopened' | 'cancelled'>().notNull(),
  note: text('note').notNull(),
  actor: text('actor').notNull(),
  createdAt: now('created_at'),
});

export const ingestErrors = pgTable('ingest_errors', {
  id: pk(),
  receivingAccountId: uuid('receiving_account_id').notNull(),
  pagingToken: text('paging_token').notNull(),
  rawText: text('raw_text').notNull(),
  error: text('error').notNull(),
  resolvedAt: at('resolved_at'),
  createdAt: now('created_at'),
});

export type Merchant = typeof merchants.$inferSelect;
export type ReceivingAccount = typeof receivingAccounts.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type Transfer = typeof transfers.$inferSelect;
