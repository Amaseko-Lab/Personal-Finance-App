/**
 * Undo-able deletion at the Store boundary: `deleteEntries` really deletes and
 * returns a snapshot; `restoreEntries` puts back exactly what was there — ids,
 * splits, categorization provenance, `import_row_id` and import-batch
 * ownership — or nothing at all.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  createMemoryStore,
  RecordNotFoundError,
  RestoreConflictError,
  TransferIntegrityError,
  type Store,
} from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategory } from '../../domain/categorization/category';
import { provenanceForManualDecision } from '../../domain/categorization/provenance';
import { Money } from '../../domain/money/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

let openStores: Store[] = [];
afterEach(async () => {
  await Promise.all(openStores.map((s) => s.close().catch(() => undefined)));
  openStores = [];
});

async function seededStore(): Promise<Store> {
  const store = await createMemoryStore();
  openStores.push(store);
  await store.accounts.create(createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }));
  await store.categories.create(createCategory({ id: 'cat-groceries', name: 'Groceries' }));
  await store.categories.create(createCategory({ id: 'cat-dining', name: 'Dining' }));
  await store.transactions.create(
    createTransaction({
      id: 't-groceries',
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: usd('-150.00'),
      kind: 'expense',
      categoryId: 'cat-groceries',
      memo: 'Whole Foods',
    }),
    { importRowId: 'marker-1' },
  );
  await store.categorizationProvenance.upsert(
    provenanceForManualDecision({ transactionId: 't-groceries', categoryId: 'cat-groceries' }),
    1_700_000_000_000,
  );
  await store.transactions.create(
    createTransaction({
      id: 't-split',
      accountId: 'acc-checking',
      date: '2026-08-04',
      amount: usd('-100.00'),
      kind: 'expense',
      splits: [
        { categoryId: 'cat-dining', amount: usd('-60.00') },
        { categoryId: 'cat-groceries', amount: usd('-40.00') },
      ],
    }),
  );
  await store.transactions.createTransfer([
    createTransaction({ id: 'tr-out', accountId: 'acc-checking', date: '2026-08-03', amount: usd('-1000.00'), kind: 'transfer', transferId: 'tr-1' }),
    createTransaction({ id: 'tr-in', accountId: 'acc-savings', date: '2026-08-03', amount: usd('1000.00'), kind: 'transfer', transferId: 'tr-1' }),
  ]);
  return store;
}

/** Import two rows through a real batch so the ledger owns import provenance. */
async function importBatch(store: Store): Promise<void> {
  const row = (id: string, cents: bigint) =>
    createTransaction({
      id,
      accountId: 'acc-checking',
      date: '2026-09-01',
      amount: Money.fromMinorUnits(cents, 'USD'),
      kind: cents > 0n ? 'income' : 'expense',
    });
  await store.importBatches.commit({
    batch: {
      id: 'b1',
      accountId: 'acc-checking',
      sourceName: 'bank.csv',
      adapterVersion: 'bank-v1',
      importedAt: 123,
      acceptedCount: 2,
      acceptedTotalCents: 50n,
      currency: 'USD',
    },
    rows: [
      { transaction: row('i1', 100n), provenance: { sourceRecord: 1, sourceLine: 2, dedupeKey: 'k1', externalId: 'e1' } },
      { transaction: row('i2', -50n), provenance: { sourceRecord: 2, sourceLine: 3, dedupeKey: 'k2' } },
    ],
  });
}

/** Everything that hangs off the ledger rows, for before/after comparison. */
async function fullState(store: Store): Promise<unknown> {
  // Sorted by id: a restored row gets a new SQLite rowid, which only affects
  // the tie order of same-date rows in `list()` (the ledger UI orders by id).
  const transactions = [...(await store.transactions.list())].sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    transactions: transactions.map((t) => ({
      id: t.id,
      accountId: t.accountId,
      date: String(t.date),
      cents: t.amount.minorUnits,
      kind: t.kind,
      status: t.status,
      categoryId: t.categoryId,
      transferId: t.transferId,
      memo: t.memo,
      splits: t.splits.map((s) => [s.categoryId, s.amount.minorUnits]),
    })),
    provenance: await store.categorizationProvenance.list(),
    importRows: await store.importBatches.listRows('b1'),
    backupProvenance: (await store.backup.export({ created: 'x' })).categorizationProvenance,
  };
}

