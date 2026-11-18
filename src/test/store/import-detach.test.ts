/**
 * Detach on edit: changing an imported transaction's amount, income/expense
 * kind, account, or giving it splits takes it out of its import, in the same
 * write as the edit. Otherwise backups (and Drive sync snapshots) of that ledger
 * could not be restored, and the batch could not be undone.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { editTransaction, saveTransaction } from '../../app/transactions/commands';
import {
  commitImport,
  createCsvImportPreview,
  undoImport,
} from '../../app/transactions/import-commands';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

let stores: Store[] = [];
afterEach(async () => {
  await Promise.all(stores.map((s) => s.close()));
  stores = [];
});

function row(id: string, cents: bigint, n: number) {
  return {
    transaction: createTransaction({
      id,
      accountId: 'a',
      date: '2026-09-01',
      amount: Money.fromMinorUnits(cents, 'USD'),
      kind: cents > 0n ? 'income' : 'expense',
      status: 'cleared',
    }),
    provenance: { sourceRecord: n, sourceLine: n + 1, dedupeKey: `k${n}` },
  };
}

/** Batch b1 of three rows: i1 +100.00, i2 -50.00, i3 -25.00 (total +25.00). */
async function seeded(): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));
  await store.accounts.create(createAccount({ id: 'b', name: 'B', type: 'savings', currency: 'USD' }));
  await store.categories.create(createCategory({ id: 'c1', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'c2', name: 'Fun' }));
  await store.importBatches.commit({
    batch: {
      id: 'b1',
      accountId: 'a',
      sourceName: 'bank.csv',
      adapterVersion: 'bank-v1',
      importedAt: 1,
      acceptedCount: 3,
      acceptedTotalCents: 2500n,
      currency: 'USD',
    },
    rows: [row('i1', 10000n, 1), row('i2', -5000n, 2), row('i3', -2500n, 3)],
  });
  return store;
}

async function ownedIds(store: Store): Promise<string[]> {
  return (await store.importBatches.listRows('b1')).map((r) => r.transactionId);
}

/** Export the ledger and restore it into a fresh store; the restore validates everything. */
async function roundTrip(store: Store): Promise<Store> {
  const backup = await store.backup.export({ created: '2026-09-02T00:00:00Z' });
  const copy = await createMemoryStore();
  stores.push(copy);
  await copy.backup.restore(backup);
  return copy;
}

type Edit = (t: Transaction) => Transaction;
const cases: ReadonlyArray<readonly [string, string, Edit, (t: Transaction | undefined) => void]> = [
  [
    'amount',
    'i2',
    (t) => ({ ...t, amount: Money.fromMinorUnits(-7500n, 'USD') }),
    (t) => expect(t?.amount.minorUnits).toBe(-7500n),
  ],
  [
    'kind (expense to income)',
    'i2',
    (t) => ({ ...t, kind: 'income', amount: Money.fromMinorUnits(5000n, 'USD') }),
    (t) => expect([t?.kind, t?.amount.minorUnits]).toEqual(['income', 5000n]),
  ],
  [
    'account',
    'i2',
    (t) => ({ ...t, accountId: 'b' }),
    (t) => expect(t?.accountId).toBe('b'),
  ],
  [
    'splits',
    'i2',
    (t) => ({
      ...t,
      splits: [
        { categoryId: 'c1', amount: Money.fromMinorUnits(-3000n, 'USD') },
        { categoryId: 'c2', amount: Money.fromMinorUnits(-2000n, 'USD') },
      ],
    }),
    (t) => expect(t?.splits).toHaveLength(2),
  ],
];

