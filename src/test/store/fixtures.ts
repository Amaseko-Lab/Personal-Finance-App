import { createAccount, type Account } from '../../domain/ledger/account';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { createBudgetAssignment, type BudgetAssignment } from '../../domain/budget/assignment';
import { Money } from '../../domain/money/money';
import type { Store } from '../../store';

const USD = 'USD';
export const money = (s: string): Money => Money.fromDecimalString(s, USD);

export interface Seed {
  readonly accounts: readonly Account[];
  readonly transactions: readonly Transaction[];
  readonly assignments: readonly BudgetAssignment[];
}

/** The Stage 0.5 acceptance dataset (FINANCIAL_ENGINE.md, spike §9). */
export function acceptanceSeed(): Seed {
  const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
  const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });
  return {
    accounts: [checking, savings],
    transactions: [
      createTransaction({
        id: 't-salary', accountId: 'acc-checking', date: '2026-08-01',
        amount: money('5000.00'), kind: 'income', categoryId: 'cat-salary',
      }),
      createTransaction({
        id: 't-groceries', accountId: 'acc-checking', date: '2026-08-02',
        amount: money('-150.00'), kind: 'expense', categoryId: 'cat-groceries',
      }),
      createTransaction({
        id: 't-transfer-out', accountId: 'acc-checking', date: '2026-08-03',
        amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-1',
      }),
      createTransaction({
        id: 't-transfer-in', accountId: 'acc-savings', date: '2026-08-03',
        amount: money('1000.00'), kind: 'transfer', transferId: 'tr-1',
      }),
      createTransaction({
        id: 't-split', accountId: 'acc-checking', date: '2026-08-04',
        amount: money('-100.00'), kind: 'expense',
        splits: [
          { categoryId: 'cat-dining', amount: money('-60.00') },
          { categoryId: 'cat-entertainment', amount: money('-40.00') },
        ],
      }),
    ],
    assignments: [
      createBudgetAssignment({ categoryId: 'cat-groceries', month: '2026-08', assigned: money('500.00'), rollover: 'full' }),
      createBudgetAssignment({ categoryId: 'cat-dining', month: '2026-08', assigned: money('100.00'), rollover: 'none' }),
      createBudgetAssignment({ categoryId: 'cat-entertainment', month: '2026-08', assigned: money('50.00'), rollover: 'surplus_only' }),
    ],
  };
}

/** A seed covering every transaction type (pending/cleared/opening/transfer/split). */
export function essentialTypesSeed(): Seed {
  const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });
  const savings = createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' });
  return {
    accounts: [checking, savings],
    transactions: [
      createTransaction({ id: 'ob-open', accountId: 'acc-checking', date: '2026-01-01', amount: money('200.00'), kind: 'openingBalance' }),
      createTransaction({ id: 'inc-salary', accountId: 'acc-checking', date: '2026-01-02', amount: money('5000.00'), kind: 'income', categoryId: 'cat-salary' }),
      createTransaction({ id: 'inc-pending', accountId: 'acc-checking', date: '2026-01-03', amount: money('100.00'), kind: 'income', categoryId: 'cat-salary', status: 'pending' }),
      createTransaction({ id: 'exp-cleared', accountId: 'acc-checking', date: '2026-01-04', amount: money('-150.00'), kind: 'expense', categoryId: 'cat-groceries' }),
      createTransaction({ id: 'exp-pending', accountId: 'acc-checking', date: '2026-01-05', amount: money('-70.00'), kind: 'expense', categoryId: 'cat-groceries', status: 'pending' }),
      createTransaction({ id: 'tr-out', accountId: 'acc-checking', date: '2026-01-06', amount: money('-1000.00'), kind: 'transfer', transferId: 'tr-x' }),
      createTransaction({ id: 'tr-in', accountId: 'acc-savings', date: '2026-01-06', amount: money('1000.00'), kind: 'transfer', transferId: 'tr-x' }),
      createTransaction({ id: 'sp-split', accountId: 'acc-checking', date: '2026-01-07', amount: money('-100.00'), kind: 'expense', splits: [
        { categoryId: 'cat-dining', amount: money('-60.00') },
        { categoryId: 'cat-entertainment', amount: money('-40.00') },
      ] }),
    ],
    assignments: [
      createBudgetAssignment({ categoryId: 'cat-groceries', month: '2026-01', assigned: money('500.00'), rollover: 'full' }),
    ],
  };
}

/** Persist a seed into a production Store via its explicit create/upsert APIs. */
export async function seedStore(store: Store, seed: Seed): Promise<void> {
  for (const a of seed.accounts) await store.accounts.create(a);
  await store.transactions.saveMany(seed.transactions);
  for (const a of seed.assignments) await store.budgetAssignments.upsert(a);
}