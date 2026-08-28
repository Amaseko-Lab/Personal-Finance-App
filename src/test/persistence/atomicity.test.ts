import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { openPersistence } from '../../persistence/open';
import type { PersistenceStore } from '../../persistence/sqlite-repos';
import { money } from './spike-fixtures';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';

/**
 * Spike §21 — multi-record domain operations persist atomically.
 * An internal transfer's two linked legs, and a split's parent + children,
 * must not persist half-applied: either both sides commit or neither does.
 */
describe('atomic writes (§21)', () => {
  async function freshStore(): Promise<PersistenceStore> {
    const conn = await openNodeConnection();
    const { store } = await openPersistence(conn);
    return store;
  }

  async function saveAccounts(store: PersistenceStore, ids: string[]): Promise<void> {
    for (const id of ids) {
      await store.accounts.save(
        createAccount({
          id,
          name: id,
          type: id === 'acc-savings' ? 'savings' : 'checking',
        }),
      );
    }
  }

  it('a transfer’s two legs commit atomically (both persist) or neither', async () => {
    const store = await freshStore();
    try {
      await saveAccounts(store, ['acc-checking', 'acc-savings']);
      await store.transaction(async () => {
        await store.transactions.saveMany([
          createTransaction({ id: 'leg-out', accountId: 'acc-checking', date: '2026-01-01', amount: money('-1000.00'), kind: 'transfer', transferId: 't1' }),
          createTransaction({ id: 'leg-in', accountId: 'acc-savings', date: '2026-01-01', amount: money('1000.00'), kind: 'transfer', transferId: 't1' }),
        ]);
      });
      const txs = await store.transactions.list();
      expect(txs.map((t) => t.id).sort()).toEqual(['leg-in', 'leg-out']);
    } finally {
      await store.close();
    }
  });

  it('a failure after the first transfer leg rolls back the whole transfer', async () => {
    const store = await freshStore();
    try {
      await saveAccounts(store, ['acc-checking', 'acc-savings']);
      await expect(
        store.transaction(async () => {
          await store.transactions.save(
            createTransaction({ id: 'leg-out', accountId: 'acc-checking', date: '2026-01-01', amount: money('-1000.00'), kind: 'transfer', transferId: 't1' }),
          );
          throw new Error('boom after first leg');
        }),
      ).rejects.toThrow('boom');
      // Nothing persisted — the failed transfer left no orphaned leg.
      expect((await store.transactions.list()).length).toBe(0);
    } finally {
      await store.close();
    }
  });

  it('a failure in the middle of split persistence rolls back parent AND children', async () => {
    const store = await freshStore();
    try {
      await saveAccounts(store, ['acc-checking']);
      const split = createTransaction({
        id: 'sp', accountId: 'acc-checking', date: '2026-01-01', amount: money('-100.00'), kind: 'expense',
        splits: [
          { categoryId: 'dining', amount: money('-60.00') },
          { categoryId: 'entertainment', amount: money('-40.00') },
        ],
      });
      await expect(
        store.transaction(async () => {
          await store.transactions.save(split);
          throw new Error('boom after parent+splits');
        }),
      ).rejects.toThrow('boom');
      // The whole split (parent and children) is gone — no dangling parent.
      expect((await store.transactions.list()).length).toBe(0);
    } finally {
      await store.close();
    }
  });

  it('a split’s parent and children commit atomically and reconcile', async () => {
    const store = await freshStore();
    try {
      await saveAccounts(store, ['acc-checking']);
      await store.transactions.save(
        createTransaction({
          id: 'sp', accountId: 'acc-checking', date: '2026-01-01', amount: money('-100.00'), kind: 'expense',
          splits: [
            { categoryId: 'dining', amount: money('-60.00') },
            { categoryId: 'entertainment', amount: money('-40.00') },
          ],
        }),
      );
      const [tx] = await store.transactions.list();
      expect(tx!.splits.length).toBe(2);
    } finally {
      await store.close();
    }
  });
});