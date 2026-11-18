import { afterEach, describe, it, expect } from 'vitest';
import { categoryLabel, loadOverview, UNKNOWN_CATEGORY_LABEL } from '../../app/overview/query';
import { createCategory } from '../../domain/categorization/category';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { createGoal, createGoalContribution } from '../../domain/goals';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';
import { InvalidStoreStateError } from '../../store';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let store: Store | undefined;
afterEach(async () => { await store?.close(); store = undefined; });

/**
 * A balanced dataset: checking carries opening + income + expense across months,
 * savings a February opening, credit a March opening, one budget row, one goal.
 * Net worth = 1960 + 300 - 200 = 2060; March flow = income 600 / spending 40.
 */
async function seedOverview(store: Store): Promise<void> {
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.accounts.create(createAccount({ id: 'credit', name: 'Credit Card', type: 'credit' }));
  await store.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings' }));
  await store.transactions.saveMany([
    createTransaction({ id: 'ob-c', accountId: 'checking', date: '2026-01-15', amount: usd('1000'), kind: 'openingBalance' }),
    createTransaction({ id: 'inc', accountId: 'checking', date: '2026-01-20', amount: usd('500'), kind: 'income', categoryId: 'salary' }),
    createTransaction({ id: 'exp', accountId: 'checking', date: '2026-01-25', amount: usd('-100'), kind: 'expense', categoryId: 'food' }),
    createTransaction({ id: 'mar-inc', accountId: 'checking', date: '2026-03-05', amount: usd('600'), kind: 'income', categoryId: 'salary' }),
    createTransaction({ id: 'ob-x', accountId: 'credit', date: '2026-03-05', amount: usd('-200'), kind: 'openingBalance' }),
    createTransaction({ id: 'ob-s', accountId: 'savings', date: '2026-02-10', amount: usd('300'), kind: 'openingBalance' }),
    createTransaction({ id: 'mar-exp', accountId: 'checking', date: '2026-03-20', amount: usd('-40'), kind: 'expense', categoryId: 'food' }),
    createTransaction({ id: 'pending', accountId: 'checking', date: '2026-03-21', amount: usd('9999'), kind: 'income', categoryId: 'salary', status: 'pending' }),
  ]);
  await store.budgetAssignments.upsert(
    createBudgetAssignment({ categoryId: 'food', month: '2026-03', assigned: usd('150'), rollover: 'none' }),
  );
  await store.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('1000') }));
  await store.goalContributions.create(
    createGoalContribution({ id: 'r1', goalId: 'reserve', date: '2026-03-02', amount: usd('150') }),
  );
}

