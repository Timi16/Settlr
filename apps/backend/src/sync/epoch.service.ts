import { Inject, Injectable } from '@nestjs/common';
import { Networks } from '@stellar/stellar-sdk';
import { eq, isNull, sql } from 'drizzle-orm';
import { CHAIN, type ChainSource } from '../chain/types.js';
import { DB, type Db } from '../database/database.module.js';
import { networkEpochs, receivingAccounts } from '../database/schema.js';

export type Epoch = typeof networkEpochs.$inferSelect;

/** Testnet was wiped and restarted. Syncing must stop until an operator opens a new epoch. */
export class NetworkReset extends Error {}

/** Nodes behind Horizon may briefly disagree by a few ledgers. */
const LAG_ALLOWANCE = 1000;
const CHECK_EVERY_MS = 30_000;

/**
 * After a Testnet reset, Horizon answers old cursors with an empty list and HTTP 200, so a reset
 * looks exactly like a quiet account. This service tells the two apart.
 */
@Injectable()
export class EpochService {
  private checkedAt = 0;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CHAIN) private readonly chain: ChainSource,
  ) {}

  /** The open epoch, created on first use. */
  async current(): Promise<Epoch> {
    const open = await this.find();
    if (open) return open;
    await this.open(this.db);
    return (await this.find())!;
  }

  /** Throws NetworkReset when the network is not the one this epoch began on. */
  async assertSameNetwork(): Promise<Epoch> {
    const epoch = await this.current();
    if (epoch.resetDetectedAt) throw new NetworkReset('Testnet was reset.');
    if (Date.now() - this.checkedAt < CHECK_EVERY_MS) return epoch;

    const network = await this.network();
    let same = network.latestLedger >= epoch.lastLedger - LAG_ALLOWANCE;
    let checkpoint = { ledger: epoch.checkLedger, hash: epoch.checkLedgerHash };
    if (same) {
      const hash = await this.chain.ledgerHash(checkpoint.ledger);
      const trimmed = hash === null && checkpoint.ledger < network.elderLedger;
      if (trimmed) {
        // Horizon dropped old history. Move the checkpoint forward.
        checkpoint = await this.checkpointAt(network.latestLedger);
      } else {
        same = hash === checkpoint.hash;
      }
    }
    if (!same) {
      await this.db.update(networkEpochs).set({ resetDetectedAt: new Date() }).where(eq(networkEpochs.id, epoch.id));
      throw new NetworkReset('Testnet was reset.');
    }
    await this.db
      .update(networkEpochs)
      .set({
        lastLedger: sql`greatest(${networkEpochs.lastLedger}, ${network.latestLedger})`,
        checkLedger: checkpoint.ledger,
        checkLedgerHash: checkpoint.hash,
      })
      .where(eq(networkEpochs.id, epoch.id));
    this.checkedAt = Date.now();
    return epoch;
  }

  /** Operator action after a reset: closes the epoch, stops its accounts, opens a new one. */
  async startNew(): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [epoch] = await tx.select().from(networkEpochs).where(isNull(networkEpochs.endedAt)).for('update');
      if (epoch) {
        await tx.update(receivingAccounts).set({ archivedAt: new Date() }).where(
          sql`${receivingAccounts.epochId} = ${epoch.id} and ${receivingAccounts.archivedAt} is null`,
        );
        await tx.update(networkEpochs).set({ endedAt: new Date() }).where(eq(networkEpochs.id, epoch.id));
      }
      await this.open(tx);
    });
    this.checkedAt = 0;
  }

  async heartbeat(): Promise<void> {
    await this.db.update(networkEpochs).set({ workerSeenAt: new Date() }).where(isNull(networkEpochs.endedAt));
  }

  private async find(): Promise<Epoch | undefined> {
    const [epoch] = await this.db.select().from(networkEpochs).where(isNull(networkEpochs.endedAt));
    return epoch;
  }

  private async open(db: Pick<Db, 'insert'>): Promise<void> {
    const { latestLedger } = await this.network();
    const checkpoint = await this.checkpointAt(latestLedger);
    await db
      .insert(networkEpochs)
      .values({
        network: 'testnet',
        checkLedger: checkpoint.ledger,
        checkLedgerHash: checkpoint.hash,
        lastLedger: latestLedger,
      })
      .onConflictDoNothing();
  }

  private async checkpointAt(latest: number) {
    const ledger = Math.max(latest - 10, 1);
    const hash = await this.chain.ledgerHash(ledger);
    if (!hash) throw new Error(`Ledger ${ledger} is not available.`);
    return { ledger, hash };
  }

  private async network() {
    const network = await this.chain.network();
    if (network.passphrase !== Networks.TESTNET) throw new Error('Refusing to run: this is not Stellar Testnet.');
    return network;
  }
}
