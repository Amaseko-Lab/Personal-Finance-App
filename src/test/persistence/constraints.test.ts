import { describe, it, expect } from 'vitest';
import { openNodeConnection } from '../../persistence/node/open-node';
import { createStore } from '../../store';
import { createTransaction } from '../../domain/ledger/transaction';
import { acceptanceSeed, seedStore, money } from '../store/fixtures';

/** SQL defense-in-depth checks on the same initialized connection as the app. */
describe('production relational constraints', () => {
  async function open() {
    const conn = await openNodeConnection();
    const store = await createStore({ connection: conn });
    return { conn, store };
  }

  it('rejects a transaction referencing an unknown account in the Store and in SQL', async () => {
    const { conn, store } = await open();
    try {
      const orphan = createTransaction({
        id: 'x', accountId: 'no-such-account', date: '2026-01-01',
        amount: money('-10.00'), kind: 'expense', categoryId: 'c',
      });
      await expect(store.transactions.create(orphan)).rejects.toThrow();
      await expect(conn.run(
        'INSERT INTO transactions (id, account_id, date, amount_cents, currency, status, kind) VALUES (?,?,?,?,?,?,?)',
        ['raw-orphan', 'no-such-account', '2026-01-01', -1000n, 'USD', 'cleared', 'expense'],
      )).rejects.toThrow();
      expect(await store.transactions.list()).toHaveLength(0);
    } finally { await store.close(); }
  });

  it('budget-assignment primary key rejects a raw duplicate (category, month)', async () => {
    const { conn, store } = await open();
    try {
      const sql = 'INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover) VALUES (?,?,?,?,?)';
      await conn.run(sql, ['groceries', '2026-08', 10000n, 'USD', 'none']);
      await expect(conn.run(sql, ['groceries', '2026-08', 99999n, 'USD', 'none'])).rejects.toThrow();
      expect((await store.budgetAssignments.get('groceries', '2026-08'))?.assigned.minorUnits).toBe(10000n);
    } finally { await store.close(); }
  });

  it('rollover-policy CHECK rejects an unknown value at the SQL layer', async () => {
    const { conn, store } = await open();
    try {
      await expect(conn.run(
        'INSERT INTO budget_assignments (category_id, month, assigned_cents, currency, rollover) VALUES (?,?,?,?,?)',
        ['groceries', '2026-09', 100n, 'USD', 'mystery'],
      )).rejects.toThrow();
      expect(await store.budgetAssignments.list()).toHaveLength(0);
    } finally { await store.close(); }
  });

  it('deleting an account cascades its transactions and split children only', async () => {
    const { conn, store } = await open();
    try {
      await seedStore(store, acceptanceSeed());
      expect(await conn.all('SELECT * FROM transaction_splits')).toHaveLength(2);
      await store.accounts.delete('acc-checking');
      // Account deletion preserves the other account's leg, as before this cleanup.
      expect((await store.transactions.list()).map((t) => t.id)).toEqual(['t-transfer-in']);
      expect((await store.accounts.list()).map((a) => a.id)).toEqual(['acc-savings']);
      expect(await conn.all('SELECT * FROM transaction_splits')).toEqual([]);
    } finally { await store.close(); }
  });
});