describe('loadOverview — one fact snapshot for the whole Overview', () => {
  it('composes net worth, accounts, flows, budget and goal pulses, recent and history', async () => {
    store = await createMemoryStore();
    await seedOverview(store);
    const model = await loadOverview(store, '2026-03');

    expect(model.month).toBe('2026-03');
    expect(model.asOfDate).toBe('2026-03-31');
    expect(model.currency).toBe('USD');
    expect(model.netWorth.minorUnits).toBe(206000n);
    expect(model.netWorth.toDecimalString()).toBe('2060.00'); // pending 9999 excluded

    // Accounts are deterministic: name asc, then id asc.
    expect(model.accounts.map((row) => row.account.name)).toEqual(['Checking', 'Credit Card', 'Savings']);
    const checking = model.accounts[0]!;
    // Current balance includes the pending 9999 income; cleared balance does not.
    expect(checking.currentBalance.minorUnits).toBe(1195900n);
    expect(checking.clearedBalance.minorUnits).toBe(196000n);
    expect(checking.archived).toBe(false);

    // March ordinary flow (income 600, spending magnitude 40, net 560).
    expect(model.monthFlow.income.minorUnits).toBe(60000n);
    expect(model.monthFlow.spending.minorUnits).toBe(4000n);
    expect(model.monthFlow.ordinaryNet.minorUnits).toBe(56000n);

    // Budget pulse for March: assigned 150, spent 40, remaining 110, one active category.
    expect(model.budgetPulse.assigned.minorUnits).toBe(15000n);
    expect(model.budgetPulse.spent.minorUnits).toBe(4000n);
    expect(model.budgetPulse.remaining.minorUnits).toBe(11000n);
    // No rollover, so available = assigned; 40 of 150 is 26.67% (2667 bp, rounded half away from zero).
    expect(model.budgetPulse.available.minorUnits).toBe(15000n);
    expect(model.budgetPulse.usedBp).toBe(2667n);
    expect(model.budgetPulse.overspentCount).toBe(0);
    expect(model.budgetPulse.categoryCount).toBe(1);

    // Goal pulse: liquid 2260, remaining 110, goals 150 → available 2000.
    expect(model.goalPulse.liquidCleared.minorUnits).toBe(226000n);
    expect(model.goalPulse.budgetRemaining.minorUnits).toBe(11000n);
    expect(model.goalPulse.allocatedToGoals.minorUnits).toBe(15000n);
    expect(model.goalPulse.availableToBudget.minorUnits).toBe(200000n);
    expect(model.goalPulse.availableCapacity.minorUnits).toBe(200000n);

    // Recent transactions: newest-first, default limit, pending included as data.
    expect(model.recentTransactions.items.map((i) => i.transaction.id)).toEqual([
      'pending', 'mar-exp', 'mar-inc', 'ob-x', 'ob-s',
    ]);

    // History: 24 monthly points default, ending at the selected month.
    expect(model.netWorthHistory.id).toBe('net-worth-history');
    expect(model.netWorthHistory.label).toBe('Net worth');
    expect(model.netWorthHistory.currency).toBe('USD');
    expect(model.netWorthHistory.points).toHaveLength(24);
    expect(model.netWorthHistory.points[23]!.id).toBe('nw-2026-03');
    expect(model.netWorthHistory.points[23]!.value.minorUnits).toBe(206000n);
    // Early empty months are retained as honest zero samples.
    expect(model.netWorthHistory.points[0]!.value.minorUnits).toBe(0n);
    expect(model.netWorthHistory.points[0]!.tone).toBe('neutral');

    // Monthly flow mirrors the same month sequence (24 points from 2024-04..2026-03).
    const expectedMonths = monthRange('2026-03', 24);
    expect(model.monthlyFlow.periods.map((p) => p.id)).toEqual(expectedMonths.map(flowId));
    expect(model.netWorthHistory.points.map((p) => p.sourcePeriod.from)).toEqual(
      expectedMonths.map((mm) => `${mm}-01`),
    );

    expect(model.history.months).toBe(24);
    expect(model.history.from).toBe('2024-04');
    expect(model.history.to).toBe('2026-03');
    expect(model.history.earliestFactDate).toBe('2026-01-15');
    expect(model.history.hasAnyTransaction).toBe(true);
  });

  it('honours the historyMonths and recentLimit options', async () => {
    store = await createMemoryStore();
    await seedOverview(store);
    const model = await loadOverview(store, '2026-03', { historyMonths: 3, recentLimit: 2 });
    expect(model.history.months).toBe(3);
    expect(model.history.from).toBe('2026-01');
    expect(model.history.to).toBe('2026-03');
    expect(model.netWorthHistory.points).toHaveLength(3);
    expect(model.netWorthHistory.points[0]!.sourcePeriod).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(model.recentTransactions.items).toHaveLength(2);
  });

  it('reports budget overspending and missing-assignment categories in the pulse', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.transactions.saveMany([
      createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('500'), kind: 'openingBalance' }),
      createTransaction({ id: 'food-spend', accountId: 'checking', date: '2026-08-02', amount: usd('-300'), kind: 'expense', categoryId: 'food' }),
      createTransaction({ id: 'quiet-spend', accountId: 'checking', date: '2026-08-03', amount: usd('-50'), kind: 'expense', categoryId: 'quiet' }),
    ]);
    await store.budgetAssignments.upsert(
      createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' }),
    );
    const model = await loadOverview(store, '2026-08');
    // food: 200 - 300 = -100 overspent; quiet: 0 - 50 = -50 overspent (missing assignment).
    expect(model.budgetPulse.assigned.minorUnits).toBe(20000n);
    expect(model.budgetPulse.spent.minorUnits).toBe(35000n);
    expect(model.budgetPulse.remaining.minorUnits).toBe(-15000n);
    expect(model.budgetPulse.overspentCount).toBe(2);
    expect(model.budgetPulse.categoryCount).toBe(2);
    // Goal pulse reads the signed overspend: available = 150 - (-150) = 300.
    expect(model.goalPulse.liquidCleared.minorUnits).toBe(15000n);
    expect(model.goalPulse.budgetRemaining.minorUnits).toBe(-15000n);
    expect(model.goalPulse.availableToBudget.minorUnits).toBe(30000n);
  });

  it('labels real, archived and unrecorded categories distinctly, never as "deleted"', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.categories.create(createCategory({ id: 'groc', name: 'Groceries' }));
    await store.categories.create(createCategory({ id: 'trip', name: 'Travel', archived: true }));
    const opaque = '3f2a9c1e-7b64-4d0a-9e55-0c1d2e3f4a5b';
    await store.transactions.saveMany([
      createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('500'), kind: 'openingBalance' }),
      createTransaction({ id: 'a', accountId: 'checking', date: '2026-08-02', amount: usd('-40'), kind: 'expense', categoryId: 'groc' }),
      createTransaction({ id: 'b', accountId: 'checking', date: '2026-08-03', amount: usd('-30'), kind: 'expense', categoryId: 'trip' }),
      createTransaction({ id: 'c', accountId: 'checking', date: '2026-08-04', amount: usd('-20'), kind: 'expense', categoryId: 'dining' }),
      createTransaction({ id: 'd', accountId: 'checking', date: '2026-08-05', amount: usd('-10'), kind: 'expense', categoryId: opaque }),
    ]);
    const model = await loadOverview(store, '2026-08');
    expect(model.spendingByCategory.map((row) => row.label)).toEqual(['Groceries', 'Travel (archived)', 'dining', 'Unknown category']);
    expect(JSON.stringify(model)).not.toContain('Deleted category');
    // An id with no record reads as Budget reads it (the id), and an opaque id is never shown raw.
    expect(categoryLabel('removed', [])).toBe('removed');
    expect(categoryLabel(opaque, [])).toBe(UNKNOWN_CATEGORY_LABEL);
    expect(categoryLabel('groc', [{ id: 'groc', name: 'Groceries', archived: false }])).toBe('Groceries');
  });

  it('names the same labels on budget alert rows', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.categories.create(createCategory({ id: 'trip', name: 'Travel', archived: true }));
    await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'trip', month: '2026-08', assigned: usd('10'), rollover: 'full' }));
    await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId: 'dining', month: '2026-08', assigned: usd('10'), rollover: 'full' }));
    const model = await loadOverview(store, '2026-08');
    expect(model.budgetRows.map((row) => row.name).sort()).toEqual(['Travel (archived)', 'dining']);
  });

  it('clamps a negative availability to a zero capacity while keeping the signed value', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.transactions.create(
      createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('100'), kind: 'openingBalance' }),
    );
    await store.budgetAssignments.upsert(
      createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' }),
    );
    const model = await loadOverview(store, '2026-08');
    expect(model.goalPulse.availableToBudget.minorUnits).toBe(-10000n);
    expect(model.goalPulse.availableCapacity.minorUnits).toBe(0n);
  });
});

