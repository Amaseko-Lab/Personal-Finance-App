import { describe, it, expect } from 'vitest';
import { LIQUID_ACCOUNT_TYPES, liquidClearedBalances, availabilityPulse } from '../../app/goals/availability';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { Ledger } from '../../domain/ledger/ledger';
import { Budget } from '../../domain/budget/budget';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { createGoal, createGoalContribution } from '../../domain/goals';
import { month, type Month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';

const USD = 'USD';
const usd = (s: string): Money => Money.fromDecimalString(s, USD);
const m = (s: string): Month => month(s);

/** Compose the exact Stage 9 pulse inputs from a simple seed. */
function pulse(accounts: ReturnType<typeof createAccount>[], transactions: ReturnType<typeof createTransaction>[], assignments: ReturnType<typeof createBudgetAssignment>[], goals: ReturnType<typeof createGoal>[], contributions: ReturnType<typeof createGoalContribution>[], asOf: Month) {
  const ledger = Ledger.from(accounts, transactions);
  const budget = Budget.from(assignments, ledger);
  return availabilityPulse({
    accounts,
    ledger,
    budgetRows: budget.monthResults(asOf),
    goals,
    contributions,
    month: asOf,
  });
}

describe('availability — liquid cleared universe', () => {
  it('LIQUID_ACCOUNT_TYPES is exactly checking/savings/cash', () => {
    expect([...LIQUID_ACCOUNT_TYPES].sort()).toEqual(['cash', 'checking', 'savings']);
  });

  it('liquidClearedBalances sums non-archived checking/savings/cash only', () => {
    const accounts = [
      createAccount({ id: 'checking', name: 'Checking', type: 'checking' }),
      createAccount({ id: 'savings', name: 'Savings', type: 'savings' }),
      createAccount({ id: 'cash', name: 'Cash', type: 'cash' }),
      createAccount({ id: 'credit', name: 'Credit Card', type: 'credit' }),
      createAccount({ id: 'investment', name: 'Investments', type: 'investment' }),
      createAccount({ id: 'old', name: 'Old Cash', type: 'cash', archived: true }),
    ];
    const transactions = [
      createTransaction({ id: 'checking', accountId: 'checking', date: '2026-01-01', amount: usd('100'), kind: 'openingBalance' }),
      createTransaction({ id: 'savings', accountId: 'savings', date: '2026-01-01', amount: usd('200'), kind: 'openingBalance' }),
      createTransaction({ id: 'cash', accountId: 'cash', date: '2026-01-01', amount: usd('50'), kind: 'openingBalance' }),
      createTransaction({ id: 'credit', accountId: 'credit', date: '2026-01-01', amount: usd('-400'), kind: 'openingBalance' }),
      createTransaction({ id: 'invest', accountId: 'investment', date: '2026-01-01', amount: usd('9000'), kind: 'openingBalance' }),
      createTransaction({ id: 'old', accountId: 'old', date: '2026-01-01', amount: usd('999'), kind: 'openingBalance' }),
    ];
    const ledger = Ledger.from(accounts, transactions);
    // 100 + 200 + 50 = 350; credit/investment/archived cash are excluded.
    expect(liquidClearedBalances(accounts, ledger).minorUnits).toBe(35000n);
  });

  it('pending money is never part of liquid cleared', () => {
    const accounts = [createAccount({ id: 'checking', name: 'Checking', type: 'checking' })];
    const ledger = Ledger.from(accounts, [
      createTransaction({ id: 'ob', accountId: 'checking', date: '2026-01-01', amount: usd('100'), kind: 'openingBalance' }),
      createTransaction({ id: 'pending', accountId: 'checking', date: '2026-01-02', amount: usd('500'), kind: 'income', categoryId: 'c', status: 'pending' }),
    ]);
    expect(liquidClearedBalances(accounts, ledger).minorUnits).toBe(10000n);
  });
});

describe('availability — Stage 9 equation', () => {
  it('computes availability = liquidCleared - budgetRemaining - allocatedToGoals', () => {
    const accounts = [createAccount({ id: 'checking', name: 'Checking', type: 'checking' })];
    const result = pulse(
      accounts,
      [
        createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('1000'), kind: 'openingBalance' }),
        createTransaction({ id: 'spend', accountId: 'checking', date: '2026-08-10', amount: usd('-100'), kind: 'expense', categoryId: 'food' }),
      ],
      [createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' })],
      [createGoal({ id: 'reserve', name: 'Reserve', target: usd('1000') })],
      [createGoalContribution({ id: 'r1', goalId: 'reserve', date: '2026-08-02', amount: usd('300') })],
      m('2026-08'),
    );
    expect(result.liquidCleared.minorUnits).toBe(90000n); // 1000 - 100
    expect(result.budgetRemaining.minorUnits).toBe(10000n); // 200 - 100
    expect(result.allocatedToGoals.minorUnits).toBe(30000n);
    expect(result.availableToBudget.minorUnits).toBe(50000n); // 900 - 100 - 300
    expect(result.availableCapacity.minorUnits).toBe(50000n);
  });

  it('keeps signed availability negative and clamps only the capacity to zero', () => {
    const accounts = [createAccount({ id: 'checking', name: 'Checking', type: 'checking' })];
    const result = pulse(
      accounts,
      [
        createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('100'), kind: 'openingBalance' }),
        createTransaction({ id: 'spend', accountId: 'checking', date: '2026-08-10', amount: usd('-300'), kind: 'expense', categoryId: 'food' }),
      ],
      [createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' })],
      [],
      [],
      m('2026-08'),
    );
    // liquidCleared = 100 - 300 = -200; budgetRemaining = 200 - 300 = -100.
    // availableToBudget = -200 - (-100) - 0 = -100 (signed negative, kept intact).
    expect(result.availableToBudget.minorUnits).toBe(-10000n);
    // Only the guidance capacity is clamped to zero.
    expect(result.availableCapacity.minorUnits).toBe(0n);
  });

  it('keeps signed budget overspend and negative goal allocations in the equation', () => {
    const accounts = [createAccount({ id: 'checking', name: 'Checking', type: 'checking' })];
    const result = pulse(
      accounts,
      [
        createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('500'), kind: 'openingBalance' }),
        createTransaction({ id: 'spend', accountId: 'checking', date: '2026-08-02', amount: usd('-300'), kind: 'expense', categoryId: 'food' }),
      ],
      [createBudgetAssignment({ categoryId: 'food', month: '2026-08', assigned: usd('200'), rollover: 'none' })],
      [createGoal({ id: 'reserve', name: 'Reserve', target: usd('1000') })],
      [
        createGoalContribution({ id: 'add', goalId: 'reserve', date: '2026-08-01', amount: usd('200') }),
        createGoalContribution({ id: 'withdraw', goalId: 'reserve', date: '2026-08-03', amount: usd('-50') }),
      ],
      m('2026-08'),
    );
    expect(result.liquidCleared.minorUnits).toBe(20000n); // 500 - 300
    expect(result.budgetRemaining.minorUnits).toBe(-10000n); // 200 - 300 overspent
    expect(result.allocatedToGoals.minorUnits).toBe(15000n); // 200 - 50
    expect(result.availableToBudget.minorUnits).toBe(15000n); // 200 - (-100) - 150
    expect(result.availableCapacity.minorUnits).toBe(15000n);
  });

  it('allocatedToGoals reserves a completed, overfunded goal in full', () => {
    const accounts = [createAccount({ id: 'checking', name: 'Checking', type: 'checking' })];
    const result = pulse(
      accounts,
      [createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('500'), kind: 'openingBalance' })],
      [],
      [createGoal({ id: 'complete', name: 'Complete', target: usd('100'), targetMonth: '2026-09' })],
      [createGoalContribution({ id: 'c1', goalId: 'complete', date: '2026-08-01', amount: usd('150') })],
      m('2026-08'),
    );
    expect(result.allocatedToGoals.minorUnits).toBe(15000n);
    expect(result.availableToBudget.minorUnits).toBe(35000n);
  });

  it('missing assignments contribute zero budgetRemaining', () => {
    const accounts = [createAccount({ id: 'checking', name: 'Checking', type: 'checking' })];
    const result = pulse(
      accounts,
      [createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('100'), kind: 'openingBalance' })],
      [], // no assignments at all
      [],
      [],
      m('2026-08'),
    );
    expect(result.budgetRemaining.minorUnits).toBe(0n);
    expect(result.liquidCleared.minorUnits).toBe(10000n);
    expect(result.availableToBudget.minorUnits).toBe(10000n);
  });

  it('archived accounts and credit/investment are excluded from liquid but the equation still holds', () => {
    const accounts = [
      createAccount({ id: 'checking', name: 'Checking', type: 'checking' }),
      createAccount({ id: 'old', name: 'Old', type: 'cash', archived: true }),
      createAccount({ id: 'credit', name: 'Credit', type: 'credit' }),
    ];
    const result = pulse(
      accounts,
      [
        createTransaction({ id: 'ob', accountId: 'checking', date: '2026-07-01', amount: usd('100'), kind: 'openingBalance' }),
        createTransaction({ id: 'old', accountId: 'old', date: '2026-07-01', amount: usd('999'), kind: 'openingBalance' }),
        createTransaction({ id: 'credit', accountId: 'credit', date: '2026-07-01', amount: usd('-400'), kind: 'openingBalance' }),
      ],
      [],
      [],
      [],
      m('2026-08'),
    );
    expect(result.liquidCleared.minorUnits).toBe(10000n);
    expect(result.availableToBudget.minorUnits).toBe(10000n);
  });
});