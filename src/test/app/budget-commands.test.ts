import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { month } from '../../domain/budget/month';
import { createGoal, createGoalContribution } from '../../domain/goals';
import { saveAssignment, resetAssignment, coverAmount, coverFromReady, copyAssignments } from '../../app/budget/commands';
import { loadBudgetMonth } from '../../app/budget/query';
import { loadGoals } from '../../app/goals/query';
import { Money } from '../../domain/money/money';

let store: Store | undefined;
afterEach(async () => { await store?.close(); });

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

describe('coverAmount', () => {
  it.each([
    ['the whole overspend when enough is ready', '-54.37', '500.00', '54.37'],
    ['all of Ready to assign when it is smaller', '-54.37', '20.01', '20.01'],
    ['exactly the overspend when they are equal', '-54.37', '54.37', '54.37'],
    ['nothing when Ready to assign is zero', '-54.37', '0.00', '0.00'],
    ['nothing when Ready to assign is negative', '-54.37', '-10.00', '0.00'],
  ])('covers %s', (_name, overspent, ready, expected) => {
    expect(coverAmount(usd(overspent), usd(ready)).toJSON()).toEqual(usd(expected).toJSON());
  });
});

async function overspentStore(): Promise<Store> {
  const s = await createMemoryStore();
  await s.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await s.categories.create(createCategory({ id: 'shopping', name: 'Shopping' }));
  await s.transactions.create(createTransaction({ id: 'pay', accountId: 'checking', date: '2026-03-01', amount: usd('1000.00'), kind: 'income', status: 'cleared' }));
  await s.transactions.create(createTransaction({ id: 'buy', accountId: 'checking', date: '2026-03-02', amount: usd('-304.37'), kind: 'expense', status: 'cleared', categoryId: 'shopping' }));
  return s;
}

describe('covering an overspend from Ready to assign', () => {
  it('Ready to assign is Goals’ Available to budget, and covering lowers it by exactly the amount', async () => {
    store = await overspentStore();
    await saveAssignment(store, { categoryId: 'shopping', month: '2026-03', assigned: usd('250.00'), rollover: 'full' });
    const before = await loadBudgetMonth(store, '2026-03');
    expect(before.readyToAssign.toJSON()).toEqual((await loadGoals(store, month('2026-03'))).availableToBudget.toJSON());
    const row = before.rows.find((r) => r.categoryId === 'shopping')!;
    const amount = coverAmount(row.overspent, before.readyToAssign);
    expect(amount.toJSON()).toEqual(usd('54.37').toJSON());

    const { saved, undo } = await coverFromReady(store, {
      categoryId: 'shopping', month: month('2026-03'), assigned: row.assigned, rollover: row.rollover, amount, previous: row.assignment,
    });
    expect(saved.assigned.toJSON()).toEqual(usd('304.37').toJSON());
    expect(saved.rollover).toBe('full');
    const after = await loadBudgetMonth(store, '2026-03');
    const covered = after.rows.find((r) => r.categoryId === 'shopping')!;
    expect(covered.remaining.isZero()).toBe(true);
    expect(covered.isOverspent).toBe(false);
    expect(after.readyToAssign.toJSON()).toEqual(before.readyToAssign.minus(amount).toJSON());

    await undo();
    const restored = await store.budgetAssignments.get('shopping', month('2026-03'));
    expect(restored?.assigned.toJSON()).toEqual(usd('250.00').toJSON());
    expect(restored?.rollover).toBe('full');
  });

  it('covers part of the overspend when Ready to assign is smaller, and Undo removes an assignment that did not exist', async () => {
    store = await overspentStore();
    // Only 1,000.00 came in and 304.37 went out; a goal holds most of the rest.
    await store.goals.create(createGoal({ id: 'trip', name: 'Trip', target: usd('900.00') }));
    await store.goalContributions.create(createGoalContribution({ id: 'c1', goalId: 'trip', date: '2026-03-03', amount: usd('650.00') }));
    const before = await loadBudgetMonth(store, '2026-03');
    const row = before.rows.find((r) => r.categoryId === 'shopping')!;
    expect(row.assignment).toBeUndefined();
    // 1,000.00 − 304.37 cleared, minus −304.37 remaining, minus 650.00 in the goal = 350.00 ready.
    expect(before.readyToAssign.toJSON()).toEqual(usd('350.00').toJSON());
    const amount = coverAmount(row.overspent, before.readyToAssign);
    expect(amount.toJSON()).toEqual(usd('304.37').toJSON());

    const { undo } = await coverFromReady(store, {
      categoryId: 'shopping', month: month('2026-03'), assigned: row.assigned, rollover: row.rollover, amount, previous: row.assignment,
    });
    expect((await store.budgetAssignments.get('shopping', month('2026-03')))?.assigned.toJSON()).toEqual(usd('304.37').toJSON());
    await undo();
    expect(await store.budgetAssignments.list()).toHaveLength(0);
  });
});

