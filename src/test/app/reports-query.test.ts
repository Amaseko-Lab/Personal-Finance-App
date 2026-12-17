import { afterEach, describe, expect, it } from 'vitest';
import { loadReports, recentFlowEnd, reportDrill, UNCATEGORIZED_ID, type ReportsModel } from '../../app/reports/query';
import { seedReports } from '../../app/store/state-reporter';
import { loadOverview } from '../../app/overview/query';
import { loadBudgetMonth } from '../../app/budget/query';
import {
  categorySpendingTransactions,
  uncategorizedSpendingTransactions,
} from '../../app/budget/spending-query';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { createCategory } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import { createMemoryStore, type Store } from '../../store';
import { month } from '../../domain/budget/month';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

let store: Store | null = null;
afterEach(async () => {
  await store?.close();
  store = null;
});

async function seeded(): Promise<Store> {
  store = await createMemoryStore();
  await seedReports(store);
  return store;
}

function rows(model: ReportsModel): [string, string, boolean, string][] {
  return model.categoryMix.items.map((item) => [item.label, item.value.toDecimalString(), item.archived, item.direction]);
}

/** Every item's drill contributions, negated and summed, equal the item value. */
function expectDrillReconciles(model: ReportsModel): void {
  for (const item of model.categoryMix.items) {
    const contributions = item.categoryId === null
      ? uncategorizedSpendingTransactions(model.transactions, model.month)
      : categorySpendingTransactions(model.transactions, item.categoryId, model.month);
    let signed = Money.zero(model.currency);
    for (const c of contributions) signed = signed.plus(c.amount);
    expect(signed.negated().minorUnits).toBe(item.value.minorUnits);
    expect(contributions.length).toBeGreaterThan(0);

    // The drill the UI renders: net-spending contributions add up to the row
    // value in the SAME sign the report shows (regression for verifier R1).
    const drill = reportDrill(model, item);
    let net = Money.zero(model.currency);
    for (const row of drill) {
      expect(row.netSpending.minorUnits).toBe(-row.recorded.minorUnits);
      net = net.plus(row.netSpending);
    }
    expect(net.minorUnits).toBe(item.value.minorUnits);
    expect(drill.map((row) => row.transaction.id)).toEqual(contributions.map((c) => c.transaction.id));
  }
}

function expectTotalReconciles(model: ReportsModel): void {
  let sum = Money.zero(model.currency);
  for (const item of model.categoryMix.items) sum = sum.plus(item.value);
  expect(sum.minorUnits).toBe(model.categoryMix.total.minorUnits);
  const last = model.spendingOverTime.periods[model.spendingOverTime.periods.length - 1]!;
  expect(last.month).toBe(model.month);
  expect(last.netSpending.minorUnits).toBe(model.categoryMix.total.minorUnits);
}

