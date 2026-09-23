import { afterEach, describe, expect, it } from 'vitest';
import {
  balanceClassOf,
  incomeDrill,
  loadReports,
  periodMonths,
  reportDrill,
  UNCATEGORIZED_ID,
} from '../../app/reports/query';
import { shareTexts } from '../../app/reports/shares';
import { seedReports } from '../../app/store/state-reporter';
import { month } from '../../domain/budget/month';
import { createAccount } from '../../domain/ledger/account';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { Ledger } from '../../domain/ledger/ledger';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { averageOf, divideRoundHalfAway, ratioBasisPoints, applyBasisPoints, shareOf } from '../../domain/money/ratio';
import { basisPointsText } from '../../viz/format';
import { compositionGeometry, groupedBarGeometry } from '../../viz/selectors';
import { createMemoryStore, type Store } from '../../store';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let store: Store | null = null;
afterEach(async () => { await store?.close(); store = null; });

async function seeded(): Promise<Store> {
  store = await createMemoryStore();
  await seedReports(store);
  return store;
}

describe('exact ratio helpers', () => {
  it('rounds half away from zero in both directions', () => {
    expect(divideRoundHalfAway(5n, 2n)).toBe(3n);
    expect(divideRoundHalfAway(-5n, 2n)).toBe(-3n);
    expect(divideRoundHalfAway(4n, 3n)).toBe(1n);
    expect(divideRoundHalfAway(-4n, 3n)).toBe(-1n);
    expect(() => divideRoundHalfAway(1n, 0n)).toThrow();
  });

  it('computes ratios, averages and rate applications without floats', () => {
    expect(ratioBasisPoints(usd('3268.89'), usd('4000'))).toBe(8172n);
    expect(ratioBasisPoints(usd('1'), usd('0'))).toBeNull();
    expect(averageOf(usd('100'), 3).toDecimalString()).toBe('33.33');
    expect(averageOf(usd('-100.01'), 2).toDecimalString()).toBe('-50.01');
    expect(applyBasisPoints(usd('1000'), 600n, 1n).toDecimalString()).toBe('5.00');
    expect(applyBasisPoints(usd('1000'), 600n).toDecimalString()).toBe('60.00');
    expect(shareOf(usd('200'), 2500n).toDecimalString()).toBe('50.00');
    expect(() => ratioBasisPoints(usd('1'), Money.fromDecimalString('1', 'EUR'))).toThrow();
  });

  it('formats basis points exactly', () => {
    expect(basisPointsText(8172n)).toBe('81.72%');
    expect(basisPointsText(-50n)).toBe('−0.50%');
    expect(basisPointsText(123456n, { showPlus: true })).toBe('+1,234.56%');
    expect(basisPointsText(0n, { showPlus: true })).toBe('0.00%');
  });
});

describe('ledger income by category', () => {
  it('classifies cleared income like spending and sums exactly to cleared income', () => {
    const accounts = [createAccount({ id: 'a', name: 'A', type: 'checking' })];
    const txs = [
      createTransaction({ id: 'pay', accountId: 'a', date: '2026-05-01', amount: usd('3000'), kind: 'income', categoryId: 'salary' }),
      createTransaction({ id: 'split', accountId: 'a', date: '2026-05-02', amount: usd('500'), kind: 'income', splits: [
        { categoryId: 'salary', amount: usd('400') }, { categoryId: 'bonus', amount: usd('100') },
      ] }),
      createTransaction({ id: 'misc', accountId: 'a', date: '2026-05-03', amount: usd('12.34'), kind: 'income' }),
      createTransaction({ id: 'clawback', accountId: 'a', date: '2026-05-04', amount: usd('-50'), kind: 'income', categoryId: 'bonus' }),
      createTransaction({ id: 'pending', accountId: 'a', date: '2026-05-05', amount: usd('999'), kind: 'income', categoryId: 'salary', status: 'pending' }),
      createTransaction({ id: 'june', accountId: 'a', date: '2026-06-01', amount: usd('1'), kind: 'income', categoryId: 'salary' }),
      createTransaction({ id: 'spend', accountId: 'a', date: '2026-05-06', amount: usd('-5'), kind: 'expense', categoryId: 'salary' }),
    ];
    const ledger = Ledger.from(accounts, txs);
    const may = ledger.categoryIncomeForMonth('2026-05');
    expect(may.get('salary')?.toDecimalString()).toBe('3400.00');
    expect(may.get('bonus')?.toDecimalString()).toBe('50.00');
    expect(ledger.uncategorizedIncomeForMonth('2026-05').toDecimalString()).toBe('12.34');
    expect(ledger.uncategorizedIncomeForMonth('2026-07').isZero()).toBe(true);
    expect(ledger.categoryIncomeForMonth('2027-01').size).toBe(0);
    const historical = HistoricalBalances.fromValidated(ledger, accounts, txs);
    const flow = historical.flow(calendarDate('2026-05-01'), calendarDate('2026-05-31'));
    let sum = ledger.uncategorizedIncomeForMonth('2026-05');
    for (const value of may.values()) sum = sum.plus(value);
    expect(sum.equals(flow.income)).toBe(true);
    // Spending buckets are untouched by the new income axis.
    expect(ledger.categoryNetSpendingForMonth('2026-05').get('salary')?.toDecimalString()).toBe('5.00');
  });
});

