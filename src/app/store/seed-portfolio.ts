/**
 * `?seed=portfolio` — a deterministic whole-household corpus for browser tests
 * of the roadmap Stage 15–18 surfaces (plan, investments, dashboard, assistant).
 *
 * Opt-in only (a URL param a normal load never has). Every memo starts with
 * `Seed portfolio` so the data is unmistakable. Twelve identical months,
 * 2025-10 … 2026-09, so every expected figure is simple arithmetic:
 *
 *   ledger net worth   = 23 000 + 16 000 − 300 + 32 000 = $70,700.00
 *   brokerage holdings = 150 × 245 + 50 × 72            = $40,350.00
 *   market adjustment  = 40 350 − 32 000                = +$8,350.00
 *   market net worth   =                                  $79,050.00
 *   monthly income 6 000, spending 3 000, net +3 000.
 */

import type { Store } from '../../store';

export const PORTFOLIO_MONTHS = [
  '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03',
  '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09',
] as const;

export async function seedPortfolio(store: Store): Promise<number> {
  const { createAccount } = await import('../../domain/ledger/account');
  const { createTransaction } = await import('../../domain/ledger/transaction');
  const { createCategory } = await import('../../domain/categorization/category');
  const { createGoal, createGoalContribution } = await import('../../domain/goals/goal');
  const { createBudgetAssignment } = await import('../../domain/budget/assignment');
  const { Money } = await import('../../domain/money/money');
  const { Quantity, UnitPrice, createHolding, createHoldingPrice } = await import('../../domain/investments');
  type Tx = ReturnType<typeof createTransaction>;
  const usd = (s: string) => Money.fromDecimalString(s, 'USD');

  await store.backup.restore({
    formatVersion: 1,
    schemaVersion: store.schemaVersion,
    currency: 'USD',
    accounts: [],
    transactions: [],
    budgetAssignments: [],
  });

  for (const [id, name, type] of [
    ['p-checking', 'Everyday Checking', 'checking'],
    ['p-savings', 'High-Yield Savings', 'savings'],
    ['p-card', 'Rewards Card', 'credit'],
    ['p-brokerage', 'Brokerage', 'investment'],
  ] as const) {
    await store.accounts.create(createAccount({ id, name, type }));
  }
  for (const [id, name] of [['salary', 'Salary'], ['rent', 'Rent'], ['groceries', 'Groceries'], ['dining', 'Dining'], ['utilities', 'Utilities']] as const) {
    await store.categories.create(createCategory({ id, name }));
  }

  const rows: Tx[] = [
    createTransaction({ id: 'p-ob-chk', accountId: 'p-checking', date: '2025-10-01', amount: usd('5000'), kind: 'openingBalance', memo: 'Seed portfolio opening' }),
    createTransaction({ id: 'p-ob-sav', accountId: 'p-savings', date: '2025-10-01', amount: usd('10000'), kind: 'openingBalance', memo: 'Seed portfolio opening' }),
    createTransaction({ id: 'p-ob-card', accountId: 'p-card', date: '2025-10-01', amount: usd('-300'), kind: 'openingBalance', memo: 'Seed portfolio opening' }),
    createTransaction({ id: 'p-ob-brk', accountId: 'p-brokerage', date: '2025-10-01', amount: usd('20000'), kind: 'openingBalance', memo: 'Seed portfolio opening' }),
  ];
  for (const m of PORTFOLIO_MONTHS) {
    const d = (day: string) => `${m}-${day}`;
    const tx = (id: string, accountId: string, day: string, amount: string, kind: 'income' | 'expense', memo: string, categoryId: string) =>
      createTransaction({ id: `p-${m}-${id}`, accountId, date: d(day), amount: usd(amount), kind, memo: `Seed portfolio ${memo}`, categoryId });
    const transfer = (id: string, from: string, to: string, day: string, amount: string, memo: string): Tx[] => [
      createTransaction({ id: `p-${m}-${id}-out`, accountId: from, date: d(day), amount: usd(`-${amount}`), kind: 'transfer', transferId: `p-${m}-${id}`, memo: `Seed portfolio ${memo}` }),
      createTransaction({ id: `p-${m}-${id}-in`, accountId: to, date: d(day), amount: usd(amount), kind: 'transfer', transferId: `p-${m}-${id}`, memo: `Seed portfolio ${memo}` }),
    ];
    rows.push(
      tx('salary', 'p-checking', '01', '6000', 'income', 'salary', 'salary'),
      tx('rent', 'p-checking', '02', '-2000', 'expense', 'rent', 'rent'),
      tx('groceries', 'p-checking', '05', '-600', 'expense', 'groceries', 'groceries'),
      tx('dining', 'p-card', '12', '-250', 'expense', 'dining', 'dining'),
      tx('utilities', 'p-checking', '15', '-150', 'expense', 'utilities', 'utilities'),
      ...transfer('card', 'p-checking', 'p-card', '20', '250', 'card payment'),
      ...transfer('invest', 'p-checking', 'p-brokerage', '21', '1000', 'monthly investment'),
      ...transfer('save', 'p-checking', 'p-savings', '22', '500', 'savings transfer'),
    );
  }
  await store.transactions.saveMany(rows);

  await store.holdings.create(createHolding({ id: 'p-vti', accountId: 'p-brokerage', name: 'Total Stock Market', symbol: 'VTI', quantity: Quantity.fromDecimalString('150'), currency: 'USD', costBasis: usd('30000'), assetClass: 'stocks' }));
  await store.holdings.create(createHolding({ id: 'p-bnd', accountId: 'p-brokerage', name: 'Total Bond Market', symbol: 'BND', quantity: Quantity.fromDecimalString('50'), currency: 'USD', costBasis: usd('3700'), assetClass: 'bonds' }));
  for (const [holdingId, date, price] of [['p-vti', '2025-10-01', '200'], ['p-vti', '2026-09-15', '245'], ['p-bnd', '2026-09-15', '72']] as const) {
    await store.holdingPrices.upsert(createHoldingPrice({ holdingId, date, price: UnitPrice.fromDecimalString(price, 'USD') }));
  }

  await store.goals.create(createGoal({ id: 'p-goal-emergency', name: 'Emergency fund', target: usd('20000'), targetMonth: '2027-12', accountId: 'p-savings' }));
  await store.goals.create(createGoal({ id: 'p-goal-vacation', name: 'Vacation', target: usd('4000'), targetMonth: '2027-06' }));
  await store.goalContributions.create(createGoalContribution({ id: 'p-gc-1', goalId: 'p-goal-emergency', date: '2025-10-01', amount: usd('10000') }));
  await store.goalContributions.create(createGoalContribution({ id: 'p-gc-2', goalId: 'p-goal-vacation', date: '2026-01-15', amount: usd('500') }));

  for (const [categoryId, amount] of [['rent', '2000'], ['groceries', '650'], ['dining', '200'], ['utilities', '150']] as const) {
    await store.budgetAssignments.upsert(createBudgetAssignment({ categoryId, month: '2026-09', assigned: usd(amount), rollover: 'none' }));
  }
  return rows.length;
}
