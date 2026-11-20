import { describe, expect, it } from 'vitest';
import {
  createMemoryStore,
  InvalidStoreStateError,
  RecordNotFoundError,
} from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Ledger } from '../../domain/ledger/ledger';
import { Money } from '../../domain/money/money';

const tx = (id: string, cents: bigint, status: 'pending' | 'cleared' = 'cleared') =>
  createTransaction({
    id,
    accountId: 'a',
    date: '2026-09-01',
    amount: Money.fromMinorUnits(cents, 'USD'),
    kind: cents > 0n ? 'income' : 'expense',
    status,
  });

const input = (id = 'b1') => ({
  batch: {
    id,
    accountId: 'a',
    sourceName: 'bank.csv',
    adapterVersion: 'bank-v1',
    importedAt: 123,
    acceptedCount: 2,
    acceptedTotalCents: 50n,
    currency: 'USD',
  },
  rows: [
    {
      transaction: tx('i1', 100n),
      provenance: {
        sourceRecord: 1,
        sourceLine: 2,
        dedupeKey: 'k1',
        externalId: 'e1',
      },
    },
    {
      transaction: tx('i2', -50n),
      provenance: { sourceRecord: 2, sourceLine: 3, dedupeKey: 'k2' },
    },
  ],
});

describe('import batch persistence', () => {
  it('commits and queries provenance, dedupe keys, then undoes atomically', async () => {
    const s = await createMemoryStore();
    await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));
    await s.importBatches.commit(input());
    expect(await s.importBatches.get('b1')).toEqual(input().batch);
    expect(await s.importBatches.listRows('b1')).toEqual([
      {
        batchId: 'b1',
        transactionId: 'i1',
        sourceRecord: 1,
        sourceLine: 2,
        dedupeKey: 'k1',
        externalId: 'e1',
      },
      {
        batchId: 'b1',
        transactionId: 'i2',
        sourceRecord: 2,
        sourceLine: 3,
        dedupeKey: 'k2',
        externalId: undefined,
      },
    ]);
    expect(await s.importBatches.findExistingDedupeKeys([])).toEqual(new Set());
    expect(await s.importBatches.findExistingDedupeKeys(['missing', 'k2', 'k1'])).toEqual(
      new Set(['k2', 'k1']),
    );
    await s.importBatches.undo('b1');
    expect(await s.importBatches.get('b1')).toBeUndefined();
    expect(await s.transactions.list()).toEqual([]);
    await expect(s.importBatches.undo('b1')).rejects.toBeInstanceOf(RecordNotFoundError);
    await s.close();
  });

  it('rolls back a forced mid-batch collision and validates before writes', async () => {
    const s = await createMemoryStore();
    await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));
    const bad = input('bad');
    const rows = [bad.rows[0]!, { ...bad.rows[1]!, transaction: tx('i1', -50n) }];
    await expect(s.importBatches.commit({ batch: bad.batch, rows })).rejects.toThrow();
    expect(await s.importBatches.get('bad')).toBeUndefined();
    expect(await s.transactions.list()).toEqual([]);
    expect(await s.importBatches.listRows('bad')).toEqual([]);
    await s.close();
  });

  it('persists pending imported rows without changing ledger pending semantics', async () => {
    const s = await createMemoryStore();
    await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));

    await s.importBatches.commit({
      batch: {
        id: 'pending-batch',
        accountId: 'a',
        sourceName: 'bank.csv',
        adapterVersion: 'bank-v1',
        importedAt: 123,
        acceptedCount: 1,
        acceptedTotalCents: -50n,
        currency: 'USD',
      },
      rows: [{
        transaction: tx('pending-import', -50n, 'pending'),
        provenance: { sourceRecord: 1, sourceLine: 2, dedupeKey: 'pending-key' },
      }],
    });

    expect((await s.transactions.get('pending-import'))?.status).toBe('pending');
    const transactions = await s.transactions.list();
    expect(transactions.filter((transaction) => transaction.status === 'pending')).toHaveLength(1);
    const ledger = Ledger.from(await s.accounts.list(), transactions);
    expect(ledger.ordinarySpending().minorUnits).toBe(0n);
    await s.close();
  });

  it('undo removes every owned row after ordinary edits and leaves unrelated rows', async () => {
    const s = await createMemoryStore();
    await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));
    await s.importBatches.commit(input());
    await s.transactions.create(createTransaction({
      id: 'manual',
      accountId: 'a',
      date: '2026-09-02',
      amount: Money.fromMinorUnits(25n, 'USD'),
      kind: 'openingBalance',
      status: 'pending',
      memo: 'unrelated',
    }));
    await s.transactions.update(createTransaction({
      id: 'i1',
      accountId: 'a',
      date: '2026-09-01',
      amount: Money.fromMinorUnits(100n, 'USD'),
      kind: 'openingBalance',
      status: 'pending',
      memo: 'edited after import',
    }));

    await s.importBatches.undo('b1');

    expect(await s.transactions.get('i1')).toBeUndefined();
    expect(await s.transactions.get('i2')).toBeUndefined();
    expect((await s.transactions.list()).map((transaction) => transaction.id)).toEqual(['manual']);
    await s.close();
  });

  it('derives a batch count and total from the rows it still owns', async () => {
    const s = await createMemoryStore();
    await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));
    await s.importBatches.commit(input());

    // Re-amount one imported row: the total follows it.
    await s.transactions.update(tx('i1', 400n));
    expect(await s.importBatches.get('b1')).toMatchObject({ acceptedCount: 2, acceptedTotalCents: 350n });

    // Delete one: the count and total follow, and the batch can still be exported,
    // restored and undone.
    await s.transactions.delete('i2');
    expect(await s.importBatches.get('b1')).toMatchObject({ acceptedCount: 1, acceptedTotalCents: 400n });
    const json = await s.backup.exportJSON();

    const r = await createMemoryStore();
    await r.backup.restoreJSON(json);
    expect(await r.importBatches.get('b1')).toMatchObject({ acceptedCount: 1, acceptedTotalCents: 400n });
    await r.importBatches.undo('b1');
    expect(await r.transactions.list()).toEqual([]);

    // Deleting every row leaves an empty batch that is still valid to export.
    await s.transactions.delete('i1');
    expect(await s.importBatches.list()).toEqual([
      expect.objectContaining({ id: 'b1', acceptedCount: 0, acceptedTotalCents: 0n }),
    ]);
    await s.backup.restoreJSON(await s.backup.exportJSON());
    await s.importBatches.undo('b1');
    expect(await s.importBatches.get('b1')).toBeUndefined();
    await s.close();
  });

  it('guards import repository calls after the store closes', async () => {
    const s = await createMemoryStore();
    await s.close();

    await expect(s.importBatches.list()).rejects.toBeInstanceOf(InvalidStoreStateError);
  });

  it('backup v2 round-trips provenance and legacy v1 clears it', async () => {
    const s = await createMemoryStore();
    await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking', currency: 'USD' }));
    await s.importBatches.commit(input());
    const json = await s.backup.exportJSON();
    expect(JSON.parse(json).formatVersion).toBe(6);

    const r = await createMemoryStore();
    await r.backup.restoreJSON(json);
    expect((await r.importBatches.listRows('b1')).length).toBe(2);
    await r.importBatches.undo('b1');
    expect(await r.transactions.list()).toEqual([]);

    const legacy = {
      formatVersion: 1,
      schemaVersion: 3,
      currency: 'USD',
      accounts: [{ id: 'a', name: 'A', type: 'checking', currency: 'USD' }],
      transactions: [],
      budgetAssignments: [],
    };
    await s.backup.restore(legacy);
    expect(await s.importBatches.list()).toEqual([]);
    await s.close();
    await r.close();
  });
});
