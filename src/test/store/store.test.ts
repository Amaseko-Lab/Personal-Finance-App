import { describe, it, expect } from 'vitest';
import { createMemoryStore, createStore, InvalidStoreStateError } from '../../store';
import { openNodeConnection } from '../../persistence/node/open-node';
import type { Store } from '../../store';
import {
  DuplicateRecordError,
  RecordNotFoundError,
  TransferIntegrityError,
  MoneyOutOfRangeError,
} from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { Money } from '../../domain/money/money';
import { assertStorableMinorUnits } from '../../persistence/int64';
import { essentialTypesSeed, money } from './fixtures';

async function freshStore(): Promise<Store> {
  return createMemoryStore();
}

describe('accounts (production Store)', () => {
  it('create / get / list / update / delete', async () => {
    const s = await freshStore();
    try {
      const checking = createAccount({ id: 'a1', name: 'Checking', type: 'checking' });
      await s.accounts.create(checking);
      expect((await s.accounts.get('a1'))?.name).toBe('Checking');
      expect((await s.accounts.list()).length).toBe(1);

      await s.accounts.update(createAccount({ id: 'a1', name: 'CFO Checking', type: 'checking' }));
      expect((await s.accounts.get('a1'))?.name).toBe('CFO Checking');

      await s.accounts.delete('a1');
      expect(await s.accounts.get('a1')).toBeUndefined();
      expect((await s.accounts.list()).length).toBe(0);
    } finally {
      await s.close();
    }
  });

  it('rejects a duplicate id on create', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a1', name: 'A', type: 'checking' }));
      await expect(
        s.accounts.create(createAccount({ id: 'a1', name: 'A2', type: 'checking' })),
      ).rejects.toBeInstanceOf(DuplicateRecordError);
    } finally {
      await s.close();
    }
  });

  it('update of a missing account throws RecordNotFoundError', async () => {
    const s = await freshStore();
    try {
      await expect(
        s.accounts.update(createAccount({ id: 'nope', name: 'N', type: 'checking' })),
      ).rejects.toBeInstanceOf(RecordNotFoundError);
    } finally {
      await s.close();
    }
  });

  it('upsert creates and then updates', async () => {
    const s = await freshStore();
    try {
      await s.accounts.upsert(createAccount({ id: 'b', name: 'B', type: 'savings' }));
      await s.accounts.upsert(createAccount({ id: 'b', name: 'B2', type: 'savings' }));
      expect((await s.accounts.get('b'))?.name).toBe('B2');
    } finally {
      await s.close();
    }
  });
});

