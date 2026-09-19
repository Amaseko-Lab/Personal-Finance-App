import { afterEach, describe, expect, it } from 'vitest';
import { loadGoals } from '../../app/goals/query';
import { GoalDeadlineImpossible } from '../../app/goals/errors';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { createGoal, createGoalContribution } from '../../domain/goals';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');

let store: Store | undefined;

afterEach(async () => {
  await store?.close();
  store = undefined;
});

describe('goals application query', () => {
  it('composes cleared liquid cash, selected-month budget remaining, and signed goal allocations', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings' }));
    await store.accounts.create(createAccount({ id: 'cash', name: 'Cash', type: 'cash' }));
    await store.accounts.create(createAccount({ id: 'investment', name: 'Investments', type: 'investment' }));
    await store.accounts.create(createAccount({ id: 'credit', name: 'Credit Card', type: 'credit' }));
    await store.accounts.create(createAccount({ id: 'liability', name: 'Loan', type: 'liability' }));
    await store.accounts.create(createAccount({ id: 'archived', name: 'Old Cash', type: 'cash', archived: true }));

    await store.transactions.saveMany([
      createTransaction({ id: 'checking-opening', accountId: 'checking', date: '2026-07-01', amount: usd('1000'), kind: 'openingBalance' }),
      createTransaction({ id: 'checking-spend', accountId: 'checking', date: '2026-08-10', amount: usd('-100'), kind: 'expense', categoryId: 'food' }),
      createTransaction({ id: 'checking-pending', accountId: 'checking', date: '2026-08-11', amount: usd('500'), kind: 'income', status: 'pending' }),
      createTransaction({ id: 'savings-opening', accountId: 'savings', date: '2026-07-01', amount: usd('400'), kind: 'openingBalance' }),
      createTransaction({ id: 'cash-opening', accountId: 'cash', date: '2026-07-01', amount: usd('50'), kind: 'openingBalance' }),
      createTransaction({ id: 'investment-opening', accountId: 'investment', date: '2026-07-01', amount: usd('10000'), kind: 'openingBalance' }),
      createTransaction({ id: 'credit-opening', accountId: 'credit', date: '2026-07-01', amount: usd('-500'), kind: 'openingBalance' }),
      createTransaction({ id: 'liability-opening', accountId: 'liability', date: '2026-07-01', amount: usd('-700'), kind: 'openingBalance' }),
      createTransaction({ id: 'archived-opening', accountId: 'archived', date: '2026-07-01', amount: usd('999'), kind: 'openingBalance' }),
    ]);
    await store.budgetAssignments.upsert(
      createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' }),
    );
    await store.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('1000') }));
    await store.goalContributions.create(
      createGoalContribution({ id: 'reserve-1', goalId: 'reserve', date: '2026-08-02', amount: usd('300') }),
    );

    const result = await loadGoals(store, '2026-08');
    const row = result.goals[0]!;

    expect(result.liquidCleared.minorUnits).toBe(135000n);
    expect(result.budgetRemaining.minorUnits).toBe(10000n);
    expect(result.allocatedToGoals.minorUnits).toBe(30000n);
    expect(result.availableToBudget.minorUnits).toBe(95000n);
    expect(result.availableCapacity.minorUnits).toBe(95000n);
    expect(row.result.progress.saved.minorUnits).toBe(30000n);
    expect(row.result.planning.requiredMonthlyContribution).toBeUndefined();
    expect(row.deadlineWarning).toBeUndefined();

    const repeated = await loadGoals(store, '2026-08');
    expect(repeated.availableToBudget.minorUnits).toBe(result.availableToBudget.minorUnits);
    expect(repeated.goals[0]?.result.progress.saved.minorUnits).toBe(30000n);
  });

  it('keeps signed availability negative and caps guidance without changing goal history', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.transactions.create(
      createTransaction({ id: 'opening', accountId: 'checking', date: '2026-07-01', amount: usd('100'), kind: 'openingBalance' }),
    );
    await store.budgetAssignments.upsert(
      createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' }),
    );
    await store.goals.create(
      createGoal({ id: 'deadline', name: 'Deadline', target: usd('1000'), targetMonth: '2026-09' }),
    );
    await store.goalContributions.create(
      createGoalContribution({ id: 'deadline-1', goalId: 'deadline', date: '2026-08-02', amount: usd('100') }),
    );

    const result = await loadGoals(store, '2026-08');
    const row = result.goals[0]!;

    expect(result.availableToBudget.minorUnits).toBe(-20000n);
    expect(result.availableCapacity.minorUnits).toBe(0n);
    expect(row.result.planning.requiredMonthlyContribution?.minorUnits).toBe(90000n);
    expect(row.suggestedMonthlyContribution?.minorUnits).toBe(0n);
    expect(row.deadlineWarning).toBeInstanceOf(GoalDeadlineImpossible);
    expect(row.deadlineWarning?.required.minorUnits).toBe(90000n);
    expect(row.deadlineWarning?.capacity.minorUnits).toBe(0n);
    expect((await store.goalContributions.get('deadline-1'))?.amount.minorUnits).toBe(10000n);
  });

  it('reports completed and overdue goals without an impossible-deadline warning', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.transactions.create(
      createTransaction({ id: 'opening', accountId: 'checking', date: '2026-07-01', amount: usd('5000'), kind: 'openingBalance' }),
    );
    await store.goals.create(createGoal({ id: 'complete', name: 'Complete', target: usd('100'), targetMonth: '2026-07' }));
    await store.goalContributions.create(
      createGoalContribution({ id: 'complete-1', goalId: 'complete', date: '2026-07-02', amount: usd('100') }),
    );
    await store.goals.create(createGoal({ id: 'overdue', name: 'Overdue', target: usd('100'), targetMonth: '2026-07' }));

    const result = await loadGoals(store, '2026-08');
    const complete = result.goals.find((row) => row.goal.id === 'complete')!;
    const overdue = result.goals.find((row) => row.goal.id === 'overdue')!;

    expect(complete.result.progress.isComplete).toBe(true);
    expect(complete.suggestedMonthlyContribution?.minorUnits).toBe(0n);
    expect(complete.deadlineWarning).toBeUndefined();
    expect(overdue.result.planning.isOverdue).toBe(true);
    expect(overdue.result.planning.requiredMonthlyContribution).toBeUndefined();
    expect(overdue.deadlineWarning).toBeUndefined();
  });

  it('keeps signed budget overspend and negative goal allocations in the equation', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.transactions.saveMany([
      createTransaction({ id: 'opening', accountId: 'checking', date: '2026-07-01', amount: usd('500'), kind: 'openingBalance' }),
      createTransaction({ id: 'overspend', accountId: 'checking', date: '2026-08-02', amount: usd('-300'), kind: 'expense', categoryId: 'food' }),
    ]);
    await store.budgetAssignments.upsert(
      createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' }),
    );
    await store.goals.create(createGoal({ id: 'reserve', name: 'Reserve', target: usd('1000') }));
    await store.goalContributions.create(
      createGoalContribution({ id: 'reserve-add', goalId: 'reserve', date: '2026-08-01', amount: usd('200') }),
    );
    await store.goalContributions.create(
      createGoalContribution({ id: 'reserve-withdrawal', goalId: 'reserve', date: '2026-08-03', amount: usd('-50') }),
    );

    const result = await loadGoals(store, '2026-08');

    expect(result.liquidCleared.minorUnits).toBe(20000n);
    expect(result.budgetRemaining.minorUnits).toBe(-10000n);
    expect(result.allocatedToGoals.minorUnits).toBe(15000n);
    expect(result.availableToBudget.minorUnits).toBe(15000n);
    expect(result.availableCapacity.minorUnits).toBe(15000n);
  });

  it('keeps a completed overfunded goal allocation reserved', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    await store.transactions.create(
      createTransaction({ id: 'opening', accountId: 'checking', date: '2026-07-01', amount: usd('500'), kind: 'openingBalance' }),
    );
    await store.goals.create(createGoal({ id: 'complete', name: 'Complete', target: usd('100'), targetMonth: '2026-09' }));
    await store.goalContributions.create(
      createGoalContribution({ id: 'complete-1', goalId: 'complete', date: '2026-08-01', amount: usd('150') }),
    );

    const result = await loadGoals(store, '2026-08');
    const row = result.goals[0]!;

    expect(row.result.progress.isComplete).toBe(true);
    expect(row.result.progress.overfunded.minorUnits).toBe(5000n);
    expect(result.allocatedToGoals.minorUnits).toBe(15000n);
    expect(result.availableToBudget.minorUnits).toBe(35000n);
  });
});
