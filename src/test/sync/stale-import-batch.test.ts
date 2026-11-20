import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, type BackupData, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { SyncEngine } from '../../sync/engine';
import { parseRecoveryCode } from '../../sync/recovery-code';
import { MemorySyncStateStorage } from '../../sync/state';
import { FakeDriveAccount } from './fake-drive';

const NOW = new Date('2026-10-08T09:00:00.000Z');
const opened: Store[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((s) => s.close()));
});

async function engineFor(account: FakeDriveAccount, store: Store, tamper?: (b: BackupData) => BackupData) {
  const engine = new SyncEngine({
    source: {
      exportSnapshot: async () => {
        const backup = await store.backup.export();
        return tamper ? tamper(backup) : backup;
      },
      restoreSnapshot: (backup) => store.backup.restore(backup),
    },
    drive: account.client(),
    storage: new MemorySyncStateStorage(),
    now: () => NOW,
    onDataReplaced: () => {},
  });
  await engine.setToken({ accessToken: 'token', expiresAt: NOW.getTime() + 3_600_000 }, 'me@example.com');
  return engine;
}

describe('sync with a snapshot that carries a stale import batch', () => {
  it('keeping the other device’s data restores it with recomputed counters', async () => {
    const account = new FakeDriveAccount();
    const a = await createMemoryStore();
    const b = await createMemoryStore();
    opened.push(a, b);
    await a.accounts.create(createAccount({ id: 'acc', name: 'Checking', type: 'checking', currency: 'USD' }));
    const row = (id: string, cents: bigint, n: number) => ({
      transaction: createTransaction({
        id, accountId: 'acc', date: '2026-09-01', amount: Money.fromMinorUnits(cents, 'USD'),
        kind: cents > 0n ? 'income' : 'expense', status: 'cleared',
      }),
      provenance: { sourceRecord: n, sourceLine: n + 1, dedupeKey: `k${n}` },
    });
    await a.importBatches.commit({
      batch: { id: 'b1', accountId: 'acc', sourceName: 'bank.csv', adapterVersion: 'v1', importedAt: 1, acceptedCount: 2, acceptedTotalCents: 600n, currency: 'USD' },
      rows: [row('i1', 1000n, 1), row('i2', -400n, 2)],
    });
    // What an older version uploaded after a delete: one row gone, counters not updated.
    const stale = (backup: BackupData): BackupData => ({
      ...backup,
      transactions: backup.transactions.filter((t) => t.id !== 'i2'),
      importRows: (backup.importRows ?? []).filter((r) => r.transactionId !== 'i2'),
    });
    const engineA = await engineFor(account, a, stale);
    const code = await engineA.createVault();
    const engineB = await engineFor(account, b);
    await engineB.joinVault(await parseRecoveryCode(code));
    // Joining already restored the stale snapshot through the same path.
    expect(await b.importBatches.get('b1')).toMatchObject({ acceptedCount: 1, acceptedTotalCents: 1000n });
    // Now both devices change, so B must choose; keep A's (stale-carrying) data.
    await a.accounts.create(createAccount({ id: 'from-a', name: 'From A', type: 'checking', currency: 'USD' }));
    await engineA.sync();
    await b.accounts.create(createAccount({ id: 'from-b', name: 'From B', type: 'checking', currency: 'USD' }));
    await engineB.sync();
    expect(engineB.status().phase).toBe('conflict');
    await engineB.resolveConflict('other-device');
    expect(engineB.status().phase).toBe('synced');
    expect((await b.importBatches.get('b1'))).toMatchObject({ acceptedCount: 1, acceptedTotalCents: 1000n });
    await b.importBatches.undo('b1');
    expect(await b.transactions.list()).toEqual([]);
  });
});