describe('deleteEntries', () => {
  it('deletes rows and whole transfers in one write and snapshots everything attached', async () => {
    const store = await seededStore();
    const snapshot = await store.transactions.deleteEntries({ ids: ['t-groceries', 't-split'], transferIds: ['tr-1'] });

    expect(await store.transactions.list()).toHaveLength(0);
    expect(await store.categorizationProvenance.list()).toHaveLength(0);
    expect(snapshot.entries.map((e) => e.transaction.id).sort()).toEqual(['t-groceries', 't-split', 'tr-in', 'tr-out']);

    const groceries = snapshot.entries.find((e) => e.transaction.id === 't-groceries')!;
    expect(groceries.importRowId).toBe('marker-1');
    expect(groceries.provenance?.record.origin).toBe('manual');
    expect(groceries.provenance?.recordedAt).toBe(1_700_000_000_000);
    const split = snapshot.entries.find((e) => e.transaction.id === 't-split')!;
    expect(split.transaction.splits).toHaveLength(2);
  });

  it('rejects a lone transfer leg and deletes nothing', async () => {
    const store = await seededStore();
    await expect(store.transactions.deleteEntries({ ids: ['t-groceries', 'tr-out'] })).rejects.toBeInstanceOf(
      TransferIntegrityError,
    );
    expect(await store.transactions.list()).toHaveLength(4);
  });

  it('rejects an id that no longer exists and deletes nothing', async () => {
    const store = await seededStore();
    await expect(store.transactions.deleteEntries({ ids: ['t-groceries', 'gone'] })).rejects.toBeInstanceOf(
      RecordNotFoundError,
    );
    await expect(store.transactions.deleteEntries({ transferIds: ['tr-gone'] })).rejects.toBeInstanceOf(
      RecordNotFoundError,
    );
    expect(await store.transactions.list()).toHaveLength(4);
  });
});

