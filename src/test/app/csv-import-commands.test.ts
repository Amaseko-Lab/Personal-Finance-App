import { afterEach, describe, expect, it } from 'vitest';
import { createCsvImportPreview, commitCsvImport, undoCsvImport } from '../../app/transactions/import-commands';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

const csv = `Date,Description,Amount,Status,ID\n2026-09-01,Coffee,4.50,cleared,a\n2026-09-02,Salary,-1000.00,pending,b\n2026-09-03,Bad,nope,cleared,c`;
const mapping = { date: 'Date', memo: 'Description', amount: 'Amount', status: 'Status', externalId: 'ID' } as const;
let stores: Store[] = [];
afterEach(async () => { await Promise.all(stores.map((s) => s.close())); stores = []; });
async function setup(): Promise<Store> {
  const store = await createMemoryStore(); stores.push(store);
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  return store;
}

describe('CSV import application commands', () => {
  it('rebuilds preview with persisted dedupe keys and writes nothing', async () => {
    const store = await setup();
    const first = await createCsvImportPreview(store, { csv, mapping, accountId: 'checking', orientation: 'positive-is-expense' });
    expect(first.groups.accepted).toHaveLength(2);
    expect(first.groups.invalid).toHaveLength(1);
    expect(await store.transactions.list()).toHaveLength(0);
    const batch = await commitCsvImport(store, first, 'bank.csv', { id: (() => { let n = 0; return () => `id-${++n}`; })(), now: () => 123 });
    expect(batch).toMatchObject({ id: 'id-1', acceptedCount: 2, acceptedTotalCents: 99550n, importedAt: 123, sourceName: 'bank.csv' });
    const second = await createCsvImportPreview(store, { csv, mapping, accountId: 'checking', orientation: 'positive-is-expense' });
    expect(second.groups.accepted).toHaveLength(0);
    expect(second.groups.duplicate).toHaveLength(2);
  });

  it('persists exact domain values and provenance, then undo removes only its batch', async () => {
    const store = await setup();
    await store.transactions.create(createTransaction({ id: 'unrelated', accountId: 'checking', date: '2026-08-31', amount: Money.fromDecimalString('-1.00'), kind: 'expense', memo: 'Unrelated' }));
    const preview = await createCsvImportPreview(store, { csv, mapping, accountId: 'checking', orientation: 'positive-is-expense' });
    let n = 0;
    const batch = await commitCsvImport(store, preview, 'bank.csv', { id: () => `fixed-${++n}`, now: () => 456 });
    const imported = (await store.transactions.list()).filter((t) => t.id !== 'unrelated');
    expect(imported.map((t) => [t.memo, t.amount.minorUnits, t.kind, t.status, t.categoryId, t.transferId])).toEqual([
      ['Coffee', -450n, 'expense', 'cleared', undefined, undefined],
      ['Salary', 100000n, 'income', 'pending', undefined, undefined],
    ]);
    expect(await store.importBatches.listRows(batch.id)).toEqual([
      expect.objectContaining({ batchId: batch.id, transactionId: 'fixed-2', sourceRecord: 2, sourceLine: 2, externalId: 'a' }),
      expect.objectContaining({ batchId: batch.id, transactionId: 'fixed-3', sourceRecord: 3, sourceLine: 3, externalId: 'b' }),
    ]);
    await undoCsvImport(store, batch.id);
    expect((await store.transactions.list()).map((t) => t.id)).toEqual(['unrelated']);
    expect(await store.importBatches.get(batch.id)).toBeUndefined();
  });

  it('rejects committing an empty preview before any write', async () => {
    const store = await setup();
    const preview = await createCsvImportPreview(store, { csv: 'Date,Memo,Amount\nnope,Bad,x', mapping: { date: 'Date', memo: 'Memo', amount: 'Amount' }, accountId: 'checking', orientation: 'positive-is-income' });
    await expect(commitCsvImport(store, preview, 'bad.csv')).rejects.toThrow(/no accepted rows/i);
    expect(await store.importBatches.list()).toHaveLength(0);
  });

  it('writes the batch and reads it back inside one transaction', async () => {
    const store = await setup();
    const preview = await createCsvImportPreview(store, { csv, mapping, accountId: 'checking', orientation: 'positive-is-expense' });
    let transactions = 0;
    const counted: Store = Object.create(store, {
      transaction: { value: <T,>(fn: Parameters<Store['transaction']>[0]): Promise<T> => { transactions += 1; return store.transaction(fn) as Promise<T>; } },
    });
    const batch = await commitCsvImport(counted, preview, 'bank.csv');
    expect(transactions).toBe(1);
    expect(await store.importBatches.get(batch.id)).toEqual(batch);
  });

  it('a failed read-back rolls the whole import back and is reported as failed', async () => {
    const store = await setup();
    const preview = await createCsvImportPreview(store, { csv, mapping, accountId: 'checking', orientation: 'positive-is-expense' });
    const unreadable: Store = Object.create(store, {
      transaction: {
        value: <T,>(fn: Parameters<Store['transaction']>[0]): Promise<T> =>
          store.transaction((tx) =>
            fn(Object.create(tx, { importBatches: { value: Object.create(tx.importBatches, { get: { value: async () => undefined } }) } })),
          ) as Promise<T>,
      },
    });
    await expect(commitCsvImport(unreadable, preview, 'bank.csv')).rejects.toThrow(/could not be read back/i);
    expect(await store.importBatches.list()).toHaveLength(0);
    expect(await store.transactions.list()).toHaveLength(0);
  });});