describe('reports analytics (roadmap Stage 14)', () => {
  it('month period reproduces the Stage 14 category mix exactly', async () => {
    const s = await seeded();
    const base = await loadReports(s, '2026-08');
    const explicit = await loadReports(s, '2026-08', { period: 'month' });
    expect(explicit.categoryMix.items.map((i) => [i.id, i.value.toDecimalString()])).toEqual(base.categoryMix.items.map((i) => [i.id, i.value.toDecimalString()]));
    expect(explicit.categoryMix.total.toDecimalString()).toBe('731.11');
    expect(base.range.months).toEqual(['2026-08']);
  });

  it('aggregates multi-month periods exactly and drills across every month', async () => {
    const s = await seeded();
    const model = await loadReports(s, '2026-08', { period: '3m' });
    expect(model.range.months).toEqual(['2026-06', '2026-07', '2026-08']);
    expect(model.range.label).toBe('Jun – Aug 2026');
    expect(model.categoryMix.total.toDecimalString()).toBe('814.10');
    let sum = Money.zero('USD');
    for (const item of model.categoryMix.items) {
      sum = sum.plus(item.value);
      let drill = Money.zero('USD');
      for (const row of reportDrill(model, item)) drill = drill.plus(row.netSpending);
      expect(drill.equals(item.value)).toBe(true);
    }
    expect(sum.equals(model.categoryMix.total)).toBe(true);
    const dining = model.categoryMix.items.find((i) => i.categoryId === 'dining')!;
    expect(dining.value.toDecimalString()).toBe('103.00');
    const electronics = model.categoryMix.items.find((i) => i.categoryId === 'electronics')!;
    expect(electronics.value.toDecimalString()).toBe('0.00');
  });

  it('knows each period window', () => {
    expect(periodMonths(month('2026-03'), 'ytd')).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(periodMonths(month('2026-01'), 'ytd')).toEqual(['2026-01']);
    expect(periodMonths(month('2026-02'), '12m')[0]).toBe('2025-03');
  });

  it('reports income by category, cash flow totals, averages and the savings rate', async () => {
    const s = await seeded();
    const model = await loadReports(s, '2026-08');
    expect(model.incomeMix.items.map((i) => [i.id, i.value.toDecimalString()])).toEqual([[UNCATEGORIZED_ID, '4000.00']]);
    expect(model.incomeMix.total.toDecimalString()).toBe('4000.00');
    const drill = incomeDrill(model, model.incomeMix.items[0]!);
    expect(drill.map((d) => d.transaction.id)).toEqual(['r-2026-08-salary']);
    const summary = model.cashFlowSummary;
    expect(summary.income.toDecimalString()).toBe('4000.00');
    expect(summary.spending.toDecimalString()).toBe('731.11');
    expect(summary.net.toDecimalString()).toBe('3268.89');
    expect(summary.savingsRateBp).toBe(8172n);
    expect(model.cashFlow.periods).toHaveLength(12);
    expect(model.cashFlow.periods[11]!.income.toDecimalString()).toBe('4000.00');
    const july = await loadReports(s, '2026-07');
    expect(july.cashFlowSummary.savingsRateBp).toBeNull();
    const quarter = await loadReports(s, '2026-08', { period: '3m' });
    expect(quarter.cashFlowSummary.averageSpending.toDecimalString()).toBe('271.37');
    expect(quarter.cashFlowSummary.averageIncome.toDecimalString()).toBe('1333.33');
  });

  it('compares each category with the preceding equal-length period', async () => {
    const s = await seeded();
    const model = await loadReports(s, '2026-08');
    expect(model.categoryTrends.previousRange.label).toBe('Jul 2026');
    expect(model.categoryTrends.previousTotal.toDecimalString()).toBe('82.99');
    const electronics = model.categoryTrends.items.find((i) => i.categoryId === 'electronics')!;
    expect(electronics.previous.toDecimalString()).toBe('49.99');
    expect(electronics.current.toDecimalString()).toBe('-49.99');
    expect(electronics.change.toDecimalString()).toBe('-99.98');
    expect(electronics.changeBp).toBe(-20000n);
    const travel = model.categoryTrends.items.find((i) => i.categoryId === 'travel')!;
    expect(travel.changeBp).toBeNull();
    // Largest absolute change first.
    const magnitudes = model.categoryTrends.items.map((i) => i.change.abs().minorUnits);
    expect([...magnitudes].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0))).toEqual(magnitudes);
  });

  it('breaks net worth into assets and liabilities that reconcile to the historical authority', async () => {
    const s = await seeded();
    const model = await loadReports(s, '2026-08');
    const [accounts, transactions] = await Promise.all([s.accounts.list(), s.transactions.list()]);
    const ledger = Ledger.from(accounts, transactions);
    const historical = HistoricalBalances.fromValidated(ledger, accounts, transactions);
    const snapshot = historical.asOf(calendarDate('2026-08-31'));
    expect(model.netWorth.netWorth.equals(snapshot.netWorth)).toBe(true);
    expect(model.netWorth.assets.plus(model.netWorth.liabilities).equals(snapshot.netWorth)).toBe(true);
    expect(model.netWorth.liabilities.toDecimalString()).toBe('-80.00');
    expect(model.netWorth.change.equals(snapshot.netWorth.minus(historical.netWorthBefore(calendarDate('2026-08-01'))))).toBe(true);
    let byType = Money.zero('USD');
    for (const row of model.netWorth.byType) byType = byType.plus(row.total);
    expect(byType.equals(snapshot.netWorth)).toBe(true);
    expect(model.netWorth.accounts.map((r) => r.account.name)).toEqual(['Checking', 'Credit Card', 'Savings']);
    expect(balanceClassOf('credit')).toBe('liability');
    expect(balanceClassOf('investment')).toBe('asset');
  });

  it('computes composition shares from exact positive values only', () => {
    const shares = shareTexts([
      { id: 'a', value: usd('75') },
      { id: 'b', value: usd('25') },
      { id: 'refund', value: usd('-10') },
      { id: 'zero', value: usd('0') },
    ], 'USD');
    expect(shares.get('a')).toBe('75.00%');
    expect(shares.get('b')).toBe('25.00%');
    expect(shares.get('refund')).toBeNull();
    expect(shares.get('zero')).toBeNull();
  });
});

