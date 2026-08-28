import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { openPersistence } from '../../persistence/open';
import type { SqliteConnection } from '../../persistence/connection';
import type { PersistenceStore } from '../../persistence/sqlite-repos';
import { MoneyOutOfRangeError } from '../../persistence/errors';
import { assertStorableMinorUnits } from '../../persistence/int64';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { Money } from '../../domain/money/money';
import { acceptanceSeed, seedStore, money } from './spike-fixtures';

/**
 * Spike §20/§22/§23 — relational integrity (foreign keys), schema constraints,
 * the Money 64-bit boundary, delete behavior, and the corruption/overflow
 * posture. SQL constraints are defense-in-depth behind the authoritative domain.
 */
describe('constraints, integrity & the Money boundary (§20, §22, §23)', () => {
  async function open(): Promise<{ conn: SqliteConnection; store: PersistenceStore }> {
    const conn = await openNodeConnection();
    const { store } = await openPersistence(conn);
    return { conn, store };
  }

  it('foreign keys are enforced: a transaction referencing an unknown account is rejected', async () => {
    const { store } = await open();
    try {
      const orphan = createTransaction({
        id: 'x', accountId: 'no-such-account', date: '2026-01-01', amount: money('-10.00'), kind: 'expense', categoryId: 'c',
      });
      await expect(store.transactions.save(orphan)).rejects.toThrow();
      expect((await store.transactions.list()).length).toBe(0);
    } finally {
      await store.close();
    }
  });

  it('budget-assignment primary key rejects a raw duplicate (category, month)', async () => {
    const { conn } = await open();
    try {
      await conn.run('INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover) VALUES (?,?,?,?,?)', [
        'groceries', '2026-08', 10000, 'USD', 'none',
      ]);
      await expect(
        conn.run('INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover) VALUES (?,?,?,?,?)', [
          'groceries', '2026-08', 99999, 'USD', 'none',
        ]),
      ).rejects.toThrow();
    } finally {
      await conn.close();
    }
  });

  it('rollover-policy CHECK constraint rejects an unknown value at the SQL layer', async () => {
    const { conn } = await open();
    try {
      await expect(
        conn.run('INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover) VALUES (?,?,?,?,?)', [
          'groceries', '2026-09', 100, 'USD', 'mystery',
        ]),
      ).rejects.toThrow();
    } finally {
      await conn.close();
    }
  });

  it('Money outside signed 64-bit is rejected at the adapter boundary, never truncated', async () => {
    // direct boundary check
    expect(() => assertStorableMinorUnits(2n ** 63n - 1n)).not.toThrow();
    expect(() => assertStorableMinorUnits(2n ** 63n)).toThrow(MoneyOutOfRangeError);
    expect(() => assertStorableMinorUnits(-(2n ** 63n) - 1n)).toThrow(MoneyOutOfRangeError);

    // via the transaction repository
    const { store } = await open();
    try {
      await store.accounts.save(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      const huge = createTransaction({
        id: 'huge', accountId: 'a', date: '2026-01-01',
        amount: Money.fromMinorUnits(2n ** 63n), // valid domain Money (unbounded bigint)
        kind: 'income', categoryId: 'c',
      });
      await expect(store.transactions.save(huge)).rejects.toBeInstanceOf(MoneyOutOfRangeError);
      expect((await store.transactions.list()).length).toBe(0);

      // via the budget-assignment repository
      const bigAssignment = createBudgetAssignment({
        categoryId: 'groceries', month: '2026-08',
        assigned: Money.fromMinorUnits(2n ** 63n), rollover: 'full',
      });
      await expect(store.budgetAssignments.save(bigAssignment)).rejects.toBeInstanceOf(MoneyOutOfRangeError);
    } finally {
      await store.close();
    }
  });

  it('large-but-in-range minor units round-trip exactly (no number coercion)', async () => {
    const { store } = await open();
    try {
      await store.accounts.save(createAccount({ id: 'a', name: 'A', type: 'checking' }));
      const big = 9_223_372_036_854_775_807n; // = INT64_MAX
      await store.transactions.save(
        createTransaction({
          id: 'big', accountId: 'a', date: '2026-01-01',
          amount: Money.fromMinorUnits(big), kind: 'income', categoryId: 'c',
        }),
      );
      const [tx] = await store.transactions.list();
      expect(tx!.amount.equals(Money.fromMinorUnits(big))).toBe(true);
      expect(tx!.amount.minorUnits).toBe(big);
    } finally {
      await store.close();
    }
  });

  it('deleting an account cascades to its transactions and splits', async () => {
    const { store } = await open();
    try {
      const seed = acceptanceSeed();
      await seedStore(store, seed);
      await store.accounts.delete('acc-checking');
      const txs = await store.transactions.list();
      // 4 of the 5 transactions live on checking (incl. the transfer's "out"
      // leg) and are cascaded away; the savings-side transfer leg survives,
      // because it belongs to the still-existing savings account.
      expect(txs.length).toBe(1);
      expect(txs[0]!.id).toBe('t-transfer-in');
      expect((await store.accounts.list()).length).toBe(1);
    } finally {
      await store.close();
    }
  });

  it('a clean database reports a clean integrity_check', async () => {
    const { store } = await open();
    try {
      expect(await store.integrity()).toBe('');
    } finally {
      await store.close();
    }
  });
});