describe('loadOverview — Store discipline', () => {
  it('reads each required repository exactly once per load', async () => {
    store = await createMemoryStore();
    await seedOverview(store);
    const { store: wrapped, counts } = countingStore(store);
    await loadOverview(wrapped, '2026-03');
    expect(counts.get('accounts.list')).toBe(1);
    expect(counts.get('transactions.list')).toBe(1);
    expect(counts.get('budgetAssignments.list')).toBe(1);
    expect(counts.get('categories.list')).toBe(1);
    expect(counts.get('goals.list')).toBe(1);
    expect(counts.get('goalContributions.list')).toBe(1);
  });

  it('rejects when the Store fails to load, returning no partial values', async () => {
    store = await createMemoryStore();
    await seedOverview(store);
    await store.close();
    let rejected = false;
    try {
      await loadOverview(store, '2026-03');
    } catch (err) {
      rejected = err instanceof InvalidStoreStateError;
    }
    expect(rejected).toBe(true);
  });

  it('close/reopen reproduces the same model', async () => {
    store = await createMemoryStore();
    await seedOverview(store);
    const first = await loadOverview(store, '2026-03', { historyMonths: 3 });
    await store.close();

    store = await createMemoryStore();
    await seedOverview(store);
    const second = await loadOverview(store, '2026-03', { historyMonths: 3 });
    expect(second).toEqual(first);
    await store.close();
    store = undefined;
  });
});

/** Wrap a Store so every repository method call is counted. */
function countingStore(store: Store): { store: Store; counts: Map<string, number> } {
  const counts = new Map<string, number>();
  const proxy = new Proxy(store, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (typeof value === 'object' && value !== null) {
        return new Proxy(value, {
          get(repoTarget, repoProp, receiver) {
            const repoValue = Reflect.get(repoTarget, repoProp, receiver);
            if (typeof repoValue === 'function') {
              return (...args: unknown[]) => {
                const key = `${String(prop)}.${String(repoProp)}`;
                counts.set(key, (counts.get(key) ?? 0) + 1);
                return repoValue.apply(repoTarget, args);
              };
            }
            return repoValue;
          },
        });
      }
      return value;
    },
  });
  return { store: proxy as Store, counts };
}

/** The `count` months ascending that end at `endMonth` (inclusive), timezone-free. */
function monthRange(endMonth: string, count: number): string[] {
  const out: string[] = [];
  let cur = endMonth;
  for (let i = 0; i < count; i++) {
    out.unshift(cur);
    const year = Number(cur.slice(0, 4));
    const monthIndex = Number(cur.slice(5, 7));
    if (monthIndex === 1) cur = `${year - 1}-12`;
    else cur = `${year}-${pad2(monthIndex - 1)}`;
  }
  return out;
}

function flowId(m: string): string {
  return `flow-${m}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}