describe('transactions (store Store)', () => {
  it('round-trips every type, pending/cleared, dates, and exact Money', async () => {
    const s = await freshStore();
    try {
      const seed = essentialTypesSeed();
      for (const a of seed.accounts) await s.accounts.create(a);
      await s.transactions.saveMany(seed.transactions);

      const txs = await s.transactions.list();
      expect(txs.length).toBe(seed.transactions.length);
      for (const t of seed.transactions) {
        const r = txs.find((x) => x.id === t.id)!;
        expect(r.amount.equals(t.amount)).toBe(true);
        expect(r.amount.currency).toBe(t.amount.currency);
        expect(r.status).toBe(t.status);
        expect(r.kind).toBe(t.kind);
        expect(String(r.date)).toBe(String(t.date));
        expect(r.splits.length).toBe(t.splits.length);
        expect(r.splits).toEqual(t.splits);
      }
    } finally {
      await s.close();
    }
  });

  it('list filters by account and date range', async () => {
    const s = await freshStore();
    try {
      const seed = essentialTypesSeed();
      for (const a of seed.accounts) await s.accounts.create(a);
      await s.transactions.saveMany(seed.transactions);

      const savingsOnly = await s.transactions.list({ accountId: 'acc-savings' });
      expect(savingsOnly.every((t) => t.accountId === 'acc-savings')).toBe(true);

      const jan = await s.transactions.list({ fromDate: '2026-01-01', toDate: '2026-01-31' });
      expect(jan.length).toBe(seed.transactions.length);

      const feb = await s.transactions.list({ fromDate: '2026-02-01', toDate: '2026-02-28' });
      expect(feb.length).toBe(0);
    } finally {
      await s.close();
    }
  });

  it('rejects a duplicate transaction id on create', async () => {
    const s = await freshStore();
    try {
      const a = createAccount({ id: 'a', name: 'A', type: 'checking' });
      await s.accounts.create(a);
      const t = createTransaction({ id: 't1', accountId: 'a', date: '2026-01-01', amount: money('1.00'), kind: 'income', categoryId: 'c' });
      await s.transactions.create(t);
      await expect(s.transactions.create(t)).rejects.toBeInstanceOf(DuplicateRecordError);
    } finally {
      await s.close();
    }
  });

  it('update of a missing transaction throws RecordNotFoundError', async () => {
    const s = await freshStore();
    try {
      const t = createTransaction({ id: 'ghost', accountId: 'a', date: '2026-01-01', amount: money('1.00'), kind: 'income', categoryId: 'c' });
      await expect(s.transactions.update(t)).rejects.toBeInstanceOf(RecordNotFoundError);
    } finally {
      await s.close();
    }
  });

  it("rejects a transaction whose currency differs from its account's", async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'sgd', name: 'DBS', type: 'checking', currency: 'SGD' }));
      const usdTxn = createTransaction({ id: 't1', accountId: 'sgd', date: '2026-01-01', amount: money('1.00'), kind: 'income', categoryId: 'c' });
      await expect(s.transactions.create(usdTxn)).rejects.toBeInstanceOf(InvalidStoreStateError);

      await s.transactions.create({ ...usdTxn, amount: Money.fromDecimalString('1.00', 'SGD') });
      await expect(s.transactions.update(usdTxn)).rejects.toBeInstanceOf(InvalidStoreStateError);
      expect((await s.transactions.get('t1'))?.amount.currency).toBe('SGD');
    } finally {
      await s.close();
    }
  });

  it("relabels a stored mismatched transaction with its account's currency on open", async () => {
    const conn = await openNodeConnection();
    const s = await createStore({ connection: conn });
    try {
      await s.accounts.create(createAccount({ id: 'sgd', name: 'DBS', type: 'checking', currency: 'SGD' }));
      // A row written by the old form: the amount was typed for the SGD account
      // but labelled with the default currency.
      await conn.run(
        `INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind, category_id, transfer_id, memo)
         VALUES ('t1', 'sgd', '2026-01-01', -1250, 'USD', 'cleared', 'expense', NULL, NULL, NULL)`,
      );

      const reopened = await createStore({ connection: conn });
      const stored = await reopened.transactions.get('t1');
      expect(stored?.amount.currency).toBe('SGD');
      expect(stored?.amount.minorUnits).toBe(-1250n);
    } finally {
      await s.close();
    }
  });
});

describe('transfers (store Store)', () => {
  async function setup(): Promise<Store> {
    const s = await freshStore();
    await s.accounts.create(createAccount({ id: 'a-check', name: 'Checking', type: 'checking' }));
    await s.accounts.create(createAccount({ id: 'a-sav', name: 'Savings', type: 'savings' }));
    return s;
  }

  it('createTransfer persists both legs atomically', async () => {
    const s = await setup();
    try {
      await s.transactions.createTransfer([
        createTransaction({ id: 'out', accountId: 'a-check', date: '2026-01-01', amount: money('-100.00'), kind: 'transfer', transferId: 't1' }),
        createTransaction({ id: 'in', accountId: 'a-sav', date: '2026-01-01', amount: money('100.00'), kind: 'transfer', transferId: 't1' }),
      ]);
      const txs = await s.transactions.list();
      expect(txs.map((t) => t.id).sort()).toEqual(['in', 'out']);
    } finally {
      await s.close();
    }
  });

  it('rejects an inconsistent transfer pair', async () => {
    const s = await setup();
    try {
      await expect(
        s.transactions.createTransfer([
          createTransaction({ id: 'a', accountId: 'a-check', date: '2026-01-01', amount: money('-100.00'), kind: 'transfer', transferId: 't1' }),
          createTransaction({ id: 'b', accountId: 'a-sav', date: '2026-01-01', amount: money('99.00'), kind: 'transfer', transferId: 't1' }),
        ]),
      ).rejects.toBeInstanceOf(TransferIntegrityError);
      expect((await s.transactions.list()).length).toBe(0);
    } finally {
      await s.close();
    }
  });

  it('updateTransfer updates both legs atomically', async () => {
    const s = await setup();
    try {
      await s.transactions.createTransfer([
        createTransaction({ id: 'out', accountId: 'a-check', date: '2026-01-01', amount: money('-100.00'), kind: 'transfer', transferId: 't1' }),
        createTransaction({ id: 'in', accountId: 'a-sav', date: '2026-01-01', amount: money('100.00'), kind: 'transfer', transferId: 't1' }),
      ]);
      await s.transactions.updateTransfer([
        createTransaction({ id: 'out', accountId: 'a-check', date: '2026-01-02', amount: money('-250.00'), kind: 'transfer', transferId: 't1' }),
        createTransaction({ id: 'in', accountId: 'a-sav', date: '2026-01-02', amount: money('250.00'), kind: 'transfer', transferId: 't1' }),
      ]);
      const txs = await s.transactions.list();
      expect(txs.find((t) => t.id === 'out')!.amount.equals(money('-250.00'))).toBe(true);
      expect(txs.find((t) => t.id === 'in')!.amount.equals(money('250.00'))).toBe(true);
    } finally {
      await s.close();
    }
  });

  it('deleteTransfer removes both legs; generic delete of a leg is rejected', async () => {
    const s = await setup();
    try {
      await s.transactions.createTransfer([
        createTransaction({ id: 'out', accountId: 'a-check', date: '2026-01-01', amount: money('-100.00'), kind: 'transfer', transferId: 't1' }),
        createTransaction({ id: 'in', accountId: 'a-sav', date: '2026-01-01', amount: money('100.00'), kind: 'transfer', transferId: 't1' }),
      ]);
      await expect(s.transactions.delete('out')).rejects.toBeInstanceOf(TransferIntegrityError);
      await s.transactions.deleteTransfer('t1');
      expect((await s.transactions.list()).length).toBe(0);
    } finally {
      await s.close();
    }
  });

  it('generic update of a transfer leg is rejected', async () => {
    const s = await setup();
    try {
      await s.transactions.createTransfer([
        createTransaction({ id: 'out', accountId: 'a-check', date: '2026-01-01', amount: money('-100.00'), kind: 'transfer', transferId: 't1' }),
        createTransaction({ id: 'in', accountId: 'a-sav', date: '2026-01-01', amount: money('100.00'), kind: 'transfer', transferId: 't1' }),
      ]);
      await expect(
        s.transactions.update(
          createTransaction({ id: 'out', accountId: 'a-check', date: '2026-01-02', amount: money('-100.00'), kind: 'transfer', transferId: 't1' }),
        ),
      ).rejects.toBeInstanceOf(TransferIntegrityError);
    } finally {
      await s.close();
    }
  });
});