describe('grouped and composition geometry', () => {
  it('puts every column on one shared scale spanning zero, carrying exact values', () => {
    const geometry = groupedBarGeometry([
      { id: 'm1', values: [usd('100'), usd('50')] },
      { id: 'm2', values: [usd('-50'), usd('0')] },
    ], 'USD');
    expect(geometry.zero).toBeCloseTo(1 / 3);
    expect(geometry.maxValue.toDecimalString()).toBe('100.00');
    expect(geometry.minValue.toDecimalString()).toBe('-50.00');
    const [first, second] = geometry.groups;
    expect(first!.bars[0]).toMatchObject({ start: 1 / 3, end: 1 });
    expect(second!.bars[0]!.start).toBe(0);
    expect(second!.bars[0]!.value.toDecimalString()).toBe('-50.00');
    const empty = groupedBarGeometry([{ id: 'x', values: [usd('0')] }], 'USD');
    expect(empty.groups[0]!.bars[0]).toMatchObject({ start: 0, end: 0 });
  });

  it('draws only positive items as shares and reports the rest', () => {
    const geometry = compositionGeometry([
      { id: 'a', value: usd('30') },
      { id: 'b', value: usd('10') },
      { id: 'r', value: usd('-5') },
    ]);
    expect(geometry.segments.map((s) => [s.id, s.start, s.end])).toEqual([['a', 0, 0.75], ['b', 0.75, 1]]);
    expect(geometry.excluded).toEqual(['r']);
    expect(compositionGeometry([{ id: 'r', value: usd('-1') }]).segments).toEqual([]);
  });
});
