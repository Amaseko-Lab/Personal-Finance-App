import { describe, it, expect, afterEach } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { TransferIntegrityError, RecordNotFoundError } from '../../persistence/errors';
import {
  addTransaction,
  addTransfer,
  editTransaction,
  editTransfer,
  removeTransaction,
  saveTransaction,
  removeTransfer,
  transferLegs,
  deleteEntries,
  restoreEntries,
} from '../../app/transactions/commands';
import { categorizeTransactions, planBulkCategorize } from '../../app/transactions/categorization-commands';
import { archiveCategory, createCategory } from '../../domain/categorization/category';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

let openStores: Store[] = [];

async function freshStore(): Promise<Store> {
  const store = await createMemoryStore();
  await store.accounts.create(
    createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }),
  );
  await store.accounts.create(
    createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }),
  );
  openStores.push(store);
  return store;
}

afterEach(async () => {
  await Promise.all(openStores.map((s) => s.close().catch(() => undefined)));
  openStores = [];
});

describe('transaction commands — create', () => {
  it('persists a transaction and reads it back exactly', async () => {
    const store = await freshStore();
    const created = await addTransaction(store, {
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: usd('-150.00'),
      kind: 'expense',
      status: 'cleared',
      categoryId: 'cat-groceries',
      memo: 'Whole Foods',
    });

    const reloaded = await store.transactions.get(created.id);
    expect(reloaded).toBeDefined();
    expect(reloaded!.amount.minorUnits).toBe(-15000n);
    expect(reloaded!.memo).toBe('Whole Foods');
    expect(String(reloaded!.date)).toBe('2026-08-02');
  });

  it('rejects an invalid date via the domain factory (no write)', async () => {
    const store = await freshStore();
    await expect(
      addTransaction(store, {
        accountId: 'acc-checking',
        date: '2026-02-30',
        amount: usd('-10.00'),
        kind: 'expense',
        status: 'cleared',
      }),
    ).rejects.toThrow();
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it('omits an empty category/memo rather than storing empty strings', async () => {
    const store = await freshStore();
    const created = await addTransaction(store, {
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: usd('-10.00'),
      kind: 'expense',
      status: 'cleared',
      categoryId: '',
      memo: '',
    });
    const reloaded = await store.transactions.get(created.id);
    expect(reloaded!.categoryId).toBeUndefined();
    expect(reloaded!.memo).toBeUndefined();
  });
});

describe('transaction commands — edit', () => {
  it('updates in place, preserving identity', async () => {
    const store = await freshStore();
    const created = await addTransaction(store, {
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: usd('-150.00'),
      kind: 'expense',
      status: 'cleared',
      memo: 'Whole Foods',
    });

    await editTransaction(store, created.id, {
      accountId: 'acc-checking',
      date: '2026-08-05',
      amount: usd('-175.25'),
      kind: 'expense',
      status: 'cleared',
      memo: 'Whole Foods (corrected)',
    });

    const list = await store.transactions.list();
    expect(list).toHaveLength(1);
    const only = list[0]!;
    expect(only.id).toBe(created.id);
    expect(only.amount.minorUnits).toBe(-17525n);
    expect(String(only.date)).toBe('2026-08-05');
  });

  it('throws when editing a transaction that does not exist', async () => {
    const store = await freshStore();
    await expect(
      editTransaction(store, 'does-not-exist', {
        accountId: 'acc-checking',
        date: '2026-08-02',
        amount: usd('-10.00'),
        kind: 'expense',
        status: 'cleared',
      }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
  });
});

describe('transaction commands — delete', () => {
  it('deletes a single transaction', async () => {
    const store = await freshStore();
    const created = await addTransaction(store, {
      accountId: 'acc-checking',
      date: '2026-08-02',
      amount: usd('-150.00'),
      kind: 'expense',
      status: 'cleared',
    });
    await removeTransaction(store, created.id);
    expect(await store.transactions.list()).toHaveLength(0);
  });
});

describe('transaction commands — transfers', () => {
  it('builds legs that are exact opposites sharing one transferId', () => {
    const [out, into] = transferLegs({
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-03',
      amount: usd('1000.00'),
      status: 'cleared',
    });
    expect(out.kind).toBe('transfer');
    expect(into.kind).toBe('transfer');
    expect(out.transferId).toBe(into.transferId);
    expect(out.accountId).toBe('acc-checking');
    expect(into.accountId).toBe('acc-savings');
    expect(out.amount.minorUnits).toBe(-100000n);
    expect(into.amount.minorUnits).toBe(100000n);
    expect(out.amount.plus(into.amount).isZero()).toBe(true);
  });

  it('creates both legs atomically and reloads as a linked pair', async () => {
    const store = await freshStore();
    await addTransfer(store, {
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-03',
      amount: usd('1000.00'),
      status: 'cleared',
      memo: 'Monthly savings',
    });

    const list = await store.transactions.list();
    expect(list).toHaveLength(2);
    const transferId = list[0]!.transferId;
    expect(transferId).toBeDefined();
    expect(list.every((t) => t.transferId === transferId)).toBe(true);
    expect(list.reduce((sum, t) => sum + t.amount.minorUnits, 0n)).toBe(0n);
  });

  it('rejects deleting a single transfer leg (must delete the pair)', async () => {
    const store = await freshStore();
    await addTransfer(store, {
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-03',
      amount: usd('250.00'),
      status: 'cleared',
    });
    const [leg] = await store.transactions.list();
    await expect(removeTransaction(store, leg!.id)).rejects.toBeInstanceOf(
      TransferIntegrityError,
    );
    // Nothing was removed.
    expect(await store.transactions.list()).toHaveLength(2);
  });

  it('deletes both legs together via the transfer id', async () => {
    const store = await freshStore();
    await addTransfer(store, {
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-03',
      amount: usd('250.00'),
      status: 'cleared',
    });
    const [leg] = await store.transactions.list();
    await removeTransfer(store, leg!.transferId!);
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it('never silently converts a transfer leg into an ordinary transaction', async () => {
    const store = await freshStore();
    await addTransfer(store, {
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-03',
      amount: usd('250.00'),
      status: 'cleared',
    });
    const [leg] = await store.transactions.list();
    // The generic update path must refuse a transfer leg.
    await expect(
      editTransaction(store, leg!.id, {
        accountId: leg!.accountId,
        date: '2026-08-06',
        amount: usd('-250.00'),
        kind: 'expense',
        status: 'cleared',
      }),
    ).rejects.toBeInstanceOf(TransferIntegrityError);
  });

  it('survives a reload through the backup/restore production path', async () => {
    const original = await freshStore();
    await addTransfer(original, {
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-03',
      amount: usd('1000.00'),
      status: 'cleared',
      memo: 'Monthly savings',
    });
    const backup = await original.backup.export();
    await original.close();

    const reopened = await createMemoryStore();
    openStores.push(reopened);
    await reopened.backup.restore(backup);
    const list = await reopened.transactions.list();
    expect(list).toHaveLength(2);
    expect(list[0]!.transferId).toBe(list[1]!.transferId);
    expect(list[0]!.amount.plus(list[1]!.amount).isZero()).toBe(true);
    expect(list.every((t) => t.kind === 'transfer')).toBe(true);
  });
});

describe('transaction commands — edit a transfer', () => {
  async function seededTransfer(store: Store): Promise<string> {
    await addTransfer(store, {
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-03',
      amount: usd('1000.00'),
      status: 'cleared',
      memo: 'Monthly savings',
    });
    const [leg] = await store.transactions.list();
    return leg!.transferId!;
  }

  it('rewrites both legs together, preserving identity and the zero-sum invariant', async () => {
    const store = await freshStore();
    const transferId = await seededTransfer(store);
    const idsBefore = (await store.transactions.list()).map((t) => t.id).sort();

    await editTransfer(store, transferId, {
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-09',
      amount: usd('1234.56'),
      status: 'cleared',
      memo: 'Raised',
    });

    const after = await store.transactions.list();
    expect(after).toHaveLength(2);
    // Identity is preserved: the rows are edited, not replaced.
    expect(after.map((t) => t.id).sort()).toEqual(idsBefore);
    expect(after.every((t) => t.kind === 'transfer')).toBe(true);
    expect(after.every((t) => String(t.date) === '2026-08-09')).toBe(true);
    expect(after.reduce((sum, t) => sum + t.amount.minorUnits, 0n)).toBe(0n);

    const out = after.find((t) => t.accountId === 'acc-checking')!;
    const into = after.find((t) => t.accountId === 'acc-savings')!;
    expect(out.amount.minorUnits).toBe(-123456n);
    expect(into.amount.minorUnits).toBe(123456n);
    expect(out.memo).toBe('Raised');
    expect(into.memo).toBe('Raised');
  });

  it('reverses the direction without leaving a stray leg', async () => {
    const store = await freshStore();
    const transferId = await seededTransfer(store);

    await editTransfer(store, transferId, {
      fromAccountId: 'acc-savings',
      toAccountId: 'acc-checking',
      date: '2026-08-03',
      amount: usd('500.00'),
      status: 'cleared',
    });

    const after = await store.transactions.list();
    expect(after).toHaveLength(2);
    const savingsLeg = after.find((t) => t.accountId === 'acc-savings')!;
    const checkingLeg = after.find((t) => t.accountId === 'acc-checking')!;
    expect(savingsLeg.amount.minorUnits).toBe(-50000n);
    expect(checkingLeg.amount.minorUnits).toBe(50000n);
    expect(after.reduce((sum, t) => sum + t.amount.minorUnits, 0n)).toBe(0n);
  });

  it('writes nothing when the pair would be inconsistent', async () => {
    const store = await freshStore();
    const transferId = await seededTransfer(store);

    // Same account on both sides: the repository refuses, and the store is
    // left exactly as it was.
    await expect(
      editTransfer(store, transferId, {
        fromAccountId: 'acc-checking',
        toAccountId: 'acc-checking',
        date: '2026-08-03',
        amount: usd('10.00'),
        status: 'cleared',
      }),
    ).rejects.toBeInstanceOf(TransferIntegrityError);

    const after = await store.transactions.list();
    expect(after).toHaveLength(2);
    expect(after.map((t) => t.amount.minorUnits).sort()).toEqual([-100000n, 100000n]);
  });

  it('refuses to edit a transfer that is not exactly two legs', async () => {
    const store = await freshStore();
    // An orphan leg: one row carrying a transferId with no partner. Editing it
    // would have to invent the other side, so the command refuses.
    await store.transactions.create(
      createTransaction({
        id: 't-orphan',
        accountId: 'acc-checking',
        date: '2026-08-03',
        amount: usd('-10.00'),
        kind: 'transfer',
        transferId: 'tr-orphan',
      }),
    );

    await expect(
      editTransfer(store, 'tr-orphan', {
        fromAccountId: 'acc-checking',
        toAccountId: 'acc-savings',
        date: '2026-08-03',
        amount: usd('10.00'),
        status: 'cleared',
      }),
    ).rejects.toBeInstanceOf(TransferIntegrityError);

    expect(await store.transactions.list()).toHaveLength(1);
  });

  it('refuses an unknown transfer id', async () => {
    const store = await freshStore();
    await expect(
      editTransfer(store, 'tr-does-not-exist', {
        fromAccountId: 'acc-checking',
        toAccountId: 'acc-savings',
        date: '2026-08-03',
        amount: usd('10.00'),
        status: 'cleared',
      }),
    ).rejects.toBeInstanceOf(TransferIntegrityError);
  });
});

describe('bulk categorize', () => {
  async function storeWithRows(): Promise<Store> {
    const store = await freshStore();
    await store.categories.create(createCategory({ id: 'cat-groceries', name: 'Groceries' }));
    await store.categories.create(archiveCategory(createCategory({ id: 'cat-old', name: 'Old' })));
    await addTransaction(store, { accountId: 'acc-checking', date: '2026-08-02', amount: usd('-150.00'), kind: 'expense', status: 'cleared', memo: 'A' });
    await addTransaction(store, { accountId: 'acc-checking', date: '2026-08-03', amount: usd('25.00'), kind: 'income', status: 'cleared', memo: 'B' });
    return store;
  }

  it('writes one category and a manual provenance record to every row', async () => {
    const store = await storeWithRows();
    const ids = (await store.transactions.list()).map((t) => t.id);
    expect(await categorizeTransactions(store, ids, 'cat-groceries')).toBe(2);
    const stored = await store.transactions.list();
    expect(stored.every((t) => t.categoryId === 'cat-groceries')).toBe(true);
    const provenance = await store.categorizationProvenance.list();
    expect(provenance.map((p) => p.origin)).toEqual(['manual', 'manual']);
  });

  it('is all-or-nothing: one ineligible row rolls back the whole batch', async () => {
    const store = await storeWithRows();
    const [transferOut] = await addTransfer(store, {
      fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-04', amount: usd('10.00'), status: 'cleared',
    });
    const ids = (await store.transactions.list()).filter((t) => t.kind !== 'transfer').map((t) => t.id);
    await expect(categorizeTransactions(store, [...ids, transferOut.id], 'cat-groceries')).rejects.toThrow(/Nothing was changed/);
    await expect(categorizeTransactions(store, [...ids, 'missing'], 'cat-groceries')).rejects.toThrow(/Nothing was changed/);
    await expect(categorizeTransactions(store, ids, 'cat-old')).rejects.toThrow(/archived/);
    const stored = await store.transactions.list();
    expect(stored.some((t) => t.categoryId !== undefined)).toBe(false);
    expect(await store.categorizationProvenance.list()).toHaveLength(0);
  });

  it('plans a selection: transfers, splits and opening balances are skipped and counted', async () => {
    const store = await storeWithRows();
    await addTransfer(store, {
      fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-04', amount: usd('10.00'), status: 'cleared',
    });
    await addTransaction(store, {
      accountId: 'acc-checking', date: '2026-08-05', amount: usd('-30.00'), kind: 'expense', status: 'cleared',
      splits: [
        { categoryId: 'cat-groceries', amount: usd('-10.00') },
        { categoryId: 'cat-other', amount: usd('-20.00') },
      ],
    });
    await addTransaction(store, { accountId: 'acc-savings', date: '2026-01-01', amount: usd('5.00'), kind: 'openingBalance', status: 'cleared' });
    const plan = planBulkCategorize(await store.transactions.list());
    expect(plan.ids).toHaveLength(2);
    // Both legs of one transfer count once.
    expect(plan).toMatchObject({ transfers: 1, splits: 1, openingBalances: 1 });
  });
});

describe('delete with undo', () => {
  it('restores exactly what was deleted, both transfer legs included', async () => {
    const store = await freshStore();
    const single = await addTransaction(store, { accountId: 'acc-checking', date: '2026-08-02', amount: usd('-150.00'), kind: 'expense', status: 'cleared' });
    const [out] = await addTransfer(store, {
      fromAccountId: 'acc-checking', toAccountId: 'acc-savings', date: '2026-08-04', amount: usd('10.00'), status: 'cleared',
    });
    const snapshot = await deleteEntries(store, { ids: [single.id], transferIds: [out.transferId!] });
    expect(await store.transactions.list()).toHaveLength(0);
    await restoreEntries(store, snapshot);
    expect((await store.transactions.list()).map((t) => t.id).sort()).toEqual(
      snapshot.entries.map((e) => e.transaction.id).sort(),
    );
  });

  it('refuses with a plain message and restores nothing', async () => {
    const store = await freshStore();
    const single = await addTransaction(store, { accountId: 'acc-checking', date: '2026-08-02', amount: usd('-150.00'), kind: 'expense', status: 'cleared' });
    const snapshot = await deleteEntries(store, { ids: [single.id] });
    await store.accounts.archive('acc-checking');
    await expect(restoreEntries(store, snapshot)).rejects.toThrow(
      'Undo didn’t go through: the account “Checking” is archived. Nothing was restored.',
    );
    expect(await store.transactions.list()).toHaveLength(0);
  });
});
describe('saveTransaction — row and categorization provenance are one write', () => {
  const draft = {
    accountId: 'acc-checking',
    date: '2026-08-02',
    amount: usd('-12.00'),
    kind: 'expense' as const,
    status: 'cleared' as const,
  };

  async function withCategory(store: Store): Promise<string> {
    const category = createCategory({ id: 'cat-food', name: 'Food' });
    await store.categories.create(category);
    return category.id;
  }

  it('records manual provenance with a new categorized row, and drops it when the category is cleared', async () => {
    const store = await freshStore();
    const categoryId = await withCategory(store);
    const saved = await saveTransaction(store, null, { ...draft, categoryId });
    expect((await store.transactions.get(saved.id))?.categoryId).toBe(categoryId);
    expect(await store.categorizationProvenance.get(saved.id)).toMatchObject({ transactionId: saved.id, categoryId });

    await saveTransaction(store, saved.id, draft);
    expect((await store.transactions.get(saved.id))?.categoryId).toBeUndefined();
    expect(await store.categorizationProvenance.get(saved.id)).toBeUndefined();
  });

  it('runs as a single store transaction through the tx-bound repositories', async () => {
    const store = await freshStore();
    const categoryId = await withCategory(store);
    let transactions = 0;
    const counted: Store = Object.create(store, {
      transaction: { value: <T,>(fn: Parameters<Store['transaction']>[0]): Promise<T> => { transactions += 1; return store.transaction(fn) as Promise<T>; } },
    });
    await saveTransaction(counted, null, { ...draft, categoryId });
    expect(transactions).toBe(1);
  });

  it('a failing provenance write leaves neither a new row nor an edit behind', async () => {
    const store = await freshStore();
    const categoryId = await withCategory(store);
    const failing: Store = Object.create(store, {
      transaction: {
        value: <T,>(fn: Parameters<Store['transaction']>[0]): Promise<T> =>
          store.transaction((tx) =>
            fn(Object.create(tx, {
              categorizationProvenance: {
                value: Object.create(tx.categorizationProvenance, {
                  upsert: { value: async () => { throw new Error('handover'); } },
                }),
              },
            })),
          ) as Promise<T>,
      },
    });
    await expect(saveTransaction(failing, null, { ...draft, categoryId })).rejects.toThrow('handover');
    expect(await store.transactions.list()).toHaveLength(0);

    const kept = await saveTransaction(store, null, draft);
    await expect(saveTransaction(failing, kept.id, { ...draft, categoryId })).rejects.toThrow('handover');
    expect((await store.transactions.get(kept.id))?.categoryId).toBeUndefined();
  });

  it('still refuses to turn a transfer leg into an ordinary transaction', async () => {
    const store = await freshStore();
    const [out] = await addTransfer(store, {
      fromAccountId: 'acc-checking',
      toAccountId: 'acc-savings',
      date: '2026-08-02',
      amount: usd('5.00'),
      status: 'cleared',
    });
    await expect(saveTransaction(store, out.id, draft)).rejects.toBeInstanceOf(TransferIntegrityError);
  });
});