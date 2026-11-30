import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { authUsers, merchants, orders, receivingAccounts, transfers } from '../../src/database/schema.js';
import { parseAmount } from '../../src/engine/money.js';
import { newOrderId, newReference } from '../../src/engine/reference.js';
import { EpochService } from '../../src/sync/epoch.service.js';
import { SyncService } from '../../src/sync/sync.service.js';
import { freshDatabase } from './database.js';
import { FakeChain, newAddress } from './fake-chain.js';

/** Sync engine wired to a fake ledger and a real database. */
export async function world() {
  const database = await freshDatabase();
  const { db } = database;
  const chain = new FakeChain();
  const services = () => {
    const epochs = new EpochService(db, chain);
    return { epochs, sync: new SyncService(db, chain, epochs) };
  };
  const { epochs, sync } = services();
  const epoch = await epochs.current();

  return {
    ...database, chain, epochs, sync, epoch, services,
    async merchant() {
      const userId = randomUUID();
      await db.insert(authUsers).values({ id: userId, name: 'Shop', email: `${userId}@example.com` });
      return (await db.insert(merchants).values({ userId, businessName: 'Shop' }).returning())[0]!;
    },
    async account(merchantId: string, address = newAddress(), epochId = epoch.id) {
      return (
        await db
          .insert(receivingAccounts)
          .values({ merchantId, epochId, address, label: 'Till', cursor: await chain.latestCursor(address) })
          .returning()
      )[0]!;
    },
    async order(account: { id: string; merchantId: string; address: string }, amount = '10', assetKey = 'XLM') {
      return (
        await db
          .insert(orders)
          .values({
            publicId: newOrderId(), reference: newReference(), payToken: randomBytes(16).toString('base64url'),
            merchantId: account.merchantId, receivingAccountId: account.id, receivingAddress: account.address,
            assetKey, amount: parseAmount(amount),
          })
          .returning()
      )[0]!;
    },
    async orderNow(id: string) {
      return (await db.select().from(orders).where(eq(orders.id, id)))[0]!;
    },
    async transfersOf(accountId: string) {
      return db.select().from(transfers).where(eq(transfers.receivingAccountId, accountId)).orderBy(transfers.opId, transfers.subIndex);
    },
    async outcomes(accountId: string) {
      return (await this.transfersOf(accountId)).map((t) => t.outcome);
    },
  };
}
export type World = Awaited<ReturnType<typeof world>>;
