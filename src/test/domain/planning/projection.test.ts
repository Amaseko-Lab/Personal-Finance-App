import { describe, expect, it } from 'vitest';
import { month } from '../../../domain/budget/month';
import { Money } from '../../../domain/money/money';
import {
  createPlanScenario,
  defaultScenarioInput,
  eventsInMonth,
  monthsBetween,
  project,
  type CreatePlanScenarioInput,
  type ProjectionStart,
} from '../../../domain/planning';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const zero = usd('0');

/** A scenario with every rate at zero and every behaviour off unless overridden. */
function plan(over: Partial<CreatePlanScenarioInput> = {}) {
  return createPlanScenario({
    ...defaultScenarioInput('p', 'USD'),
    horizonYears: 2,
    expectedReturnBp: 0,
    returnBandBp: 0,
    cashReturnBp: 0,
    inflationBp: 0,
    incomeGrowthBp: 0,
    investSurplusBp: 10_000,
    fundGoals: false,
    payDebtFirst: false,
    withdrawalRateBp: 400,
    ...over,
  });
}

function start(over: Partial<ProjectionStart> = {}): ProjectionStart {
  return {
    asOfMonth: month('2026-09'),
    cash: zero,
    investments: zero,
    debt: zero,
    monthlyIncome: zero,
    monthlySpending: zero,
    goals: [],
    ...over,
  };
}

