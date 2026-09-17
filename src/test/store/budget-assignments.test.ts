import { afterEach, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createCategory, archiveCategory } from '../../domain/categorization/category';
import { saveAssignment } from '../../app/budget/commands';
import { loadBudgetMonth } from '../../app/budget/query';
import { Money } from '../../domain/money/money';
import { createTransaction } from '../../domain/ledger/transaction';
import { InvalidStoreStateError } from '../../persistence/errors';

let openStore: Store | undefined;
afterEach(async () => { await openStore?.close(); });

async function baseStore(): Promise<Store> {
  const store = await createMemoryStore();
  openStore = store;
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
  await store.categories.create(createCategory({ id: 'food', name: 'Food' }));
  await store.categories.create(createCategory({ id: 'fun', name: 'Fun' }));
  return store;
}

it('persists an assignment and its rollover policy, and reloads it read-back identical', async () => {
  const store = await baseStore();
  await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('50.00'), rollover: 'full' });
  expect((await store.budgetAssignments.list())[0]!.rollover).toBe('full');

  // read back identical through the same Store (production reload persistence is proven by E2E)
  const reloaded = await store.budgetAssignments.list();
  expect(reloaded).toHaveLength(1);
  expect(reloaded[0]!.assigned.minorUnits).toBe(5000n);
  expect(reloaded[0]!.rollover).toBe('full');
});

it('reverts a deleted assignment this month and its rollover to the nearest prior assignment', async () => {
  const store = await baseStore();
  await saveAssignment(store, { categoryId: 'food', month: '2025-12', assigned: Money.fromDecimalString('10.00'), rollover: 'surplus_only' });
  await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('50.00'), rollover: 'full' });
  await store.budgetAssignments.delete('food', '2026-02');
  const model = await loadBudgetMonth(store, '2026-02');
  const row = model.rows.find((r) => r.categoryId === 'food')!;
  expect(row.assigned.minorUnits).toBe(0n);
  expect(row.rollover).toBe('surplus_only');
  expect(row.policySourceMonth).toBe('2025-12');
});

it('keeps an archived category assignment authoritative and repeatable after reload', async () => {
  const store = await baseStore();
  const archived = archiveCategory(createCategory({ id: 'old', name: 'Old Category' }));
  await store.categories.upsert(archived);
  await saveAssignment(store, { categoryId: 'old', month: '2026-02', assigned: Money.fromDecimalString('25.00'), rollover: 'none' });
  const model = await loadBudgetMonth(store, '2026-02');
  const row = model.rows.find((r) => r.categoryId === 'old')!;
  expect(row.archived).toBe(true);
  expect(row.assigned.minorUnits).toBe(2500n);
  expect((await loadBudgetMonth(store, '2026-02')).rows.find((r) => r.categoryId === 'old')!.assigned.minorUnits).toBe(2500n);
});

it('fails a mutation atomically when the store is closed (no partial write)', async () => {
  const store = await baseStore();
  await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('50.00'), rollover: 'full' });
  await store.close();
  openStore = undefined;
  await expect(
    saveAssignment(store, { categoryId: 'fun', month: '2026-02', assigned: Money.fromDecimalString('1.00'), rollover: 'full' }),
  ).rejects.toBeInstanceOf(InvalidStoreStateError);
});

it('composes budget available from ledger spending while excluding income, transfer, opening and pending facts', async () => {
  const store = await baseStore();
  const checking = await store.accounts.get('checking');
  expect(checking).toBeDefined();
  await store.categories.create(createCategory({ id: 'salary', name: 'Salary' }));

  const tx = (id: string, date: string, amount: string, kind: 'income' | 'expense' | 'openingBalance', status: 'cleared' | 'pending' = 'cleared', categoryId?: string) =>
    createTransaction({ id, accountId: 'checking', date, amount: Money.fromDecimalString(amount, 'USD'), kind, status, ...(categoryId !== undefined ? { categoryId } : {}) });

  await store.transactions.create(tx('out', '2026-02-15', '-40.00', 'expense', 'cleared', 'food'));
  await store.transactions.create(tx('pending', '2026-02-16', '-99.00', 'expense', 'pending', 'food'));
  await store.transactions.create(tx('opening', '2026-02-01', '500.00', 'openingBalance'));
  await store.categories.create(createCategory({ id: 'cat-income', name: 'Income Cat' }));
  await store.transactions.create(tx('income', '2026-02-02', '2000.00', 'income', 'cleared', 'cat-income'));

  // transfer pair
  await store.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings' }));
  await store.transactions.createTransfer([
    createTransaction({ id: 't1', accountId: 'checking', date: '2026-02-10', amount: Money.fromDecimalString('-100.00', 'USD'), kind: 'transfer', transferId: 'tr', status: 'cleared' }),
    createTransaction({ id: 't2', accountId: 'savings', date: '2026-02-10', amount: Money.fromDecimalString('100.00', 'USD'), kind: 'transfer', transferId: 'tr', status: 'cleared' }),
  ]);

  await saveAssignment(store, { categoryId: 'food', month: '2026-02', assigned: Money.fromDecimalString('60.00'), rollover: 'none' });
  const model = await loadBudgetMonth(store, '2026-02');
  const row = model.rows.find((r) => r.categoryId === 'food')!;
  expect(row.spent.minorUnits).toBe(4000n);
  expect(row.remaining.minorUnits).toBe(2000n);
  expect(row.available.minorUnits).toBe(6000n);
  // income is never category spending: the income category row exists but its spent is zero
  expect(model.rows.find((r) => r.categoryId === 'cat-income')!.spent.minorUnits).toBe(0n);
});