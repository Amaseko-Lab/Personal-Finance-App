import { afterEach, describe, expect, it } from 'vitest';
import { month } from '../../domain/budget/month';
import { createAccount } from '../../domain/ledger/account';
import { createCategory } from '../../domain/categorization/category';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { createPlanScenario, defaultScenarioInput } from '../../domain/planning';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { buildBaseline, loadBaseline, projectScenario, startFor } from '../../app/plan/query';
import { categoryPlanAmountText, scenarioFromForm, formFromScenario, withCategoryAmount, PlanInputError } from '../../app/plan/commands';
import { createMemoryStore, type Store } from '../../store';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let store: Store | null = null;
afterEach(async () => { await store?.close(); store = null; });

const account = createAccount({ id: 'chk', name: 'Checking', type: 'checking' });
const savings = createAccount({ id: 'sav', name: 'Savings', type: 'savings' });
const categories = [
  createCategory({ id: 'food', name: 'Food' }),
  createCategory({ id: 'fun', name: 'Leisure' }),
  createCategory({ id: 'old', name: 'Old gym', archived: true }),
  createCategory({ id: 'oldspent', name: 'Old club', archived: true }),
];
const row = (id: string, date: string, amount: string, kind: 'income' | 'expense', categoryId?: string) =>
  createTransaction({ id, accountId: 'chk', date, amount: usd(amount), kind, memo: id, ...(categoryId !== undefined ? { categoryId } : {}) });
const baselineFor = (asOf: string, transactions: ReturnType<typeof row>[], keep?: string[]) =>
  buildBaseline(
    { accounts: [account, savings], transactions, assignments: [], goals: [], contributions: [], holdings: [], prices: [], categories },
    month(asOf),
    undefined,
    new Set(keep ?? []),
  );
const byId = (b: ReturnType<typeof baselineFor>) => Object.fromEntries(b.categorySpending.map((c) => [c.categoryId, c.monthly.toDecimalString()]));

describe('plan baseline category spending', () => {
  it('averages each category over the same months as the total, matching a hand-built ledger', () => {
    const b = baselineFor('2026-04', [
      row('in1', '2026-01-01', '3000', 'income'),
      row('f1', '2026-01-10', '-100', 'expense', 'food'),
      row('f2', '2026-02-10', '-300', 'expense', 'food'),
      row('f3', '2026-03-10', '-200', 'expense', 'food'),
      row('l1', '2026-02-12', '-90', 'expense', 'fun'),
      row('u1', '2026-03-15', '-30', 'expense'),
    ]);
    expect(b.trailingMonths).toBe(3);
    // Food 600 / 3, Leisure 90 / 3, uncategorized 30 / 3; unspent categories are listed at zero.
    expect(byId(b)).toEqual({ food: '200.00', fun: '30.00' });
    expect(b.uncategorizedSpending.toDecimalString()).toBe('10.00');
    expect(b.trailingSpending.toDecimalString()).toBe('240.00');
    const sum = b.categorySpending.reduce((s, c) => s.plus(c.monthly), b.uncategorizedSpending);
    expect(sum.toDecimalString()).toBe(b.trailingSpending.toDecimalString());
  });

  it('lets refunds reduce a category and counts each split leg in its own category', () => {
    const b = baselineFor('2026-03', [
      row('in1', '2026-01-01', '3000', 'income'),
      row('f1', '2026-01-10', '-300', 'expense', 'food'),
      row('f-refund', '2026-02-10', '100', 'expense', 'food'),
      createTransaction({
        id: 'split', accountId: 'chk', date: '2026-02-20', amount: usd('-100'), kind: 'expense', memo: 'split',
        splits: [{ categoryId: 'food', amount: usd('-60') }, { categoryId: 'fun', amount: usd('-40') }],
      }),
    ]);
    expect(b.trailingMonths).toBe(2);
    // Food: 300 - 100 + 60 = 260 over 2 months; Leisure: 40 over 2 months.
    expect(byId(b)).toEqual({ food: '130.00', fun: '20.00' });
    expect(b.trailingSpending.toDecimalString()).toBe('150.00');
  });

  it('leaves transfers out', () => {
    const b = baselineFor('2026-03', [
      row('in1', '2026-01-01', '3000', 'income'),
      row('f1', '2026-01-10', '-100', 'expense', 'food'),
      createTransaction({ id: 'tx-out', accountId: 'chk', date: '2026-02-01', amount: usd('-500'), kind: 'transfer', transferId: 't1', memo: 'move' }),
      createTransaction({ id: 'tx-in', accountId: 'sav', date: '2026-02-01', amount: usd('500'), kind: 'transfer', transferId: 't1', memo: 'move' }),
    ]);
    expect(byId(b)).toEqual({ food: '50.00', fun: '0.00' });
    expect(b.uncategorizedSpending.isZero()).toBe(true);
  });

  it('follows the partial first month rule', () => {
    const b = baselineFor('2026-04', [
      row('jan-in', '2026-01-25', '100', 'income'),
      row('jan-food', '2026-01-26', '-900', 'expense', 'food'),
      row('feb-food', '2026-02-05', '-100', 'expense', 'food'),
      row('mar-food', '2026-03-12', '-300', 'expense', 'food'),
    ]);
    // January starts partway through, so only February and March count.
    expect(b.trailingMonths).toBe(2);
    expect(byId(b).food).toBe('200.00');
  });

  it('lists archived categories only with spending or a saved change', () => {
    const facts = [
      row('in1', '2026-01-01', '3000', 'income'),
      row('f1', '2026-01-10', '-100', 'expense', 'food'),
      row('club', '2026-01-11', '-50', 'expense', 'oldspent'),
    ];
    expect(Object.keys(byId(baselineFor('2026-02', facts))).sort()).toEqual(['food', 'fun', 'oldspent']);
    expect(Object.keys(byId(baselineFor('2026-02', facts, ['old']))).sort()).toEqual(['food', 'fun', 'old', 'oldspent']);
  });

  it('has no category rows when there is no trailing month', () => {
    const b = baselineFor('2026-01', [row('in1', '2026-01-05', '100', 'income')]);
    expect(b.trailingMonths).toBe(0);
    expect(b.categorySpending).toEqual([]);
  });

  it('reads categories from the store and matches the seeded totals', async () => {
    store = await createMemoryStore();
    await seedPortfolio(store);
    const { baseline } = await loadBaseline(store, month('2026-10'));
    expect(Object.fromEntries(baseline.categorySpending.map((c) => [c.categoryId, c.monthly.toDecimalString()]))).toEqual({
      dining: '250.00', groceries: '600.00', rent: '2000.00', salary: '0.00', utilities: '150.00',
    });
    const sum = baseline.categorySpending.reduce((s, c) => s.plus(c.monthly), baseline.uncategorizedSpending);
    expect(sum.toDecimalString()).toBe(baseline.trailingSpending.toDecimalString());
  });
});