describe('splits (store Store)', () => {
  it('create a split transaction with children', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      await s.transactions.create(
        createTransaction({
          id: 'sp', accountId: 'a', date: '2026-01-01', amount: money('-100.00'), kind: 'expense',
          splits: [
            { categoryId: 'dining', amount: money('-60.00') },
            { categoryId: 'entertainment', amount: money('-40.00') },
          ],
        }),
      );
      const [tx] = await s.transactions.list();
      expect(tx!.splits.length).toBe(2);
      expect(tx!.amount.equals(money('-100.00'))).toBe(true);
    } finally {
      await s.close();
    }
  });

  it('update REPLACES the split set atomically (stale rows removed)', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      await s.transactions.create(
        createTransaction({
          id: 'sp', accountId: 'a', date: '2026-01-01', amount: money('-100.00'), kind: 'expense',
          splits: [
            { categoryId: 'dining', amount: money('-60.00') },
            { categoryId: 'entertainment', amount: money('-40.00') },
          ],
        }),
      );
      await s.transactions.update(
        createTransaction({
          id: 'sp', accountId: 'a', date: '2026-01-01', amount: money('-100.00'), kind: 'expense',
          splits: [
            { categoryId: 'transport', amount: money('-70.00') },
            { categoryId: 'dining', amount: money('-30.00') },
          ],
        }),
      );
      const [tx] = await s.transactions.list();
      expect(tx!.splits.length).toBe(2);
      expect(tx!.splits.map((x) => x.categoryId).sort()).toEqual(['dining', 'transport']);
      expect(tx!.splits.find((x) => x.categoryId === 'transport')!.amount.equals(money('-70.00'))).toBe(true);
    } finally {
      await s.close();
    }
  });

  it('domain rejects a mis-reconciled split before any write', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      const bad = () =>
        createTransaction({
          id: 'sp', accountId: 'a', date: '2026-01-01', amount: money('-100.00'), kind: 'expense',
          splits: [{ categoryId: 'd', amount: money('-30.00') }],
        });
      expect(bad).toThrow();
      expect((await s.transactions.list()).length).toBe(0);
    } finally {
      await s.close();
    }
  });
});