describe('detach an imported transaction when an edit changes what it is', () => {
  it.each(cases)('%s: leaves the import, adjusts the batch exactly, and the ledger still restores', async (_n, id, edit, check) => {
    const store = await seeded();
    const before = (await store.transactions.get(id))!;
    const original = before.amount.minorUnits;
    await store.transactions.update(edit(before));

    expect(await ownedIds(store)).toEqual(['i1', 'i2', 'i3'].filter((x) => x !== id));
    expect(await store.importBatches.get('b1')).toMatchObject({
      acceptedCount: 2,
      acceptedTotalCents: 2500n - original,
    });
    check(await store.transactions.get(id));

    // Export + restore succeeds and keeps the edit and the adjusted batch.
    const copy = await roundTrip(store);
    check(await copy.transactions.get(id));
    expect(await copy.importBatches.get('b1')).toMatchObject({ acceptedCount: 2, acceptedTotalCents: 2500n - original });
    expect(await ownedIds(copy)).toEqual(['i1', 'i2', 'i3'].filter((x) => x !== id));

    // Undoing the import removes only the rows still attached.
    await undoImport(store, 'b1');
    expect((await store.transactions.list()).map((t) => t.id)).toEqual([id]);
    check(await store.transactions.get(id));
    expect(await store.importBatches.get('b1')).toBeUndefined();
  });

  it('detaches through saveTransaction and editTransaction too', async () => {
    const store = await seeded();
    await saveTransaction(store, 'i1', {
      accountId: 'a', date: '2026-09-01', amount: usd('120.00'), kind: 'income', status: 'cleared',
    });
    const i2 = (await store.transactions.get('i2'))!;
    await editTransaction(store, 'i2', {
      accountId: 'b', date: i2.date, amount: i2.amount, kind: 'expense', status: 'cleared',
    });
    expect(await ownedIds(store)).toEqual(['i3']);
    expect(await store.importBatches.get('b1')).toMatchObject({ acceptedCount: 1, acceptedTotalCents: -2500n });
    await roundTrip(store);
  });

  it('keeps the remaining total exact on a multi-row batch after several detaches', async () => {
    const store = await seeded();
    await store.transactions.update({ ...(await store.transactions.get('i1'))!, amount: usd('1.00') });
    await store.transactions.update({ ...(await store.transactions.get('i3'))!, amount: usd('-99.99') });
    expect(await store.importBatches.get('b1')).toMatchObject({ acceptedCount: 1, acceptedTotalCents: -5000n });
    await roundTrip(store);
    await undoImport(store, 'b1');
    expect((await store.transactions.list()).map((t) => t.id).sort()).toEqual(['i1', 'i3']);
  });

  it('keeps an emptied batch (count 0, total 0) so history survives; undo removes only the batch', async () => {
    const store = await seeded();
    for (const id of ['i1', 'i2', 'i3']) {
      const t = (await store.transactions.get(id))!;
      await store.transactions.update({ ...t, accountId: 'b' });
    }
    expect(await store.importBatches.get('b1')).toMatchObject({ acceptedCount: 0, acceptedTotalCents: 0n });
    expect(await store.importBatches.listRows('b1')).toEqual([]);
    const copy = await roundTrip(store);
    expect(await copy.importBatches.get('b1')).toMatchObject({ acceptedCount: 0, acceptedTotalCents: 0n });
    await undoImport(store, 'b1');
    expect(await store.importBatches.get('b1')).toBeUndefined();
    expect(await store.transactions.list()).toHaveLength(3);
  });

  it.each<readonly [string, Edit]>([
    ['category', (t) => ({ ...t, categoryId: 'c1' })],
    ['memo', (t) => ({ ...t, memo: 'Lunch with Sam' })],
    ['date', (t) => ({ ...t, date: createTransaction({ id: 'x', accountId: 'a', date: '2026-09-09', amount: usd('-1'), kind: 'expense' }).date })],
    ['status', (t) => ({ ...t, status: 'pending' })],
  ])('does not detach on a %s edit', async (_n, edit) => {
    const store = await seeded();
    await store.transactions.update(edit((await store.transactions.get('i2'))!));
    expect(await ownedIds(store)).toEqual(['i1', 'i2', 'i3']);
    expect(await store.importBatches.get('b1')).toMatchObject({ acceptedCount: 3, acceptedTotalCents: 2500n });
  });

  it('a non-imported transaction edits as before', async () => {
    const store = await seeded();
    await store.transactions.create(
      createTransaction({ id: 'mine', accountId: 'a', date: '2026-09-02', amount: usd('-3.00'), kind: 'expense' }),
    );
    await store.transactions.update({ ...(await store.transactions.get('mine'))!, amount: usd('-4.00') });
    expect(await store.importBatches.get('b1')).toMatchObject({ acceptedCount: 3, acceptedTotalCents: 2500n });
  });

  it('is atomic with the surrounding write: a rolled-back edit leaves ownership and batch untouched', async () => {
    const store = await seeded();
    const t = (await store.transactions.get('i2'))!;
    await expect(
      store.transaction(async (tx) => {
        await tx.transactions.update({ ...t, accountId: 'b' });
        throw new Error('later step failed');
      }),
    ).rejects.toThrow('later step failed');
    expect(await ownedIds(store)).toEqual(['i1', 'i2', 'i3']);
    expect(await store.importBatches.get('b1')).toMatchObject({ acceptedCount: 3, acceptedTotalCents: 2500n });
    expect((await store.transactions.get('i2'))?.accountId).toBe('a');
  });
});

