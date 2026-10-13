import { describe, it, expect } from 'vitest';
import { Ledger } from '../../domain/ledger/ledger';
import { Budget } from '../../domain/budget/budget';
import { month } from '../../domain/budget/month';
import { openNodeConnection } from '../../persistence/node/open-node';
import { openPersistence } from '../../persistence/open';
import { exportBackup, restoreBackup } from '../../persistence/backup';
import type { PersistenceStore } from '../../persistence/sqlite-repos';
import {
  acceptanceSeed,
  essentialTypesSeed,
  seedStore,
} from './spike-fixtures';

async function freshStore(): Promise<PersistenceStore> {
  const conn = await openNodeConnection();
  const { store } = await openPersistence(conn);
  return store;
}

/**
 * Spike §8/§9 — exact round-trip and identical derived results after reload.
 * The authoritative derivation (Ledger + Budget) runs against the seed records
 * AND against the records recovered from SQLite; both must produce identical
 * Money values. Persistence must never create alternate financial semantics.
 */
describe('persistence round-trip (§8, §9)', () => {
  it('§9 acceptance dataset: identical balances, net worth, income, spending, categories and budget', async () => {
    const seed = acceptanceSeed();
    const beforeLedger = Ledger.from(seed.accounts, seed.transactions);
    const beforeBudget = Budget.from(seed.assignments, beforeLedger);

    const store = await freshStore();
    try {
      await seedStore(store, seed);

      const accounts = await store.accounts.list();
      const transactions = await store.transactions.list();
      const assignments = await store.budgetAssignments.list();

      const afterLedger = Ledger.from(accounts, transactions);
      const afterBudget = Budget.from(assignments, afterLedger);

      // Stage 0.5 acceptance numbers, recomputed from the reloaded records.
      expect(afterLedger.accountBalance('acc-checking').minorUnits).toBe(375000n);
      expect(afterLedger.accountBalance('acc-savings').minorUnits).toBe(100000n);
      expect(afterLedger.netWorth().minorUnits).toBe(475000n);
      expect(afterLedger.ordinaryIncome().minorUnits).toBe(500000n);
      expect(afterLedger.ordinarySpending().minorUnits).toBe(25000n);
      expect(afterLedger.categorySpending('cat-groceries').minorUnits).toBe(15000n);
      expect(afterLedger.categorySpending('cat-dining').minorUnits).toBe(6000n);
      expect(afterLedger.categorySpending('cat-entertainment').minorUnits).toBe(4000n);
      expect(afterLedger.transferOutflow().minorUnits).toBe(100000n);
      expect(afterLedger.transferInflow().minorUnits).toBe(100000n);

      // Derived equality, pre-persistence vs post-reload.
      expect(afterLedger.netWorth().minorUnits).toBe(beforeLedger.netWorth().minorUnits);
      expect(afterLedger.ordinaryIncome().minorUnits).toBe(beforeLedger.ordinaryIncome().minorUnits);
      expect(afterLedger.ordinarySpending().minorUnits).toBe(beforeLedger.ordinarySpending().minorUnits);
      for (const cat of ['cat-groceries', 'cat-dining', 'cat-entertainment', 'cat-salary']) {
        expect(afterLedger.categorySpending(cat).minorUnits).toBe(beforeLedger.categorySpending(cat).minorUnits);
        const b = beforeBudget.categoryForMonth(cat, month('2026-08'));
        const a = afterBudget.categoryForMonth(cat, month('2026-08'));
        expect(a.assigned.minorUnits).toBe(b.assigned.minorUnits);
        expect(a.carryIn.minorUnits).toBe(b.carryIn.minorUnits);
        expect(a.available.minorUnits).toBe(b.available.minorUnits);
        expect(a.spent.minorUnits).toBe(b.spent.minorUnits);
        expect(a.remaining.minorUnits).toBe(b.remaining.minorUnits);
        expect(a.rollover).toBe(b.rollover);
      }
    } finally {
      await store.close();
    }
  });

  it('§8: every transaction type round-trips exactly and re-derives identically', async () => {
    const seed = essentialTypesSeed();
    const before = Ledger.from(seed.accounts, seed.transactions);

    const store = await freshStore();
    try {
      await seedStore(store, seed);

      const [accounts, transactions, assignments] = await Promise.all([
        store.accounts.list(),
        store.transactions.list(),
        store.budgetAssignments.list(),
      ]);

      // Exact Money equality for every stored transaction (no precision loss,
      // no number coercion).
      expect(transactions.length).toBe(seed.transactions.length);
      for (const t of seed.transactions) {
        const r = transactions.find((x) => x.id === t.id)!;
        expect(r.amount.equals(t.amount)).toBe(true);
        expect(r.amount.currency).toBe('USD');
        expect(r.status).toBe(t.status);
        expect(r.kind).toBe(t.kind);
        expect(r.splits.length).toBe(t.splits.length);
        for (let i = 0; i < t.splits.length; i++) {
          expect(r.splits[i]!.amount.equals(t.splits[i]!.amount)).toBe(true);
          expect(r.splits[i]!.categoryId).toBe(t.splits[i]!.categoryId);
        }
      }

      const after = Ledger.from(accounts, transactions);
      expect(after.accountBalance('acc-checking').minorUnits).toBe(before.accountBalance('acc-checking').minorUnits);
      expect(after.clearedBalance('acc-checking').minorUnits).toBe(before.clearedBalance('acc-checking').minorUnits);
      expect(after.netWorth().minorUnits).toBe(before.netWorth().minorUnits);
      expect(after.ordinaryIncome().minorUnits).toBe(before.ordinaryIncome().minorUnits);
      expect(after.ordinarySpending().minorUnits).toBe(before.ordinarySpending().minorUnits);
      // Pending excluded from cleared/authoritative reporting (before and after alike).
      expect(after.categorySpending('cat-groceries').minorUnits).toBe(15000n);
      expect(after.categoryNetSpendingForMonth('2026-01').get('cat-groceries')!.minorUnits).toBe(15000n);
      // The transfer pair is recovered and re-links.
      expect(after.transfers().length).toBe(1);

      // Budget built from the reloaded assignments and ledger.
      const budget = Budget.from(assignments, after);
      expect(budget.categoryForMonth('cat-groceries', month('2026-01')).spent.minorUnits).toBe(15000n);
    } finally {
      await store.close();
    }
  });
});

