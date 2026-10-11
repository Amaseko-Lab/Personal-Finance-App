import { afterEach, describe, expect, it } from 'vitest';
import { month } from '../../domain/budget/month';
import { Money } from '../../domain/money/money';
import { createPlanScenario, defaultScenarioInput } from '../../domain/planning';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { buildBaseline, loadBaseline, loadPlan, projectScenario, startFor } from '../../app/plan/query';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import {
  createScenario,
  formatPercentInput,
  formFromScenario,
  parsePercent,
  PlanInputError,
  scenarioFromForm,
  withEvent,
  withoutEvent,
} from '../../app/plan/commands';
import { createMemoryStore, type Store } from '../../store';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
let store: Store | null = null;
afterEach(async () => { await store?.close(); store = null; });

async function seeded(): Promise<Store> {
  store = await createMemoryStore();
  await seedPortfolio(store);
  return store;
}

describe('plan baseline (roadmap Stage 15)', () => {
  it('starts from market-value balances and trailing averages of complete months', async () => {
    const s = await seeded();
    const { baseline } = await loadBaseline(s, month('2026-10'));
    expect(baseline.cash.toDecimalString()).toBe('39000.00');
    expect(baseline.investments.toDecimalString()).toBe('40350.00');
    expect(baseline.debt.toDecimalString()).toBe('-300.00');
    expect(baseline.netWorth.toDecimalString()).toBe('79050.00');
    expect(baseline.ledgerNetWorth.toDecimalString()).toBe('70700.00');
    expect(baseline.trailingMonths).toBe(12);
    expect(baseline.trailingFrom).toBe('2025-10');
    expect(baseline.trailingTo).toBe('2026-09');
    expect(baseline.trailingIncome.toDecimalString()).toBe('6000.00');
    expect(baseline.trailingSpending.toDecimalString()).toBe('3000.00');
    expect(baseline.budgetSpending).toBeNull();
    expect(baseline.goals.map((g) => [g.name, g.remaining.toDecimalString(), g.targetMonth])).toEqual([
      ['Emergency fund', '10000.00', '2027-12'],
      ['Vacation', '3500.00', '2027-06'],
    ]);
    expect(baseline.goalsRemaining.toDecimalString()).toBe('13500.00');
  });

  it('never averages months before the first fact, and reads this month’s budget', async () => {
    const s = await seeded();
    const { baseline } = await loadBaseline(s, month('2026-09'));
    expect(baseline.trailingMonths).toBe(11);
    expect(baseline.budgetSpending?.toDecimalString()).toBe('3000.00');
  });

  it('chooses income and spending per the scenario basis, falling back honestly', async () => {
    const s = await seeded();
    const { baseline } = await loadBaseline(s, month('2026-10'));
    const base = createPlanScenario(defaultScenarioInput('p', 'USD'));
    expect(startFor(baseline, base).spendingSource).toBe('trailing');
    const budget = createPlanScenario({ ...defaultScenarioInput('p', 'USD'), spendingBasis: 'budget' });
    expect(startFor(baseline, budget).spendingSource).toBe('trailing-fallback');
    const manual = createPlanScenario({ ...defaultScenarioInput('p', 'USD'), spendingBasis: 'manual', monthlySpending: usd('4000'), monthlyIncome: usd('7000') });
    const start = startFor(baseline, manual);
    expect(start.spendingSource).toBe('manual');
    expect(start.incomeSource).toBe('manual');
    expect(start.start.monthlySpending.toDecimalString()).toBe('4000.00');
    const projection = projectScenario(baseline, manual);
    expect(projection.result.start.netWorth.equals(baseline.netWorth)).toBe(true);
    expect(projection.result.base.months[0]!.month).toBe('2026-11');
  });

  it('previews a draft with defaults until a scenario is saved, then compares saved scenarios', async () => {
    const s = await seeded();
    const draft = await loadPlan(s, month('2026-10'), null);
    expect(draft.isDraft).toBe(true);
    expect(draft.scenarios).toEqual([]);
    expect(draft.active.result.base.yearly).toHaveLength(31);
    const first = await createScenario(s, 'USD', 'Base plan');
    const copy = await createScenario(s, 'USD', 'Bold', { ...first, expectedReturnBp: 800 });
    const saved = await loadPlan(s, month('2026-10'), copy.id);
    expect(saved.isDraft).toBe(false);
    expect(saved.active.scenario.id).toBe(copy.id);
    expect(saved.comparisons.map((c) => c.scenario.name)).toEqual(['Base plan', 'Bold']);
    expect(saved.comparisons[1]!.finalNetWorth.isGreaterThan(saved.comparisons[0]!.finalNetWorth)).toBe(true);
  });
});