describe('plan projection with category changes', () => {
  const base = (changes: { categoryId: string; change: Money }[], extra: Partial<Parameters<typeof createPlanScenario>[0]> = {}) =>
    createPlanScenario({ ...defaultScenarioInput('p', 'USD'), ...extra, categoryChanges: changes });
  const b = baselineFor('2026-04', [
    row('in1', '2026-01-01', '3000', 'income'),
    row('f1', '2026-01-10', '-1000', 'expense', 'food'),
    row('f2', '2026-02-10', '-1000', 'expense', 'food'),
    row('f3', '2026-03-10', '-1000', 'expense', 'food'),
  ]);

  it('applies the changes on top of each spending basis', () => {
    const changes = [{ categoryId: 'food', change: usd('-200') }];
    expect(startFor(b, base(changes)).start.monthlySpending.toDecimalString()).toBe('800.00');
    const manual = base(changes, { spendingBasis: 'manual', monthlySpending: usd('1500') });
    expect(startFor(b, manual).start.monthlySpending.toDecimalString()).toBe('1300.00');
    // A budget basis without any assignment falls back to the trailing average, then the change applies.
    const budget = startFor(b, base(changes, { spendingBasis: 'budget' }));
    expect(budget.spendingSource).toBe('trailing-fallback');
    expect(budget.start.monthlySpending.toDecimalString()).toBe('800.00');
    const withBudget = startFor({ ...b, budgetSpending: usd('2500') }, base(changes, { spendingBasis: 'budget' }));
    expect(withBudget.spendingSource).toBe('budget');
    expect(withBudget.start.monthlySpending.toDecimalString()).toBe('2300.00');
  });

  it('reports the clamp and still projects at zero spending', () => {
    const projection = projectScenario(b, base([{ categoryId: 'food', change: usd('-5000') }]));
    expect(projection.spendingClamped).toBe(true);
    expect(projection.basisSpending.toDecimalString()).toBe('1000.00');
    expect(projection.categoryChangeTotal.toDecimalString()).toBe('-5000.00');
    expect(projection.start.monthlySpending.toDecimalString()).toBe('0.00');
    expect(projectScenario(b, base([])).spendingClamped).toBe(false);
  });

  it('spending less raises the final net worth, spending more lowers it', () => {
    const none = projectScenario(b, base([])).result.base.final.netWorth;
    const less = projectScenario(b, base([{ categoryId: 'food', change: usd('-200') }])).result.base.final.netWorth;
    const more = projectScenario(b, base([{ categoryId: 'food', change: usd('200') }])).result.base.final.netWorth;
    expect(less.isGreaterThan(none)).toBe(true);
    expect(more.isLessThan(none)).toBe(true);
  });
});

describe('category amount commands', () => {
  it('turns a planned amount into a change against what is spent now, and drops it when equal', () => {
    const now = usd('600');
    const set = withCategoryAmount([], 'food', 'Food', now, '400');
    expect(set.map((c) => c.change.toDecimalString())).toEqual(['-200.00']);
    const more = withCategoryAmount(set, 'food', 'Food', now, '650.50');
    expect(more.map((c) => c.change.toDecimalString())).toEqual(['50.50']);
    expect(withCategoryAmount(more, 'food', 'Food', now, '600')).toEqual([]);
    expect(categoryPlanAmountText(now, set[0]!.change)).toBe('400.00');
    expect(categoryPlanAmountText(now, undefined)).toBe('600.00');
  });

  it('rejects unreadable and negative amounts with a field error', () => {
    for (const text of ['', 'abc', '-5']) {
      expect(() => withCategoryAmount([], 'food', 'Food', usd('600'), text)).toThrow(PlanInputError);
    }
    try { withCategoryAmount([], 'food', 'Food', usd('600'), 'abc'); } catch (err) {
      expect((err as PlanInputError).field).toBe('categoryAmount');
      expect((err as PlanInputError).message).toMatch(/^Food: enter an amount/);
    }
  });

  it('keeps category changes when the form is turned back into a scenario', () => {
    const plan = createPlanScenario({ ...defaultScenarioInput('p', 'USD'), categoryChanges: [{ categoryId: 'food', change: usd('-10') }] });
    const again = scenarioFromForm(formFromScenario(plan), plan);
    expect(again.categoryChanges.map((c) => c.categoryId)).toEqual(['food']);
  });
});