describe('re-importing the same statement after a detaching edit', () => {
  const csv = 'Date,Memo,Amount\n2026-09-01,Coffee,-4.50\n2026-09-02,Rent,-100.00\n';
  const mapping = { date: 'Date', memo: 'Memo', amount: 'Amount' } as const;
  const request = { csv, mapping, accountId: 'a', orientation: 'positive-is-income' } as const;
  let n = 0;
  const providers = { id: () => `id-${++n}`, now: () => 1_700_000_000_000 };

  async function importedStore(): Promise<{ store: Store; coffee: Transaction }> {
    const store = await createMemoryStore();
    stores.push(store);
    await store.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));
    await store.categories.create(createCategory({ id: 'c1', name: 'Food' }));
    await commitImport(store, await createCsvImportPreview(store, request), 'bank.csv', providers);
    const coffee = (await store.transactions.list()).find((t) => t.memo === 'Coffee')!;
    return { store, coffee };
  }

  it('an untouched import is recognised by dedupe key', async () => {
    const { store } = await importedStore();
    const again = await createCsvImportPreview(store, request);
    expect(again.groups.duplicate).toHaveLength(2);
    expect(again.groups.accepted).toHaveLength(0);
  });

  it('a split edit (same date and amount) loses its dedupe key but is still flagged as a possible duplicate', async () => {
    const { store, coffee } = await importedStore();
    await store.transactions.update({
      ...coffee,
      splits: [{ categoryId: 'c1', amount: coffee.amount }],
    });
    const again = await createCsvImportPreview(store, request);
    expect(again.groups.duplicate.map((r) => r.dedupeKey).length).toBe(1);
    expect(again.groups.possibleDuplicate?.map((r) => r.matchedTransactionId)).toEqual([coffee.id]);
    expect(again.groups.accepted).toHaveLength(0);
  });

  it('an amount edit no longer matches the bank row, so re-importing offers it as new', async () => {
    const { store, coffee } = await importedStore();
    await store.transactions.update({ ...coffee, amount: usd('-5.00') });
    const again = await createCsvImportPreview(store, request);
    expect(again.groups.duplicate).toHaveLength(1);
    expect(again.groups.possibleDuplicate ?? []).toHaveLength(0);
    expect(again.groups.accepted).toHaveLength(1);
  });
});