describe('loadReports — the seeded Stage 14 corpus', () => {
  it('produces the exact signed category mix, ordered, with archived/uncategorized/net-refund semantics', async () => {
    const model = await loadReports(await seeded(), '2026-08');
    expect(rows(model)).toEqual([
      ['Travel', '275.00', true, 'charge'],
      ['Groceries', '274.00', false, 'charge'],
      ['Dining', '70.00', false, 'charge'],
      ['Home', '60.00', false, 'charge'],
      ['Utilities', '60.00', false, 'charge'],
      ['Uncategorized', '42.10', false, 'charge'],
      ['Electronics', '-49.99', false, 'net-refund'],
    ]);
    expect(model.categoryMix.items.find((i) => i.id === UNCATEGORIZED_ID)!.categoryId).toBeNull();
    expect(model.categoryMix.total.toDecimalString()).toBe('731.11');
    expect(model.categoryMix.period).toEqual({ from: '2026-08-01', to: '2026-08-31' });
    expectTotalReconciles(model);
    expectDrillReconciles(model);
  });

  it('matches the Overview month spending for a net-charge month (one authority)', async () => {
    const s = await seeded();
    const [reports, overview] = await Promise.all([loadReports(s, '2026-08'), loadOverview(s, '2026-08')]);
    expect(reports.categoryMix.total.minorUnits).toBe(overview.monthFlow.spending.minorUnits);
    for (const period of overview.monthlyFlow.periods.slice(-12)) {
      const report = reports.spendingOverTime.periods.find((p) => p.month === period.month)!;
      const magnitude = report.netSpending.isNegative() ? report.netSpending.negated() : report.netSpending;
      expect(magnitude.minorUnits).toBe(period.spending.minorUnits);
    }
  });

  it('lists every one of 12 months, oldest first, with honest zero months', async () => {
    const model = await loadReports(await seeded(), '2026-08');
    const series = model.spendingOverTime.periods;
    expect(series.map((p) => p.month)).toEqual([
      '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02',
      '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08',
    ]);
    const values = Object.fromEntries(series.map((p) => [p.month, p.netSpending.toDecimalString()]));
    expect(values['2026-03']).toBe('10.01');
    expect(values['2026-07']).toBe('82.99');
    expect(values['2026-08']).toBe('731.11');
    expect(series.filter((p) => p.netSpending.isZero()).map((p) => p.direction)).toEqual(Array(9).fill('zero'));
    expect(series[11]!.label).toBe('Aug 2026');
    expect(series[11]!.sourcePeriod).toEqual({ from: '2026-08-01', to: '2026-08-31' });
  });

  it('shows adjacent months only their own facts (Jul 31 / Sep 1 boundaries)', async () => {
    const s = await seeded();
    const july = await loadReports(s, '2026-07');
    expect(rows(july)).toEqual([
      ['Electronics', '49.99', false, 'charge'],
      ['Dining', '33.00', false, 'charge'],
    ]);
    const september = await loadReports(s, '2026-09');
    expect(rows(september)).toEqual([['Groceries', '77.00', false, 'charge']]);
    expectTotalReconciles(july);
    expectTotalReconciles(september);
  });

  it('is honestly empty for a month with no cleared expenses', async () => {
    const model = await loadReports(await seeded(), '2026-05');
    expect(model.categoryMix.items).toEqual([]);
    expect(model.categoryMix.total.isZero()).toBe(true);
    expect(model.hasAnyTransaction).toBe(true);
  });

  it('reads each repository exactly once per load', async () => {
    const s = await seeded();
    const counts = new Map<string, number>();
    const spy = new Proxy(s, {
      get(target, repo: string) {
        const value = (target as unknown as Record<string, unknown>)[repo];
        if (typeof value !== 'object' || value === null) return value;
        return new Proxy(value, {
          get(inner, method: string) {
            const fn = (inner as Record<string, unknown>)[method];
            if (typeof fn !== 'function') return fn;
            return (...args: unknown[]) => {
              counts.set(`${repo}.${method}`, (counts.get(`${repo}.${method}`) ?? 0) + 1);
              return (fn as (...a: unknown[]) => unknown).apply(inner, args);
            };
          },
        });
      },
    });
    await loadReports(spy, '2026-08');
    expect(Object.fromEntries(counts)).toEqual({ 'accounts.list': 1, 'transactions.list': 1, 'categories.list': 1 });
  });
});

describe('recentFlowEnd — the Money in/out bars window', () => {
  const m = (v: string) => month(v);
  it('ends at this month while the pick is inside the six months', () => {
    expect(recentFlowEnd(m('2026-12'), m('2026-12'))).toBe('2026-12');
    expect(recentFlowEnd(m('2026-10'), m('2026-12'))).toBe('2026-12');
    expect(recentFlowEnd(m('2026-07'), m('2026-12'))).toBe('2026-12');
  });
  it('moves only when the pick falls outside', () => {
    expect(recentFlowEnd(m('2026-06'), m('2026-12'))).toBe('2026-11');
    expect(recentFlowEnd(m('2027-02'), m('2026-12'))).toBe('2027-02');
  });
});