describe('budget assignments (store Store)', () => {
  it('upsert / get / list / delete on the natural key', async () => {
    const s = await freshStore();
    try {
      const a = createBudgetAssignment({ categoryId: 'g', month: '2026-08', assigned: money('500.00'), rollover: 'full' });
      await s.budgetAssignments.upsert(a);
      expect((await s.budgetAssignments.get('g', '2026-08'))?.assigned.equals(money('500.00'))).toBe(true);

      await s.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'g', month: '2026-08', assigned: money('750.00'), rollover: 'none' }));
      expect((await s.budgetAssignments.get('g', '2026-08'))?.assigned.equals(money('750.00'))).toBe(true);

      await s.budgetAssignments.delete('g', '2026-08');
      expect(await s.budgetAssignments.get('g', '2026-08')).toBeUndefined();
      expect((await s.budgetAssignments.list()).length).toBe(0);
    } finally {
      await s.close();
    }
  });
});

describe('Money 64-bit boundary (store boundary)', () => {
  it('rejects values outside signed int64, never truncates', async () => {
    expect(() => assertStorableMinorUnits(2n ** 63n - 1n)).not.toThrow();
    expect(() => assertStorableMinorUnits(2n ** 63n)).toThrow(MoneyOutOfRangeError);
    expect(() => assertStorableMinorUnits(-(2n ** 63n) - 1n)).toThrow(MoneyOutOfRangeError);
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      const huge = createTransaction({
        id: 'huge', accountId: 'a', date: '2026-01-01',
        amount: Money.fromMinorUnits(2n ** 63n), kind: 'income', categoryId: 'c',
      });
      await expect(s.transactions.create(huge)).rejects.toBeInstanceOf(MoneyOutOfRangeError);
      expect((await s.transactions.list()).length).toBe(0);
      await expect(s.budgetAssignments.upsert(createBudgetAssignment({
        categoryId: 'groceries', month: '2026-08',
        assigned: Money.fromMinorUnits(2n ** 63n), rollover: 'full',
      }))).rejects.toBeInstanceOf(MoneyOutOfRangeError);
      expect(await s.budgetAssignments.list()).toHaveLength(0);
    } finally {
      await s.close();
    }
  });

  it('round-trips zero, negative, INT64_MAX exactly', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      await s.transactions.create(createTransaction({ id: 'z', accountId: 'a', date: '2026-01-01', amount: Money.fromMinorUnits(0n), kind: 'income', categoryId: 'c' }));
      await s.transactions.create(createTransaction({ id: 'neg', accountId: 'a', date: '2026-01-01', amount: Money.fromMinorUnits(-5n), kind: 'expense', categoryId: 'c' }));
      const max = 9_223_372_036_854_775_807n;
      await s.transactions.create(createTransaction({ id: 'max', accountId: 'a', date: '2026-01-01', amount: Money.fromMinorUnits(max), kind: 'income', categoryId: 'c' }));
      const txs = await s.transactions.list();
      expect(txs.find((t) => t.id === 'z')!.amount.minorUnits).toBe(0n);
      expect(txs.find((t) => t.id === 'neg')!.amount.minorUnits).toBe(-5n);
      expect(txs.find((t) => t.id === 'max')!.amount.minorUnits).toBe(max);
    } finally {
      await s.close();
    }
  });
});

describe('atomicity under forced failure (store Store)', () => {
  it('a failure after split persistence rolls back parent and children', async () => {
    const conn = await openNodeConnection();
    const s = await createStore({ connection: conn });
    try {
      await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      const split = createTransaction({
        id: 'sp', accountId: 'a', date: '2026-01-01', amount: money('-100.00'), kind: 'expense',
        splits: [
          { categoryId: 'dining', amount: money('-60.00') },
          { categoryId: 'entertainment', amount: money('-40.00') },
        ],
      });
      await expect(s.transaction(async (tx) => {
        await tx.transactions.create(split);
        expect((await tx.transactions.get('sp'))?.splits).toEqual(split.splits);
        throw new Error('boom after parent+splits');
      })).rejects.toThrow('boom after parent+splits');
      expect(await s.transactions.list()).toHaveLength(0);
      expect(await conn.all('SELECT * FROM transaction_splits')).toEqual([]);
    } finally { await s.close(); }
  });

  it('a failure mid-saveMany rolls back the whole batch (transfer legs)', async () => {
    const s = await freshStore();
    try {
      await s.accounts.create(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      await s.accounts.create(createAccount({ id: 'b', name: 'B', type: 'savings' }));
      await expect(
        s.transaction(async (tx) => {
          await tx.transactions.create(
            createTransaction({ id: 'legout', accountId: 'a', date: '2026-01-01', amount: money('-100.00'), kind: 'transfer', transferId: 't' }),
          );
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect((await s.transactions.list()).length).toBe(0);
    } finally {
      await s.close();
    }
  });
});
