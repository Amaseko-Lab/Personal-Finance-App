import { describe, it, expect } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { Ledger } from '../../domain/ledger/ledger';
import { Budget } from '../../domain/budget/budget';
import { month } from '../../domain/budget/month';
import { acceptanceSeed, essentialTypesSeed } from './fixtures';

/**
 * §31 — domain reconstruction acceptance test against the PRODUCTION Store.
 *
 * Writes the canonical acceptance dataset through the production Store API,
 * closes/reopens (via the documented replace-restore reopen path, since the
 * Node-WASM build is in-memory and cannot reopen a file across connections),
 * then rebuilds Ledger + Budget from reloaded records and asserts the exact
 * expected financial results. This proves the production API, not spike
 * helpers, preserves Money/Ledger/Budget semantics.
 */
async function freshStore(): Promise<Store> {
  return createMemoryStore();
}

describe('domain reconstruction through the production Store (§31)', () => {
  it('acceptance dataset: identical balances, net worth, income, spending and budget', async () => {
    const seed = acceptanceSeed();
    const beforeLedger = Ledger.from(seed.accounts, seed.transactions);
    const beforeBudget = Budget.from(seed.assignments, beforeLedger);

    // Write through the production Store.
    const original = await freshStore();
    for (const a of seed.accounts) await original.accounts.create(a);
    await original.transactions.saveMany(seed.transactions);
    for (const a of seed.assignments) await original.budgetAssignments.upsert(a);
    const backup = await original.backup.export();
    await original.close();

    // Reopen by replacing a fresh store (the production reload path).
    const reopened = await freshStore();
    try {
      await reopened.backup.restore(backup);
      const [accounts, transactions, assignments] = await Promise.all([
        reopened.accounts.list(),
        reopened.transactions.list(),
        reopened.budgetAssignments.list(),
      ]);

      const afterLedger = Ledger.from(accounts, transactions);
      const afterBudget = Budget.from(assignments, afterLedger);

      // Stage 0.5 acceptance numbers, recomputed from reloaded records.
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
      await reopened.close();
    }
  });

  it('essential types: pending excluded, transfer re-linked, split reconciled after reload', async () => {
    const seed = essentialTypesSeed();
    const before = Ledger.from(seed.accounts, seed.transactions);

    const original = await freshStore();
    for (const a of seed.accounts) await original.accounts.create(a);
    await original.transactions.saveMany(seed.transactions);
    for (const a of seed.assignments) await original.budgetAssignments.upsert(a);
    const backup = await original.backup.export();
    await original.close();

    const reopened = await freshStore();
    try {
      await reopened.backup.restore(backup);
      const [accounts, transactions, assignments] = await Promise.all([
        reopened.accounts.list(),
        reopened.transactions.list(),
        reopened.budgetAssignments.list(),
      ]);
      const after = Ledger.from(accounts, transactions);
      expect(transactions).toHaveLength(seed.transactions.length);
      for (const t of seed.transactions) {
        expect(transactions.find((r) => r.id === t.id)).toEqual(t);
      }
      expect(after.accountBalance('acc-checking').minorUnits).toBe(before.accountBalance('acc-checking').minorUnits);
      expect(after.clearedBalance('acc-checking').minorUnits).toBe(before.clearedBalance('acc-checking').minorUnits);
      expect(after.netWorth().minorUnits).toBe(before.netWorth().minorUnits);
      expect(after.ordinaryIncome().minorUnits).toBe(before.ordinaryIncome().minorUnits);
      expect(after.ordinarySpending().minorUnits).toBe(before.ordinarySpending().minorUnits);
      // Pending excluded from cleared/authoritative reporting, before and after.
      expect(after.categorySpending('cat-groceries').minorUnits).toBe(15000n);
      expect(after.categoryNetSpendingForMonth('2026-01').get('cat-groceries')!.minorUnits).toBe(15000n);
      expect(after.transfers().length).toBe(1);
      const budget = Budget.from(assignments, after);
      expect(budget.categoryForMonth('cat-groceries', month('2026-01')).spent.minorUnits).toBe(15000n);
    } finally {
      await reopened.close();
    }
  });
});