describe('loadReports — adversarial cases', () => {
  async function build(transactions: Parameters<typeof createTransaction>[0][], categories: { id: string; name: string; archived?: boolean }[] = []): Promise<Store> {
    store = await createMemoryStore();
    await store.accounts.create(createAccount({ id: 'a', name: 'Checking', type: 'checking' }));
    await store.accounts.create(createAccount({ id: 'b', name: 'Savings', type: 'savings' }));
    for (const c of categories) await store.categories.create(createCategory(c));
    await store.transactions.saveMany(transactions.map((t) => createTransaction(t)));
    return store;
  }
  const exp = (id: string, date: string, amount: string, categoryId?: string, extra: object = {}) => ({
    id, accountId: 'a', date, amount: usd(amount), kind: 'expense' as const,
    ...(categoryId !== undefined ? { categoryId } : {}), ...extra,
  });

  it('is empty (not fabricated) for a brand-new Store', async () => {
    store = await createMemoryStore();
    const model = await loadReports(store, '2026-08');
    expect(model.categoryMix.items).toEqual([]);
    expect(model.hasAnyTransaction).toBe(false);
    expect(model.spendingOverTime.periods.every((p) => p.netSpending.isZero())).toBe(true);
  });

  it('labels a category id with no Category entity by its id, and breaks equal-value ties by label then id', async () => {
    // Store names are unique, so an equal label arises when an entity's name
    // equals another category's raw id (a category with no entity).
    const s = await build(
      [exp('1', '2026-08-01', '-5.00', 'zeta'), exp('2', '2026-08-02', '-5.00', 'x-id'), exp('3', '2026-08-03', '-5.00', 'dup')],
      [{ id: 'x-id', name: 'dup' }],
    );
    const model = await loadReports(s, '2026-08');
    expect(model.categoryMix.items.map((i) => [i.id, i.label])).toEqual([
      ['category:dup', 'dup'],
      ['category:x-id', 'dup'],
      ['category:zeta', 'zeta'],
    ]);
  });

  it('keeps a zero-net category and a zero-net uncategorized bucket as explicit, drillable zero items', async () => {
    const s = await build([
      exp('1', '2026-08-01', '-12.34', 'c'),
      exp('2', '2026-08-02', '12.34', 'c'),
      exp('3', '2026-08-03', '-1.00'),
      exp('4', '2026-08-04', '1.00'),
      exp('5', '2026-08-05', '-2.00', 'd'),
    ]);
    const model = await loadReports(s, '2026-08');
    expect(rows(model)).toEqual([
      ['d', '2.00', false, 'charge'],
      // Equal zero values: code-unit label order ('U' < 'c').
      ['Uncategorized', '0.00', false, 'zero'],
      ['c', '0.00', false, 'zero'],
    ]);
    expectTotalReconciles(model);
    expectDrillReconciles(model);
  });

  it('reports a net-refund month as negative net spending that still reconciles exactly', async () => {
    const s = await build([exp('1', '2026-08-05', '25.00', 'groceries'), exp('2', '2026-08-06', '-5.00', 'dining')]);
    const model = await loadReports(s, '2026-08');
    expect(rows(model)).toEqual([
      ['dining', '5.00', false, 'charge'],
      ['groceries', '-25.00', false, 'net-refund'],
    ]);
    expect(model.categoryMix.total.toDecimalString()).toBe('-20.00');
    expect(model.spendingOverTime.periods[11]!.direction).toBe('net-refund');
    const [budget, overview] = await Promise.all([loadBudgetMonth(s, '2026-08'), loadOverview(s, '2026-08')]);
    const spent = budget.rows.find((row) => row.categoryId === 'groceries')!.spent;
    expect(spent.minorUnits).toBe(-2500n);
    expect(spent.equals(model.categoryMix.items.find((item) => item.categoryId === 'groceries')!.value)).toBe(true);
    expect(spent.equals(overview.spendingByCategory.find((item) => item.categoryId === 'groceries')!.value)).toBe(true);
    expectTotalReconciles(model);
  });

  it('never lets pending, income, transfers or opening balances leak into any bucket', async () => {
    const s = await build([
      { id: 'ob', accountId: 'a', date: '2026-08-01', amount: usd('100.00'), kind: 'openingBalance' },
      { id: 'inc', accountId: 'a', date: '2026-08-01', amount: usd('100.00'), kind: 'income', categoryId: 'groceries' },
      { id: 'o', accountId: 'a', date: '2026-08-02', amount: usd('-50.00'), kind: 'transfer', transferId: 't' },
      { id: 'i', accountId: 'b', date: '2026-08-02', amount: usd('50.00'), kind: 'transfer', transferId: 't' },
      exp('p1', '2026-08-03', '-7.00', 'groceries', { status: 'pending' }),
      exp('p2', '2026-08-03', '-7.00', undefined, { status: 'pending' }),
    ]);
    const model = await loadReports(s, '2026-08');
    expect(model.categoryMix.items).toEqual([]);
    expect(model.categoryMix.total.isZero()).toBe(true);
  });

  it('keeps split children in their own categories, matching the Ledger fold', async () => {
    const s = await build([
      exp('s', '2026-08-04', '-15.00', undefined, {
        splits: [{ categoryId: 'fun', amount: usd('10.00') }, { categoryId: 'food', amount: usd('-25.00') }],
      }),
      exp('u', '2026-08-05', '-5.00', 'fun'),
    ]);
    const model = await loadReports(s, '2026-08');
    expect(rows(model)).toEqual([
      ['food', '25.00', false, 'charge'],
      ['fun', '-5.00', false, 'net-refund'],
    ]);
    const [budget, overview] = await Promise.all([loadBudgetMonth(s, '2026-08'), loadOverview(s, '2026-08')]);
    const spent = budget.rows.find((row) => row.categoryId === 'fun')!.spent;
    expect(spent.minorUnits).toBe(-500n);
    expect(spent.equals(model.categoryMix.items.find((item) => item.categoryId === 'fun')!.value)).toBe(true);
    expect(spent.equals(overview.spendingByCategory.find((item) => item.categoryId === 'fun')!.value)).toBe(true);
    expect(budget.rows.find((row) => row.categoryId === 'fun')!.remaining.minorUnits).toBe(500n);
    expectTotalReconciles(model);
    expectDrillReconciles(model);
  });
});
