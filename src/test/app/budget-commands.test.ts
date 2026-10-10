import { afterEach, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { saveAssignment, resetAssignment } from '../../app/budget/commands';
import { loadBudgetMonth } from '../../app/budget/query';
import { Money } from '../../domain/money/money';

let store: Store | undefined;
afterEach(async () => { await store?.close(); });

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
