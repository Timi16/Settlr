import { Controller, Get, HttpCode, Inject, Injectable, Module, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { StrKey } from '@stellar/stellar-sdk';
import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { CHAIN, type ChainSource } from '../../chain/types.js';
import { ApiError, uniqueViolation } from '../../common/errors.js';
import { text, uuid, ZBody, ZParam } from '../../common/zod.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db } from '../../database/database.module.js';
import { ingestErrors, orders, receivingAccounts, type Merchant, type ReceivingAccount } from '../../database/schema.js';
import { EpochService } from '../../sync/epoch.service.js';
import { SyncService } from '../../sync/sync.service.js';
import { CurrentMerchant } from '../auth/auth.module.js';

const newAccount = z.object({ address: z.string().trim().max(100), label: text(60) });

@Injectable()
export class AccountsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CHAIN) private readonly chain: ChainSource,
    @Inject(EpochService) private readonly epochs: EpochService,
    @Inject(SyncService) private readonly sync: SyncService,
  ) {}

  async list(merchantId: string) {
    const epoch = await this.epochs.current();
    const rows = await this.db
      .select()
      .from(receivingAccounts)
      .where(eq(receivingAccounts.merchantId, merchantId))
      .orderBy(desc(receivingAccounts.createdAt));
    const problems = await this.db
      .select({ id: ingestErrors.receivingAccountId, n: count() })
      .from(ingestErrors)
      .where(isNull(ingestErrors.resolvedAt))
      .groupBy(ingestErrors.receivingAccountId);
    const byId = new Map(problems.map((p) => [p.id, p.n]));
    return rows.map((a) => ({ ...view(a, epoch.id), unreadableRecords: byId.get(a.id) ?? 0 }));
  }

  async add(merchantId: string, address: string, label: string) {
    checkAddress(address);
    const epoch = await this.epochs.assertSameNetwork();
    if ((await this.chain.account(address)) === null) {
      throw ApiError.invalid('account_not_found', 'This account does not exist on Testnet yet. Fund it first.');
    }
    // Watching starts from now; history before this is not reconciled.
    const cursor = await this.chain.latestCursor(address);
    try {
      // Adding the same address again resumes the old record from where it stopped.
      const [row] = await this.db
        .insert(receivingAccounts)
        .values({ merchantId, epochId: epoch.id, address, label, cursor })
        .onConflictDoUpdate({
          target: [receivingAccounts.merchantId, receivingAccounts.epochId, receivingAccounts.address],
          set: { archivedAt: null, label },
        })
        .returning();
      return view(row!, epoch.id);
    } catch (error) {
      if (uniqueViolation(error) === 'one_owner_per_address') {
        throw ApiError.conflict('address_in_use', 'Another merchant is already using this address.');
      }
      throw error;
    }
  }

  async assets(merchantId: string, id: string, usdcIssuer: string) {
    const account = await this.owned(merchantId, id);
    const info = await this.chain.account(account.address);
    return (info?.balances ?? []).map((b) => ({
      assetKey: b.assetKey,
      balance: b.balance,
      canReceive: b.authorized,
      circleUsdc: b.assetKey === `USDC:${usdcIssuer}`,
    }));
  }

  async checkNow(merchantId: string, id: string) {
    const account = await this.owned(merchantId, id);
    const { status, recorded } = await this.sync.syncAccount(account.id);
    return { status, recorded };
  }

  async archive(merchantId: string, id: string) {
    await this.db.transaction(async (tx) => {
      const [account] = await tx
        .select()
        .from(receivingAccounts)
        .where(and(eq(receivingAccounts.id, id), eq(receivingAccounts.merchantId, merchantId)))
        .for('update');
      if (!account) throw ApiError.notFound('Account');
      const [open] = await tx
        .select({ n: count() })
        .from(orders)
        .where(and(eq(orders.receivingAccountId, id), inArray(orders.status, ['pending', 'needs_review']), isNull(orders.closedAt)));
      if (open!.n > 0) {
        throw ApiError.conflict('has_open_orders', 'Settle the pending and in-review orders on this account first.');
      }
      await tx.update(receivingAccounts).set({ archivedAt: new Date() }).where(eq(receivingAccounts.id, id));
    });
    return { archived: true };
  }

  async owned(merchantId: string, id: string): Promise<ReceivingAccount> {
    const [account] = await this.db
      .select()
      .from(receivingAccounts)
      .where(and(eq(receivingAccounts.id, id), eq(receivingAccounts.merchantId, merchantId)));
    if (!account) throw ApiError.notFound('Account');
    return account;
  }
}

/** Messages here must never repeat the input: it may be a secret key. */
function checkAddress(address: string): void {
  if (/^S[A-Z2-7]{55}$/.test(address)) {
    throw ApiError.invalid(
      'secret_key_submitted',
      'That is a secret key. Settlr never needs it and did not save it. Enter the public address that starts with G.',
    );
  }
  if (!StrKey.isValidEd25519PublicKey(address)) {
    throw ApiError.invalid('invalid_address', 'Enter a Stellar account address that starts with G.');
  }
}

function view(a: ReceivingAccount, currentEpochId: number) {
  return {
    id: a.id,
    address: a.address,
    label: a.label,
    archived: a.archivedAt !== null,
    networkReset: a.epochId !== currentEpochId,
    lastSyncedAt: a.lastSyncedAt,
    syncProblem: a.lastError !== null,
    createdAt: a.createdAt,
  };
}

@Controller('accounts')
class AccountsController {
  constructor(
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  list(@CurrentMerchant() m: Merchant) {
    return this.accounts.list(m.id);
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  add(@CurrentMerchant() m: Merchant, @ZBody(newAccount) body: z.output<typeof newAccount>) {
    return this.accounts.add(m.id, body.address, body.label);
  }

  @Get(':id/assets')
  assets(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string) {
    return this.accounts.assets(m.id, id, this.env.USDC_ISSUER);
  }

  @Post(':id/sync')
  @HttpCode(200)
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  sync(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string) {
    return this.accounts.checkNow(m.id, id);
  }

  @Post(':id/archive')
  @HttpCode(200)
  archive(@CurrentMerchant() m: Merchant, @ZParam('id', uuid) id: string) {
    return this.accounts.archive(m.id, id);
  }
}

@Module({ controllers: [AccountsController], providers: [AccountsService], exports: [AccountsService] })
export class AccountsModule {}
