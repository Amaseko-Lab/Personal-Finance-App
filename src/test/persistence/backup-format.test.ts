import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { openPersistence } from '../../persistence/open';
import { exportBackup, exportBackupJSON, restoreBackupJSON, restoreBackup, BACKUP_FORMAT_VERSION } from '../../persistence/backup';
import { BackupError } from '../../persistence/errors';
import type { PersistenceStore } from '../../persistence/sqlite-repos';
import { acceptanceSeed, seedStore, money } from './spike-fixtures';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';

/**
 * Spike §14/§16 — backup format is self-describing (format + schema version),
 * lossless for money, and restore is faithful; garbage/unknown versions are
 * rejected, never half-applied.
 */
describe('backup format & restore guards (§14, §16)', () => {
  async function open(): Promise<PersistenceStore> {
    const conn = await openNodeConnection();
    const { store } = await openPersistence(conn);
    return store;
  }

  it('exports explicit format/schema metadata and serializes money losslessly', async () => {
    const store = await open();
    try {
      await seedStore(store, acceptanceSeed());
      const backup = await exportBackup(store, { created: '2026-08-01T00:00:00Z' });
      expect(backup.formatVersion).toBe(BACKUP_FORMAT_VERSION);
      expect(backup.schemaVersion).toBe(2);
      expect(backup.created).toBe('2026-08-01T00:00:00Z');
      expect(backup.currency).toBe('USD');
      // Money is exact strings, no formatted currency involved.
      const salary = backup.transactions.find((t) => t.id === 't-salary')!;
      expect(salary.amount).toEqual({ minorUnits: '500000', currency: 'USD' });
      expect(backup.transactions.find((t) => t.id === 't-transfer-out')!.transferId).toBe('tr-1');
      const split = backup.transactions.find((t) => t.id === 't-split')!;
      expect(split.splits).toEqual([
        { categoryId: 'cat-dining', amount: { minorUnits: '-6000', currency: 'USD' } },
        { categoryId: 'cat-entertainment', amount: { minorUnits: '-4000', currency: 'USD' } },
      ]);
    } finally {
      await store.close();
    }
  });

  it('round-trips through the JSON string form and rebuilds identical results', async () => {
    const store = await open();
    try {
      await seedStore(store, acceptanceSeed());
      const json = await exportBackupJSON(store);
      const restored = await open();
      try {
        await restoreBackupJSON(restored, json);
        const txs = await restored.transactions.list();
        expect(txs.length).toBe(5);
        for (const t of await store.transactions.list()) {
          expect(txs.find((x) => x.id === t.id)!.amount.equals(t.amount)).toBe(true);
        }
      } finally {
        await restored.close();
      }
    } finally {
      await store.close();
    }
  });

  it('rejects invalid JSON and wrong format versions', async () => {
    const store = await open();
    try {
      await expect(restoreBackupJSON(store, '{not json')).rejects.toBeInstanceOf(BackupError);
      await expect(
        restoreBackup(store, { formatVersion: 999, transactions: [], budgetAssignments: [] }),
      ).rejects.toBeInstanceOf(BackupError);
    } finally {
      await store.close();
    }
  });

  it('restores into a store that already has data, replacing it atomically', async () => {
    const store = await open();
    try {
      const checking = createAccount({ id: 'a1', name: 'Checking', type: 'checking' });
      await store.accounts.save(checking);
      await store.transactions.save(
        createTransaction({ id: 'old', accountId: 'a1', date: '2026-01-01', amount: money('-1.00'), kind: 'expense', categoryId: 'c' }),
      );
      const backup = await exportBackup(store);
      // Mutate after export to prove restore overwrites.
      await store.transactions.save(
        createTransaction({ id: 'later', accountId: 'a1', date: '2026-02-01', amount: money('-2.00'), kind: 'expense', categoryId: 'c' }),
      );
      await restoreBackup(store, backup);
      const txs = await store.transactions.list();
      expect(txs.map((t) => t.id)).toEqual(['old']); // 'later' gone; 'old' preserved as-is
      expect(txs[0]!.amount.equals(money('-1.00'))).toBe(true);
    } finally {
      await store.close();
    }
  });
});