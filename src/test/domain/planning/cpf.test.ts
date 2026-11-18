import { describe, expect, it } from 'vitest';
import { month } from '../../../domain/budget/month';
import { Money } from '../../../domain/money/money';
import {
  createPlanScenario,
  defaultScenarioInput,
  InvalidScenarioError,
  project,
  type CreatePlanScenarioInput,
  type ProjectionStart,
} from '../../../domain/planning';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const zero = usd('0');

function plan(over: Partial<CreatePlanScenarioInput> = {}) {
  return createPlanScenario({
    ...defaultScenarioInput('p', 'USD'),
    horizonYears: 2,
    expectedReturnBp: 0,
    returnBandBp: 0,
    cashReturnBp: 0,
    inflationBp: 0,
    incomeGrowthBp: 0,
    investSurplusBp: 0,
    fundGoals: false,
    payDebtFirst: false,
    ...over,
  });
}
const start = (over: Partial<ProjectionStart> = {}): ProjectionStart => ({
  asOfMonth: month('2026-09'), cash: usd('1000'), investments: zero, debt: zero, monthlyIncome: usd('5000'), monthlySpending: usd('3000'), goals: [], ...over,
});
const car = (over: Record<string, unknown> = {}) => ({ id: 'e1', label: 'Flat', month: '2027-01', amount: usd('-6000'), ...over });

describe('CPF factory', () => {
  it('defaults interest to 2.5 % and validates the pot', () => {
    expect(plan({ cpf: { startBalance: usd('100'), monthlyContribution: usd('10') } }).cpf?.interestBp).toBe(250);
    expect(plan().cpf).toBeUndefined();
    expect(() => plan({ cpf: { startBalance: usd('-1'), monthlyContribution: usd('0') } })).toThrow(/CPF balance/);
    expect(() => plan({ cpf: { startBalance: usd('1'), monthlyContribution: usd('-1') } })).toThrow(/CPF contribution/);
    expect(() => plan({ cpf: { startBalance: usd('1'), monthlyContribution: usd('1'), interestBp: 1001 } })).toThrow(/CPF interest/);
    expect(() => plan({ cpf: { startBalance: Money.fromDecimalString('1', 'EUR'), monthlyContribution: usd('1') } })).toThrow(InvalidScenarioError);
  });

  it('allows pay-from-CPF only on money-out events and defaults it to false', () => {
    expect(plan({ events: [car()] }).events[0]!.payFromCpfFirst).toBe(false);
    expect(plan({ events: [car({ payFromCpfFirst: true })] }).events[0]!.payFromCpfFirst).toBe(true);
    expect(() => plan({ events: [car({ amount: usd('500'), payFromCpfFirst: true })] })).toThrow(/money out/);
  });
});

describe('projection without CPF is unchanged', () => {
  it('has zero CPF everywhere and net worth equals cash + investments + debt', () => {
    const result = project(plan({ expectedReturnBp: 600, cashReturnBp: 150, inflationBp: 250, incomeGrowthBp: 300, investSurplusBp: 7000 }), start());
    for (const run of [result.base, result.low, result.high]) {
      for (const m of run.months) {
        expect(m.cpf.isZero() && m.fromCpf.isZero()).toBe(true);
        expect(m.netWorth.toDecimalString()).toBe(m.cash.plus(m.investments).plus(m.debt).toDecimalString());
      }
      for (const y of run.yearly) expect(y.cpf.isZero()).toBe(true);
      expect(run.milestones.some((m) => m.kind === 'cpf-short')).toBe(false);
    }
  });

  it('matches a plan with an empty zero-interest CPF, and ignores pay-from-CPF when there is no CPF', () => {
    const rates = { expectedReturnBp: 600, cashReturnBp: 150, inflationBp: 250, incomeGrowthBp: 300, investSurplusBp: 7000 };
    const without = project(plan({ ...rates, events: [car()] }), start());
    const emptyCpf = project(plan({ ...rates, events: [car()], cpf: { startBalance: zero, monthlyContribution: zero, interestBp: 0 } }), start());
    const strip = (r: typeof without) => r.base.months.map((m) => [m.cash, m.investments, m.debt, m.netWorth, m.surplus, m.events].map((v) => v.toDecimalString()));
    expect(strip(emptyCpf)).toEqual(strip(without));
    const flagged = project(plan({ ...rates, events: [car({ payFromCpfFirst: true })] }), start());
    expect(strip(flagged)).toEqual(strip(without));
    expect(flagged.base.milestones.some((m) => m.kind === 'cpf-short')).toBe(false);
  });
});

