import { afterEach, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategory } from '../../domain/categorization/category';
import { createBudgetAssignment } from '../../domain/budget/assignment';
import { Money } from '../../domain/money/money';
import { loadBudgetMonth } from '../../app/budget/query';

let store: Store | undefined;
afterEach(async () => { await store?.close(); });

it('composes persisted assignments, carry and cleared ledger spending for the selected month', async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'quiet', name: 'Quiet' }));
  await store.budgetAssignments.upsert(createBudgetAssignment({
    categoryId: 'food', month: '2025-12', assigned: Money.fromDecimalString('100.01'), rollover: 'full',
  }));
  await store.transactions.create(createTransaction({
    id: 'expense', accountId: 'checking', date: '2026-01-10',
    amount: Money.fromDecimalString('-25.02'), kind: 'expense', status: 'cleared', categoryId: 'food',
  }));
  const result = await loadBudgetMonth(store, '2026-01');
  const food = result.rows.find((row) => row.categoryId === 'food')!;
  expect(food.assigned.minorUnits).toBe(0n);
  expect(food.carryIn.minorUnits).toBe(10001n);
  expect(food.available.minorUnits).toBe(10001n);
  expect(food.spent.minorUnits).toBe(2502n);
  expect(food.remaining.minorUnits).toBe(7499n);
  expect(food.rollover).toBe('full');
  expect(food.assignment).toBeUndefined();
  expect(food.policySourceMonth).toBe('2025-12');
  expect(result.rows.find((row) => row.categoryId === 'quiet')!.spent.minorUnits).toBe(0n);
  expect(await loadBudgetMonth(store, '2026-01')).toEqual(result);
});