describe('restoreEntries', () => {
  it('puts back rows, splits, transfers and provenance exactly', async () => {
    const store = await seededStore();
    const before = await fullState(store);
    const snapshot = await store.transactions.deleteEntries({ ids: ['t-groceries', 't-split'], transferIds: ['tr-1'] });
    await store.transactions.restoreEntries(snapshot);

    expect(await fullState(store)).toEqual(before);
    // The transfer is still an exact pair.
    const legs = (await store.transactions.list()).filter((t) => t.transferId === 'tr-1');
    expect(legs.map((t) => t.amount.minorUnits).reduce((a, b) => a + b, 0n)).toBe(0n);

    // The persistence-only marker survived too: deleting again snapshots it again.
    const again = await store.transactions.deleteEntries({ ids: ['t-groceries'] });
    expect(again.entries[0]!.importRowId).toBe('marker-1');
    expect(again.entries[0]!.provenance?.recordedAt).toBe(1_700_000_000_000);
  });

  it('keeps import ownership, so the batch can still be undone afterwards', async () => {
    const store = await seededStore();
    await importBatch(store);
    const before = await fullState(store);

    const snapshot = await store.transactions.deleteEntries({ ids: ['i1'] });
    // Deleting an imported row takes it out of the batch's count and total…
    expect(await store.importBatches.listRows('b1')).toHaveLength(1);
    await store.transactions.restoreEntries(snapshot);
    // …and restoring it puts both back.
    expect(await fullState(store)).toEqual(before);
    await store.importBatches.undo('b1');
    expect((await store.transactions.list()).map((t) => t.id)).not.toContain('i1');
    expect(await store.importBatches.get('b1')).toBeUndefined();
  });

  it('refuses — writing nothing — when an id is taken again', async () => {
    const store = await seededStore();
    const snapshot = await store.transactions.deleteEntries({ ids: ['t-groceries', 't-split'] });
    await store.transactions.create(
      createTransaction({ id: 't-split', accountId: 'acc-checking', date: '2026-08-09', amount: usd('-1.00'), kind: 'expense' }),
    );
    await expect(store.transactions.restoreEntries(snapshot)).rejects.toBeInstanceOf(RestoreConflictError);
    expect((await store.transactions.list()).map((t) => t.id).sort()).toEqual(['t-split', 'tr-in', 'tr-out']);
  });

  it('refuses when the same bank rows were imported again (dedupe key in use)', async () => {
    const store = await seededStore();
    await importBatch(store);
    const snapshot = await store.transactions.deleteEntries({ ids: ['i1', 't-groceries'] });
    // Another batch now owns the dedupe key the deleted row held.
    await store.importBatches.commit({
      batch: {
        id: 'b2', accountId: 'acc-checking', sourceName: 'bank.csv', adapterVersion: 'bank-v1',
        importedAt: 456, acceptedCount: 1, acceptedTotalCents: 100n, currency: 'USD',
      },
      rows: [
        {
          transaction: createTransaction({ id: 'i1-again', accountId: 'acc-checking', date: '2026-09-01', amount: Money.fromMinorUnits(100n, 'USD'), kind: 'income' }),
          provenance: { sourceRecord: 1, sourceLine: 2, dedupeKey: 'k1' },
        },
      ],
    });
    const error = await store.transactions.restoreEntries(snapshot).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RestoreConflictError);
    expect((error as Error).message).toMatch(/imported again/);
    // All-or-nothing: the non-imported row did not come back on its own.
    expect(await store.transactions.get('t-groceries')).toBeUndefined();
    expect(await store.transactions.get('i1')).toBeUndefined();
  });

  it('refuses when the import batch is gone', async () => {
    const store = await seededStore();
    await importBatch(store);
    const snapshot = await store.transactions.deleteEntries({ ids: ['i2', 't-groceries'] });
    // An incomplete batch cannot be undone through the app, so point the
    // snapshot's ownership row at a batch that existed and was undone.
    await store.importBatches.commit({
      batch: {
        id: 'b-undone', accountId: 'acc-checking', sourceName: 'other.csv', adapterVersion: 'bank-v1',
        importedAt: 789, acceptedCount: 0, acceptedTotalCents: 0n, currency: 'USD',
      },
      rows: [],
    });
    await store.importBatches.undo('b-undone');
    const stale = {
      entries: snapshot.entries.map((e) =>
        e.importRow !== undefined ? { ...e, importRow: { ...e.importRow, batchId: 'b-undone' } } : e,
      ),
    };
    const error = await store.transactions.restoreEntries(stale).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RestoreConflictError);
    expect((error as Error).message).toMatch(/import .* undone/);
    expect(await store.transactions.get('i2')).toBeUndefined();
    expect(await store.transactions.get('t-groceries')).toBeUndefined();
  });

  it('refuses when the account is archived', async () => {
    const store = await seededStore();
    const snapshot = await store.transactions.deleteEntries({ transferIds: ['tr-1'] });
    await store.accounts.archive('acc-savings');
    const error = await store.transactions.restoreEntries(snapshot).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RestoreConflictError);
    expect((error as Error).message).toContain('“Savings” is archived');
    // Neither leg came back: a transfer is restored as a pair or not at all.
    expect((await store.transactions.list()).filter((t) => t.transferId === 'tr-1')).toHaveLength(0);
  });

  it('refuses when the account was deleted', async () => {
    const store = await seededStore();
    const snapshot = await store.transactions.deleteEntries({ ids: ['t-groceries'] });
    await store.accounts.delete('acc-checking');
    await expect(store.transactions.restoreEntries(snapshot)).rejects.toBeInstanceOf(RestoreConflictError);
  });
});