describe('plan trailing averages and a partly covered first month', () => {
  const account = createAccount({ id: 'chk', name: 'Checking', type: 'checking' });
  const row = (id: string, date: string, amount: string, kind: 'income' | 'expense') =>
    createTransaction({ id, accountId: 'chk', date, amount: usd(amount), kind, memo: id });
  const baselineFor = (asOf: string, transactions: ReturnType<typeof row>[]) =>
    buildBaseline(
      { accounts: [account], transactions, assignments: [], goals: [], contributions: [], holdings: [], prices: [] },
      month(asOf),
    );

  it('leaves out a first month that starts partway through', () => {
    const b = baselineFor('2026-04', [
      row('jan-in', '2026-01-25', '100', 'income'),
      row('jan-out', '2026-01-26', '-50', 'expense'),
      row('feb-in', '2026-02-01', '3000', 'income'),
      row('feb-out', '2026-02-05', '-1000', 'expense'),
      row('mar-in', '2026-03-10', '3000', 'income'),
      row('mar-out', '2026-03-12', '-1000', 'expense'),
    ]);
    expect(b.trailingMonths).toBe(2);
    expect(b.trailingFrom).toBe('2026-02');
    expect(b.trailingTo).toBe('2026-03');
    expect(b.trailingIncome.toDecimalString()).toBe('3000.00');
    expect(b.trailingSpending.toDecimalString()).toBe('1000.00');
  });

  it('keeps a first month whose earliest fact is on its first day', () => {
    const b = baselineFor('2026-04', [
      row('jan-in', '2026-01-01', '3000', 'income'),
      row('jan-out', '2026-01-10', '-1000', 'expense'),
      row('feb-in', '2026-02-01', '3000', 'income'),
      row('feb-out', '2026-02-05', '-1000', 'expense'),
      row('mar-in', '2026-03-10', '3000', 'income'),
      row('mar-out', '2026-03-12', '-1000', 'expense'),
    ]);
    expect(b.trailingMonths).toBe(3);
    expect(b.trailingFrom).toBe('2026-01');
    expect(b.trailingIncome.toDecimalString()).toBe('3000.00');
    expect(b.trailingSpending.toDecimalString()).toBe('1000.00');
  });

  it('uses a partial month when it is the only complete month available', () => {
    const b = baselineFor('2026-02', [
      row('jan-in', '2026-01-25', '100', 'income'),
      row('jan-out', '2026-01-26', '-40', 'expense'),
    ]);
    expect(b.trailingMonths).toBe(1);
    expect(b.trailingFrom).toBe('2026-01');
    expect(b.trailingTo).toBe('2026-01');
    expect(b.trailingIncome.toDecimalString()).toBe('100.00');
    expect(b.trailingSpending.toDecimalString()).toBe('40.00');
  });
});

describe('plan commands', () => {
  it('parses percentages exactly into basis points and back', () => {
    expect(parsePercent('6', 'expectedReturn', 'x')).toBe(600);
    expect(parsePercent('6.5', 'expectedReturn', 'x')).toBe(650);
    expect(parsePercent('-1.25%', 'expectedReturn', 'x')).toBe(-125);
    expect(parsePercent(' 0.07 ', 'expectedReturn', 'x')).toBe(7);
    expect(() => parsePercent('6.555', 'expectedReturn', 'Return')).toThrow(PlanInputError);
    expect(() => parsePercent('abc', 'expectedReturn', 'Return')).toThrow(/percentage/);
    expect(formatPercentInput(650)).toBe('6.5');
    expect(formatPercentInput(700)).toBe('7');
    expect(formatPercentInput(-125)).toBe('-1.25');
    expect(formatPercentInput(7)).toBe('0.07');
  });

  it('round-trips a scenario through its form and names the failing field', () => {
    const scenario = createPlanScenario({ ...defaultScenarioInput('p', 'USD'), monthlyIncome: usd('5000'), retirementMonth: '2050-01', retirementIncome: usd('1200.50') });
    const form = formFromScenario(scenario);
    expect(scenarioFromForm(form, scenario)).toEqual(scenario);
    try {
      scenarioFromForm({ ...form, horizonYears: '99' }, scenario);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(PlanInputError);
      expect((err as PlanInputError).field).toBe('horizonYears');
    }
    expect(() => scenarioFromForm({ ...form, spendingBasis: 'manual', monthlySpending: 'lots' }, scenario)).toThrow(/Monthly spending/);
    expect(() => scenarioFromForm({ ...form, withdrawalRate: '0.5' }, scenario)).toThrow(/withdrawal/i);
  });

  it('adds and removes planned events with validation', () => {
    const scenario = createPlanScenario(defaultScenarioInput('p', 'USD'));
    const next = withEvent(scenario, { label: 'Car', month: '2028-06', direction: 'out', amount: '20,000', recurrence: 'once', endMonth: '' });
    expect(next.events).toHaveLength(1);
    expect(next.events[0]!.amount.toDecimalString()).toBe('-20000.00');
    expect(() => withEvent(scenario, { label: '', month: '2028-06', direction: 'out', amount: '1', recurrence: 'once', endMonth: '' })).toThrow(/name/);
    expect(() => withEvent(scenario, { label: 'X', month: '2028-06', direction: 'in', amount: '1', recurrence: 'monthly', endMonth: '2027-01' })).toThrow(/ends before/);
    expect(withoutEvent(next, next.events[0]!.id).events).toEqual([]);
  });
});
