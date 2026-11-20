/**
 * An import batch's accepted_count / accepted_total_cents are DERIVED from the
 * rows it owns. Older versions let deleting an imported transaction leave them
 * stale, so restore recomputes them and opening the store repairs them.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { BackupError, createMemoryStore, createStore, validateBackup, type Store } from '../../store';
import { repairImportBatchCounters } from '../../store/store';
import { openNodeConnection } from '../../persistence/node/open-node';
import type { SqliteConnection } from '../../persistence/connection';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';

let stores: Store[] = [];
afterEach(async () => {
  await Promise.all(stores.map((s) => s.close()));
  stores = [];
});

const row = (id: string, cents: bigint, n: number) => ({
  transaction: createTransaction({
    id,
    accountId: 'a',
    date: '2026-09-01',
    amount: Money.fromMinorUnits(cents, 'USD'),
    kind: cents > 0n ? 'income' : 'expense',
    status: 'cleared',
  }),
  provenance: { sourceRecord: n, sourceLine: n + 1, dedupeKey: `k${n}` },
});

async function seed(store: Store): Promise<void> {
  await store.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));
  await store.importBatches.commit({
    batch: {
      id: 'b1', accountId: 'a', sourceName: 'bank.csv', adapterVersion: 'bank-v1',
      importedAt: 1, acceptedCount: 3, acceptedTotalCents: 2500n, currency: 'USD',
    },
    rows: [row('i1', 10000n, 1), row('i2', -5000n, 2), row('i3', -2500n, 3)],
  });
  await store.importBatches.commit({
    batch: {
      id: 'b2', accountId: 'a', sourceName: 'ok.csv', adapterVersion: 'bank-v1',
      importedAt: 2, acceptedCount: 1, acceptedTotalCents: 700n, currency: 'USD',
    },
    rows: [{ ...row('j1', 700n, 1), provenance: { sourceRecord: 1, sourceLine: 2, dedupeKey: 'kj1' } }],
  });
}

async function memory(): Promise<Store> {
  const s = await createMemoryStore();
  stores.push(s);
  await seed(s);
  return s;
}

/** A backup as an older version would have written it after deleting i2: row and transaction gone, counters stale. */
async function staleBackup(): Promise<any> {
  const s = await memory();
  const backup: any = await s.backup.export({ created: '2026-09-02T00:00:00Z' });
  backup.transactions = backup.transactions.filter((t: any) => t.id !== 'i2');
  backup.importRows = backup.importRows.filter((r: any) => r.transactionId !== 'i2');
  const b1 = backup.importBatches.find((b: any) => b.id === 'b1');
  expect([b1.acceptedCount, b1.acceptedTotalCents]).toEqual([3, '2500']);
  return backup;
}

const state = async (s: Store) =>
  (await s.importBatches.list()).map((b) => [b.id, b.acceptedCount, b.acceptedTotalCents]);

describe('restore recomputes batch counters from the rows present', () => {
  it('restores a backup with stale counters (3 recorded, 2 present) with exact recomputed values, then undo works', async () => {
    const backup = await staleBackup();
    const target = await createMemoryStore();
    stores.push(target);
    await target.backup.restore(backup);
    expect(await state(target)).toEqual([['b1', 2, 7500n], ['b2', 1, 700n]]);
    await target.importBatches.undo('b1');
    expect((await target.transactions.list()).map((t) => t.id)).toEqual(['j1']);
    await target.importBatches.undo('b2');
    expect(await target.transactions.list()).toEqual([]);
  });

  it('validateBackup returns recomputed values without touching its input', async () => {
    const backup = await staleBackup();
    const validated = validateBackup(backup) as any;
    expect(validated.importBatches.map((b: any) => [b.id, b.acceptedCount, b.acceptedTotalCents])).toEqual([
      ['b1', 2, '7500'],
      ['b2', 1, '700'],
    ]);
    expect(backup.importBatches[0].acceptedCount).toBe(3);
  });

  it('restores a batch with no rows at 0/0', async () => {
    const backup = await staleBackup();
    backup.transactions = backup.transactions.filter((t: any) => t.id !== 'j1');
    backup.importRows = backup.importRows.filter((r: any) => r.transactionId !== 'j1');
    const target = await createMemoryStore();
    stores.push(target);
    await target.backup.restore(backup);
    expect((await state(target)).find((r) => r[0] === 'b2')).toEqual(['b2', 0, 0n]);
    await target.importBatches.undo('b2');
  });

  it('still rejects per-row violations', async () => {
    const mutations: Array<[string, (b: any) => void]> = [
      ['row in another account', (b) => {
        b.accounts.push({ id: 'z', name: 'Z', type: 'checking', currency: 'USD' });
        b.transactions.find((t: any) => t.id === 'i1').accountId = 'z';
      }],
      ['transfer leg', (b) => { b.transactions.find((t: any) => t.id === 'i1').transferId = 'tr-1'; }],
      ['split', (b) => {
        const t = b.transactions.find((x: any) => x.id === 'i3');
        t.splits = [{ categoryId: 'c', amount: { minorUnits: '-2500', currency: 'USD' } }];
      }],
      ['zero amount', (b) => { b.transactions.find((t: any) => t.id === 'i1').amount.minorUnits = '0'; }],
      ['wrong sign', (b) => { b.transactions.find((t: any) => t.id === 'i1').amount.minorUnits = '-100'; }],
      ['duplicate dedupe key', (b) => { b.importRows[1].dedupeKey = b.importRows[0].dedupeKey; }],
      ['row for a missing transaction', (b) => { b.importRows[0].transactionId = 'nope'; }],
      ['row for a missing batch', (b) => { b.importRows[0].batchId = 'nope'; }],
    ];
    for (const [name, mutate] of mutations) {
      const backup = await staleBackup();
      mutate(backup);
      expect(() => validateBackup(backup), name).toThrow(BackupError);
    }
  });
});

describe('opening the store repairs stale batch counters', () => {
  async function onConnection(): Promise<{ conn: SqliteConnection; store: Store }> {
    const conn = await openNodeConnection();
    const store = await createStore({ connection: conn });
    stores.push(store);
    await seed(store);
    return { conn, store };
  }

  it('fixes a stale batch on open, leaves correct batches untouched, and is idempotent', async () => {
    const { conn } = await onConnection();
    await conn.run("UPDATE import_batches SET accepted_count = 12, accepted_total_cents = 99 WHERE id = 'b1'");
    // Simulate an older delete: the row is gone but the counters were left alone.
    await conn.run("DELETE FROM transactions WHERE id = 'i2'");
    const reopened = await createStore({ connection: conn });
    expect(await state(reopened)).toEqual([['b1', 2, 7500n], ['b2', 1, 700n]]);
    // Only the stale batch changed: b2 keeps its row values and the repair is a no-op the second time.
    const snapshot = await conn.all('SELECT * FROM import_batches ORDER BY id');
    await repairImportBatchCounters(conn);
    await repairImportBatchCounters(conn);
    expect(await conn.all('SELECT * FROM import_batches ORDER BY id')).toEqual(snapshot);
    await reopened.importBatches.undo('b1');
    expect((await reopened.transactions.list()).map((t) => t.id)).toEqual(['j1']);
  });

  it('turns a batch whose rows are all gone into 0/0', async () => {
    const { conn, store } = await onConnection();
    await conn.run("DELETE FROM transactions WHERE id = 'j1'");
    await repairImportBatchCounters(conn);
    expect((await state(store)).find((r) => r[0] === 'b2')).toEqual(['b2', 0, 0n]);
  });
});