describe('projection engine (roadmap Stage 15)', () => {
  it('moves the invested share of each month’s surplus into investments exactly', () => {
    const result = project(plan({ investSurplusBp: 7_500 }), start({ cash: usd('1000'), monthlyIncome: usd('5000'), monthlySpending: usd('3000') }));
    const first = result.base.months[0]!;
    expect(first.month).toBe('2026-10');
    expect(first.surplus.toDecimalString()).toBe('2000.00');
    expect(first.invested.toDecimalString()).toBe('1500.00');
    expect(first.cash.toDecimalString()).toBe('1500.00');
    const year1 = result.base.yearly[1]!;
    expect(year1.month).toBe('2027-09');
    expect(year1.investments.toDecimalString()).toBe('18000.00');
    expect(year1.cash.toDecimalString()).toBe('7000.00');
    expect(year1.netWorth.toDecimalString()).toBe('25000.00');
    expect(result.base.yearly).toHaveLength(3);
    expect(result.start.netWorth.toDecimalString()).toBe('1000.00');
  });

  it('compounds a nominal monthly return with half-away-from-zero rounding', () => {
    const result = project(plan({ expectedReturnBp: 1_200 }), start({ investments: usd('120000') }));
    expect(result.base.months[0]!.investments.toDecimalString()).toBe('121200.00');
    expect(result.base.months[1]!.investments.toDecimalString()).toBe('122412.00');
    expect(result.base.months[2]!.growth.toDecimalString()).toBe('1224.12');
    // Twelve months at 1 % with each month's growth rounded to the cent
    // (the unrounded 120 000 × 1.01^12 is 135 219.006…).
    expect(result.base.months[11]!.investments.toDecimalString()).toBe('135218.99');
  });

  it('steps spending with inflation and income with income growth once a year', () => {
    const result = project(plan({ inflationBp: 1_000, incomeGrowthBp: 500 }), start({ monthlyIncome: usd('4000'), monthlySpending: usd('1000') }));
    expect(result.base.months[11]!.spending.toDecimalString()).toBe('1000.00');
    expect(result.base.months[12]!.spending.toDecimalString()).toBe('1100.00');
    expect(result.base.months[12]!.income.toDecimalString()).toBe('4200.00');
  });

  it('pays debt first when asked and records the debt-free month', () => {
    const result = project(plan({ payDebtFirst: true }), start({ debt: usd('-5000'), monthlyIncome: usd('2000') }));
    const [m1, m2, m3] = result.base.months;
    expect(m1!.toDebt.toDecimalString()).toBe('2000.00');
    expect(m3!.toDebt.toDecimalString()).toBe('1000.00');
    expect(m3!.invested.toDecimalString()).toBe('1000.00');
    expect(m3!.debt.isZero()).toBe(true);
    expect(m2!.debt.toDecimalString()).toBe('-1000.00');
    expect(result.base.milestones.find((m) => m.kind === 'debt-free')?.month).toBe('2026-12');
    expect(result.base.milestones.find((m) => m.kind === 'net-worth-positive')?.month).toBe('2026-12');
  });

  it('reserves what each dated goal needs as cash and marks the funded month', () => {
    const result = project(
      plan({ fundGoals: true }),
      start({ monthlyIncome: usd('1000'), goals: [
        { id: 'g', name: 'Laptop', remaining: usd('1200'), targetMonth: month('2027-03') },
        { id: 'undated', name: 'Someday', remaining: usd('500') },
      ] }),
    );
    const first = result.base.months[0]!;
    expect(first.toGoals.toDecimalString()).toBe('200.00');
    expect(first.invested.toDecimalString()).toBe('800.00');
    expect(first.cash.toDecimalString()).toBe('200.00');
    expect(result.base.months[5]!.toGoals.toDecimalString()).toBe('200.00');
    expect(result.base.months[6]!.toGoals.isZero()).toBe(true);
    const funded = result.base.milestones.filter((m) => m.kind === 'goal-funded');
    expect(funded).toEqual([{ kind: 'goal-funded', month: '2027-03', label: 'Laptop fully funded', goalId: 'g' }]);
  });

  it('draws deficits from cash, then investments, then records new debt', () => {
    const result = project(plan({ horizonYears: 1 }), start({ cash: usd('1500'), investments: usd('1000'), monthlySpending: usd('1000') }));
    const [m1, m2, m3, m4] = result.base.months;
    expect(m1!.cash.toDecimalString()).toBe('500.00');
    expect(m2!.cash.isZero()).toBe(true);
    expect(m2!.withdrawn.toDecimalString()).toBe('500.00');
    expect(m3!.investments.isZero()).toBe(true);
    expect(m3!.debt.toDecimalString()).toBe('-500.00');
    expect(m4!.debt.toDecimalString()).toBe('-1500.00');
    expect(result.base.milestones.map((m) => [m.kind, m.month])).toEqual([
      ['cash-depleted', '2026-11'],
      ['investments-depleted', '2026-12'],
    ]);
    expect(result.base.final.netWorth.toDecimalString()).toBe('-9500.00');
  });

  it('applies once, monthly and yearly events on the right months', () => {
    const events = createPlanScenario({
      ...defaultScenarioInput('e', 'USD'),
      events: [
        { id: 'a', label: 'Car', month: '2027-01', amount: usd('-20000') },
        { id: 'b', label: 'Side job', month: '2026-11', amount: usd('300'), recurrence: 'monthly', endMonth: '2027-01' },
        { id: 'c', label: 'Insurance', month: '2026-12', amount: usd('-1200'), recurrence: 'yearly' },
      ],
    }).events;
    expect(eventsInMonth(events, month('2026-10'))).toBe(0n);
    expect(eventsInMonth(events, month('2026-12'))).toBe(-90000n);
    expect(eventsInMonth(events, month('2027-01'))).toBe(-1970000n);
    expect(eventsInMonth(events, month('2027-02'))).toBe(0n);
    expect(eventsInMonth(events, month('2027-12'))).toBe(-120000n);
    expect(monthsBetween(month('2026-09'), month('2027-03'))).toBe(6);
  });

  it('stops working income at retirement and indexes retirement income to inflation', () => {
    const result = project(
      plan({ horizonYears: 3, inflationBp: 1_000, retirementMonth: '2027-10', retirementIncome: usd('1000') }),
      start({ monthlyIncome: usd('3000') }),
    );
    expect(result.base.months[11]!.income.toDecimalString()).toBe('3000.00'); // 2027-09
    expect(result.base.months[12]!.income.toDecimalString()).toBe('1100.00'); // 2027-10, second year: indexed once
  });

  it('marks financial independence when investments cover spending at the withdrawal rate', () => {
    const result = project(plan({ expectedReturnBp: 0 }), start({ investments: usd('280000'), monthlyIncome: usd('2000'), monthlySpending: usd('1000') }));
    // FI target: 12 000 / 4 % = 300 000; +1 000 invested a month reaches it after 20 months.
    expect(result.fiTarget.toDecimalString()).toBe('300000.00');
    expect(result.base.milestones.find((m) => m.kind === 'financial-independence')?.month).toBe('2028-05');
  });

  it('deflates to today’s money with the inflation index and equals nominal without inflation', () => {
    const flat = project(plan(), start({ cash: usd('1000') }));
    expect(flat.base.final.realNetWorth.equals(flat.base.final.netWorth)).toBe(true);
    const inflated = project(plan({ inflationBp: 1_200, horizonYears: 1 }), start({ cash: usd('1000') }));
    // 1 000 / 1.01^12 = 887.45
    expect(inflated.base.final.realNetWorth.toDecimalString()).toBe('887.45');
  });

  it('brackets the base run with low/high return runs and is deterministic', () => {
    const scenario = plan({ expectedReturnBp: 600, returnBandBp: 200, horizonYears: 10 });
    const s = start({ investments: usd('50000'), monthlyIncome: usd('3000'), monthlySpending: usd('2000') });
    const a = project(scenario, s);
    const b = project(scenario, s);
    expect(a).toEqual(b);
    expect(a.low.expectedReturnBp).toBe(400);
    expect(a.high.expectedReturnBp).toBe(800);
    expect(a.low.final.netWorth.isLessThan(a.base.final.netWorth)).toBe(true);
    expect(a.high.final.netWorth.isGreaterThan(a.base.final.netWorth)).toBe(true);
    expect(a.base.months).toHaveLength(120);
  });

  it('rejects inputs in another currency or with negative baselines', () => {
    expect(() => project(plan(), start({ cash: Money.fromDecimalString('1', 'EUR') }))).toThrow(/currency/);
    expect(() => project(plan(), start({ monthlySpending: usd('-1') }))).toThrow(/negative/);
  });
});