/**
 * Reopen durability at the Node layer is not possible (the official Node-WASM
 * build is in-memory only — no real FS VFS). True cross-page-reload durability
 * with OPFS is proven by the browser Playwright test. Here we prove the
 * closest Node equivalent: a full backup → fresh store → restore round-trip
 * reconstructs identical financial results on a brand-new database.
 */
describe('reload proxy: backup → fresh store → restore (§15)', () => {
  it('export, wipe, restore and rebuild identical Ledger/Budget', async () => {
    const seed = acceptanceSeed();
    const beforeLedger = Ledger.from(seed.accounts, seed.transactions);

    // Original database: seed + export.
    const original = await freshStore();
    await seedStore(original, seed);
    const backup = await exportBackup(original);
    await original.close();

    // Fresh/empty database: restore the backup.
    const restored = await freshStore();
    try {
      const restoredAccounts = await restored.accounts.list();
      const restoredTx = await restored.transactions.list();
      const restoredAssign = await restored.budgetAssignments.list();
      expect(restoredAccounts.length).toBe(0);
      expect(restoredTx.length).toBe(0);
      expect(restoredAssign.length).toBe(0);
      await restoreBackup(restored, backup);

      const accounts = await restored.accounts.list();
      const transactions = await restored.transactions.list();
      const assignments = await restored.budgetAssignments.list();
      expect(accounts.length).toBe(2);
      expect(transactions.length).toBe(5);
      expect(assignments.length).toBe(3);

      const afterLedger = Ledger.from(accounts, transactions);
      const afterBudget = Budget.from(assignments, afterLedger);
      expect(afterLedger.accountBalance('acc-checking').minorUnits).toBe(375000n);
      expect(afterLedger.netWorth().minorUnits).toBe(475000n);
      expect(afterLedger.ordinaryIncome().minorUnits).toBe(beforeLedger.ordinaryIncome().minorUnits);
      // Money exactness preserved through JSON.
      for (const t of seed.transactions) {
        const r = transactions.find((x) => x.id === t.id)!;
        expect(r.amount.equals(t.amount)).toBe(true);
      }
      const b0 = Budget.from(seed.assignments, beforeLedger);
      expect(afterBudget.categoryForMonth('cat-groceries', month('2026-08')).remaining.minorUnits).toBe(
        b0.categoryForMonth('cat-groceries', month('2026-08')).remaining.minorUnits,
      );
    } finally {
      await restored.close();
    }
  });
});