describe('deleting imported transactions keeps their batch consistent', () => {
  async function withSecondBatch(): Promise<Store> {
    const store = await seeded();
    const r = (id: string, cents: bigint, n: number) => ({
      transaction: createTransaction({
        id,
        accountId: 'b',
        date: '2026-09-03',
        amount: Money.fromMinorUnits(cents, 'USD'),
        kind: cents > 0n ? 'income' : 'expense',
        status: 'cleared',
      }),
      provenance: { sourceRecord: n, sourceLine: n + 1, dedupeKey: `k2-${n}` },
    });
    await store.importBatches.commit({
      batch: {
        id: 'b2', accountId: 'b', sourceName: 'other.csv', adapterVersion: 'bank-v1',
        importedAt: 2, acceptedCount: 2, acceptedTotalCents: 2000n, currency: 'USD',
      },
      rows: [r('j1', 3000n, 1), r('j2', -1000n, 2)],
    });
    return store;
  }

  const batchState = async (store: Store, id: string) => {
    const b = await store.importBatches.get(id);
    return b === undefined ? undefined : [b.acceptedCount, b.acceptedTotalCents];
  };

  it('delete one row: count and total drop exactly, backup restores, import undo removes the rest', async () => {
    const store = await seeded();
    await store.transactions.deleteEntries({ ids: ['i2'] });
    expect(await batchState(store, 'b1')).toEqual([2, 7500n]);
    expect(await ownedIds(store)).toEqual(['i1', 'i3']);
    const copy = await roundTrip(store);
    expect(await batchState(copy, 'b1')).toEqual([2, 7500n]);
    await undoImport(store, 'b1');
    expect(await store.transactions.list()).toEqual([]);
    expect(await store.importBatches.get('b1')).toBeUndefined();
  });

  it('removeTransaction (single delete) keeps the batch consistent too', async () => {
    const store = await seeded();
    await store.transactions.delete('i1');
    expect(await batchState(store, 'b1')).toEqual([2, -7500n]);
    await roundTrip(store);
    await undoImport(store, 'b1');
    expect(await store.transactions.list()).toEqual([]);
  });

  it('delete then undo-delete puts count, total and ownership back exactly, without double counting', async () => {
    const store = await seeded();
    const before = [await batchState(store, 'b1'), await store.importBatches.listRows('b1')];
    const snapshot = await store.transactions.deleteEntries({ ids: ['i1', 'i3'] });
    expect(await batchState(store, 'b1')).toEqual([1, -5000n]);
    await store.transactions.restoreEntries(snapshot);
    expect([await batchState(store, 'b1'), await store.importBatches.listRows('b1')]).toEqual(before);
    await roundTrip(store);
    await undoImport(store, 'b1');
    expect(await store.transactions.list()).toEqual([]);
  });

  it('deleting the last row leaves an empty batch (0/0) that restores and undoes; undo-delete refills it', async () => {
    const store = await seeded();
    const snapshot = await store.transactions.deleteEntries({ ids: ['i1', 'i2', 'i3'] });
    expect(await batchState(store, 'b1')).toEqual([0, 0n]);
    const copy = await roundTrip(store);
    expect(await batchState(copy, 'b1')).toEqual([0, 0n]);
    await store.transactions.restoreEntries(snapshot);
    expect(await batchState(store, 'b1')).toEqual([3, 2500n]);
    await roundTrip(store);
    await undoImport(store, 'b1');
    expect(await store.importBatches.get('b1')).toBeUndefined();
  });

  it('deletes rows from two batches in one selection, each batch adjusted on its own', async () => {
    const store = await withSecondBatch();
    const snapshot = await store.transactions.deleteEntries({ ids: ['i1', 'j2', 'i2'] });
    expect(await batchState(store, 'b1')).toEqual([1, -2500n]);
    expect(await batchState(store, 'b2')).toEqual([1, 3000n]);
    await roundTrip(store);
    await store.transactions.restoreEntries(snapshot);
    expect(await batchState(store, 'b1')).toEqual([3, 2500n]);
    expect(await batchState(store, 'b2')).toEqual([2, 2000n]);
    await roundTrip(store);
    await undoImport(store, 'b2');
    await undoImport(store, 'b1');
    expect(await store.transactions.list()).toEqual([]);
  });

  it('an edit-detached row that is later deleted does not touch the batch again', async () => {
    const store = await seeded();
    await store.transactions.update({ ...(await store.transactions.get('i2'))!, accountId: 'b' });
    await store.transactions.deleteEntries({ ids: ['i2'] });
    expect(await batchState(store, 'b1')).toEqual([2, 7500n]);
    await roundTrip(store);
  });
});