describe('projection with a CPF Ordinary Account', () => {
  it('earns interest monthly and takes the contribution outside the surplus', () => {
    const result = project(plan({ cpf: { startBalance: usd('12000'), monthlyContribution: usd('1000'), interestBp: 240 } }), start());
    const first = result.base.months[0]!;
    // 12 000 × 2.4 % ÷ 12 = 24.00 interest, then +1 000 contribution.
    expect(first.cpf.toDecimalString()).toBe('13024.00');
    expect(first.surplus.toDecimalString()).toBe('2000.00');
    expect(first.income.toDecimalString()).toBe('5000.00');
    expect(first.netWorth.toDecimalString()).toBe(first.cash.plus(first.cpf).toDecimalString());
    expect(result.start.cpf.toDecimalString()).toBe('12000.00');
    expect(result.start.netWorth.toDecimalString()).toBe('13000.00');
    expect(result.base.final.cpf.toDecimalString()).toBe(result.base.months.at(-1)!.cpf.toDecimalString());
  });

  it('raises the contribution with income growth each year and stops it at retirement', () => {
    const result = project(plan({
      incomeGrowthBp: 1000, horizonYears: 3, retirementMonth: '2028-10',
      cpf: { startBalance: zero, monthlyContribution: usd('1000'), interestBp: 0 },
    }), start());
    const at = (m: string) => result.base.months.find((x) => x.month === m)!.cpf.toDecimalString();
    expect(at('2026-10')).toBe('1000.00');
    // Months 1–12 at 1 000, months 13–24 at 1 100 (2027-10 onward).
    expect(at('2027-09')).toBe('12000.00');
    expect(at('2027-10')).toBe('13100.00');
    // Retirement from 2028-10: that month would add 1 210, but it is retired, so the pot stops at 2028-09.
    expect(at('2028-09')).toBe('25200.00');
    expect(at('2028-10')).toBe('25200.00');
    expect(at('2029-09')).toBe('25200.00');
  });

  it('pays CPF-first events from the pot, leaving only the remainder to cash', () => {
    const result = project(plan({
      cpf: { startBalance: usd('4000'), monthlyContribution: zero, interestBp: 0 },
      events: [car({ payFromCpfFirst: true })],
    }), start({ cash: usd('10000') }));
    const m = result.base.months.find((x) => x.month === '2027-01')!;
    expect(m.events.toDecimalString()).toBe('-6000.00');
    expect(m.fromCpf.toDecimalString()).toBe('4000.00');
    expect(m.cpf.toDecimalString()).toBe('0.00');
    // Surplus = 5 000 − 3 000 − 6 000 + 4 000 from CPF = 0: cash gets only the remainder impact.
    expect(m.surplus.toDecimalString()).toBe('0.00');
    const short = result.base.milestones.filter((x) => x.kind === 'cpf-short');
    expect(short).toHaveLength(1);
    expect(short[0]!.month).toBe('2027-01');
  });

  it('does not flag a shortfall when the pot covers the event, and never draws on CPF for deficits', () => {
    const covered = project(plan({
      cpf: { startBalance: usd('9000'), monthlyContribution: zero, interestBp: 0 },
      events: [car({ payFromCpfFirst: true })],
    }), start());
    expect(covered.base.milestones.some((x) => x.kind === 'cpf-short')).toBe(false);
    expect(covered.base.months.find((x) => x.month === '2027-01')!.cpf.toDecimalString()).toBe('3000.00');
    // A deficit month with a CPF balance draws on cash (then debt), never on CPF.
    const deficit = project(plan({ cpf: { startBalance: usd('9000'), monthlyContribution: zero, interestBp: 0 } }), start({ monthlyIncome: usd('1000') }));
    expect(deficit.base.months[0]!.cpf.toDecimalString()).toBe('9000.00');
    expect(deficit.base.months[0]!.cash.toDecimalString()).toBe('0.00');
  });

  it('never counts CPF toward financial independence', () => {
    const rates = { withdrawalRateBp: 400 };
    // Investments alone are below the 900 000 target; a huge CPF balance must not change that.
    const huge = project(plan({ ...rates, cpf: { startBalance: usd('5000000'), monthlyContribution: zero, interestBp: 0 } }), start({ investments: usd('100000') }));
    expect(huge.base.milestones.some((m) => m.kind === 'financial-independence')).toBe(false);
    expect(huge.base.final.netWorth.isGreaterThan(usd('5000000'))).toBe(true);
    const enough = project(plan({ ...rates }), start({ investments: usd('1000000') }));
    expect(enough.base.milestones.some((m) => m.kind === 'financial-independence')).toBe(true);
  });
});