describe('copying last month', () => {
  it('offers only categories with no amount this month, copies amount and rollover, and Undo removes the copies', async () => {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
    for (const id of ['food', 'fun', 'rent']) await store.categories.create(createCategory({ id, name: id }));
    await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: usd('120.55'), rollover: 'surplus_only' });
    await saveAssignment(store, { categoryId: 'fun', month: '2026-02', assigned: usd('40.00'), rollover: 'none' });
    await saveAssignment(store, { categoryId: 'rent', month: '2026-02', assigned: usd('900.00'), rollover: 'none' });
    await saveAssignment(store, { categoryId: 'rent', month: '2026-03', assigned: usd('950.00'), rollover: 'none' });

    const model = await loadBudgetMonth(store, '2026-03');
    expect(model.copyable.map((a) => a.categoryId)).toEqual(['food', 'fun']);
    const undo = await copyAssignments(store, model.copyable, month('2026-03'));
    const copiedFood = await store.budgetAssignments.get('food', month('2026-03'));
    expect(copiedFood?.assigned.toJSON()).toEqual(usd('120.55').toJSON());
    expect(copiedFood?.rollover).toBe('surplus_only');
    expect((await store.budgetAssignments.get('rent', month('2026-03')))?.assigned.toJSON()).toEqual(usd('950.00').toJSON());
    expect((await loadBudgetMonth(store, '2026-03')).copyable).toHaveLength(0);

    await undo();
    expect((await store.budgetAssignments.list()).filter((a) => a.month === '2026-03').map((a) => a.categoryId)).toEqual(['rent']);
  });
});

it.each([false, true])('rejects a mismatched assignment currency without writing (existing assignment: %s)', async (existing) => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking', currency: 'EUR' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  if (existing) {
    await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('80.25', 'EUR'), rollover: 'full' });
  }
  const before = await store.budgetAssignments.list();

  await expect(saveAssignment(store, {
    categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('120.50', 'USD'), rollover: 'none',
  })).rejects.toThrow('Assignment currency USD does not match ledger currency EUR.');

  expect(await store.budgetAssignments.list()).toEqual(before);
  expect((await loadBudgetMonth(store, '2026-02')).currency).toBe('EUR');
});

it('saves an assignment for the selected month and reloads it authoritatively', async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('200.00'), rollover: 'surplus_only' });
  const monthModel = await loadBudgetMonth(store, '2026-02');
  const row = monthModel.rows.find((r) => r.categoryId === 'food')!;
  expect(row.assigned.minorUnits).toBe(20000n);
  expect(row.remaining.minorUnits).toBe(20000n);
  expect(row.rollover).toBe('surplus_only');
  expect(row.assignment?.assigned.minorUnits).toBe(20000n);
});

it('updates an existing assignment without touching unrelated category rows', async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'fun', name: 'Fun' }));
  await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('100.00'), rollover: 'none' });
  await saveAssignment(store, { categoryId: 'fun', month: '2026-02', assigned: Money.fromDecimalString('50.00'), rollover: 'full' });
  await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('125.00'), rollover: 'surplus_only' });
  const monthModel = await loadBudgetMonth(store, '2026-02');
  expect(monthModel.rows.find((r) => r.categoryId === 'food')!.assigned.minorUnits).toBe(12500n);
  expect(monthModel.rows.find((r) => r.categoryId === 'fun')!.assigned.minorUnits).toBe(5000n);
  expect((await store.budgetAssignments.list()).length).toBe(2);
});

it('persists a negative assignment rejection and a reset as assigned $0 without deleting the row contract', async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('100.00'), rollover: 'none' });
  await resetAssignment(store, 'food', '2026-02');
  const monthModel = await loadBudgetMonth(store, '2026-02');
  expect(monthModel.rows.find((r) => r.categoryId === 'food')!.assigned.minorUnits).toBe(0n);
  expect((await store.budgetAssignments.list()).length).toBe(0);
});
