import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { CurrencyMismatchError } from '../../../domain/money/errors';
import { month, type Month } from '../../../domain/budget/month';
import {
  createGoal,
  createGoalContribution,
  calculateGoal,
  calculateGoals,
  monthsRemaining,
  monthAfter,
} from '../../../domain/goals';
import {
  DuplicateGoalContributionError,
  GoalCurrencyMismatchError,
  InvalidGoalError,
  InvalidGoalContributionError,
  InvalidGoalMonthError,
} from '../../../domain/goals';
import type { CreateGoalInput, Goal, GoalContribution } from '../../../domain/goals';

const USD = 'USD';
const usd = (s: string): Money => Money.fromDecimalString(s, USD);
const eur = (s: string): Money => Money.fromDecimalString(s, 'EUR');

const goal = (over: Partial<CreateGoalInput> = {}): Goal =>
  createGoal({
    id: 'g1',
    name: 'Emergency Fund',
    target: usd('12000'),
    ...over,
  });

const contribution = (id: string, amount: string, goalId = 'g1', date = '2026-08-05'): GoalContribution =>
  createGoalContribution({ id, goalId, date, amount: usd(amount) });

const AUG: Month = month('2026-08');

describe('goal validation', () => {
  it('accepts a valid goal with and without a target month', () => {
    const g = goal({ targetMonth: '2027-12' });
    expect(String(g.targetMonth)).toBe('2027-12');
    expect(goal().targetMonth).toBeUndefined();
  });

  it('accepts a zero target', () => {
    expect(() => goal({ target: Money.zero(USD) })).not.toThrow();
  });

  it('rejects a negative target', () => {
    expect(() => goal({ target: usd('-1') })).toThrow(InvalidGoalError);
  });

  it('rejects empty id/name and invalid target months', () => {
    expect(() => goal({ id: '' })).toThrow(InvalidGoalError);
    expect(() => goal({ name: '' })).toThrow(InvalidGoalError);
    expect(() => goal({ targetMonth: '2026-13' })).toThrow(InvalidGoalMonthError);
    expect(() => goal({ targetMonth: '2026-1' })).toThrow(InvalidGoalMonthError);
    expect(() => goal({ targetMonth: '2026-08-01' })).toThrow(InvalidGoalMonthError);
    expect(() => goal({ targetMonth: 'not-a-month' })).toThrow(InvalidGoalMonthError);
  });

  it('carries currency on the target and validates contribution construction', () => {
    expect(goal({ target: eur('100') }).target.currency).toBe('EUR');
    expect(() => createGoalContribution({ id: 'c', goalId: 'g1', date: '2026-8-5', amount: usd('1') }))
      .toThrow(InvalidGoalContributionError);
    expect(() => createGoalContribution({ id: '', goalId: 'g1', date: '2026-08-05', amount: usd('1') }))
      .toThrow(InvalidGoalError);
    expect(() => createGoalContribution({ id: 'c', goalId: '', date: '2026-08-05', amount: usd('1') }))
      .toThrow(InvalidGoalContributionError);
  });
});

describe('goal progress', () => {
  it('derives zero progress for zero saved', () => {
    const r = calculateGoal(goal(), [], AUG).progress;
    expect(r.saved.minorUnits).toBe(0n);
    expect(r.remaining.minorUnits).toBe(1200000n);
    expect(r.overfunded.minorUnits).toBe(0n);
    expect(r.completionBps).toBe(0);
    expect(r.isComplete).toBe(false);
  });

  it('derives partial progress: 25% and 50%', () => {
    const q = calculateGoal(goal(), [contribution('c1', '3000')], AUG).progress;
    expect(q.completionBps).toBe(2500);
    const h = calculateGoal(goal(), [contribution('c1', '6000')], AUG).progress;
    expect(h.completionBps).toBe(5000);
    expect(h.remaining.minorUnits).toBe(600000n);
    expect(h.isComplete).toBe(false);
  });

  it('is complete exactly at target with zero remaining', () => {
    const r = calculateGoal(goal(), [contribution('c1', '12000')], AUG).progress;
    expect(r.isComplete).toBe(true);
    expect(r.remaining.minorUnits).toBe(0n);
    expect(r.completionBps).toBe(10000);
    expect(r.overfunded.minorUnits).toBe(0n);
  });

  it('does not cap overfunded goals: saved stays exact, remaining clamps to zero', () => {
    const r = calculateGoal(goal(), [contribution('c1', '12500')], AUG).progress;
    expect(r.saved.minorUnits).toBe(1250000n); // uncapped
    expect(r.remaining.minorUnits).toBe(0n);
    expect(r.overfunded.minorUnits).toBe(50000n);
    expect(r.completionBps).toBeGreaterThan(10000);
    expect(r.isComplete).toBe(true);
  });

  it('zero target is complete with 100% and no NaN', () => {
    const r = calculateGoal(goal({ target: Money.zero(USD) }), [], AUG).progress;
    expect(r.isComplete).toBe(true);
    expect(r.remaining.minorUnits).toBe(0n);
    expect(r.completionBps).toBe(10000);
  });

  it('negative contributions (withdrawals) reduce saved', () => {
    const r = calculateGoal(goal(), [contribution('c1', '4000'), contribution('c2', '-1500')], AUG).progress;
    expect(r.saved.minorUnits).toBe(250000n);
    expect(r.remaining.minorUnits).toBe(950000n);
  });
});

describe('completion rounding', () => {
  it('floors toward negative infinity for a negative saved amount', () => {
    // -4000 / 12000 = -33.33…% → floor is -3334 bp (truncation would give -3333).
    const r = calculateGoal(goal(), [contribution('c1', '-4000')], AUG).progress;
    expect(r.saved.minorUnits).toBe(-400000n);
    expect(r.completionBps).toBe(-3334);
    expect(r.isComplete).toBe(false);
    expect(r.remaining.minorUnits).toBe(1600000n);
    // An exact negative ratio needs no step down.
    expect(calculateGoal(goal(), [contribution('c1', '-3000')], AUG).progress.completionBps).toBe(-2500);
  });
});

describe('contributions', () => {
  it('sums one and many contributions exactly', () => {
    expect(calculateGoal(goal(), [contribution('c1', '2000')], AUG).progress.saved.minorUnits).toBe(200000n);
    const r = calculateGoal(
      goal(),
      [contribution('c1', '2000'), contribution('c2', '1500', 'g1', '2026-09-01'), contribution('c3', '500', 'g1', '2026-09-15')],
      AUG,
    ).progress;
    expect(r.saved.minorUnits).toBe(400000n);
  });

  it('rejects duplicate contribution ids (never double-counts)', () => {
    expect(() => calculateGoal(goal(), [contribution('c1', '100'), contribution('c1', '100')], AUG))
      .toThrow(DuplicateGoalContributionError);
  });

  it('ignores contributions belonging to other goals', () => {
    const r = calculateGoal(goal(), [contribution('c1', '500', 'other-goal')], AUG).progress;
    expect(r.saved.minorUnits).toBe(0n);
  });

  it('rejects a contribution currency that mismatches the goal target', () => {
    const g = goal({ target: eur('100') });
    const c = createGoalContribution({ id: 'c1', goalId: 'g1', date: '2026-08-01', amount: usd('10') });
    expect(() => calculateGoal(g, [c], AUG)).toThrow(GoalCurrencyMismatchError);
    // and the underlying Money ops still reject cross-currency arithmetic
    expect(() => eur('1').plus(usd('1'))).toThrow(CurrencyMismatchError);
  });

  it('recomputes after an edit/delete with no stored repair', () => {
    const g = goal();
    const before = calculateGoal(g, [contribution('c1', '2000'), contribution('c2', '1500')], AUG).progress;
    expect(before.saved.minorUnits).toBe(350000n);
    // edit c2 down
    const edited = [contribution('c1', '2000'), contribution('c2', '1000')];
    expect(calculateGoal(g, edited, AUG).progress.saved.minorUnits).toBe(300000n);
    // delete c2 entirely
    expect(calculateGoal(g, [contribution('c1', '2000')], AUG).progress.saved.minorUnits).toBe(200000n);
  });
});

describe('months-remaining rule', () => {
  it('excludes the current month and includes the target month', () => {
    expect(monthsRemaining(month('2026-08'), month('2026-12'))).toBe(4);
    expect(monthsRemaining(month('2026-08'), month('2026-09'))).toBe(1);
  });

  it('crosses year boundaries', () => {
    expect(monthsRemaining(month('2026-08'), month('2027-08'))).toBe(12);
    expect(monthsRemaining(month('2026-11'), month('2027-02'))).toBe(3);
    expect(monthsRemaining(month('2026-12'), month('2027-01'))).toBe(1);
  });

  it('returns 0 at or past the target month', () => {
    expect(monthsRemaining(month('2026-12'), month('2026-12'))).toBe(0);
    expect(monthsRemaining(month('2027-01'), month('2026-12'))).toBe(0);
  });

  it('steps months forward across the year boundary', () => {
    expect(String(monthAfter(month('2026-11'), 3))).toBe('2027-02');
    expect(String(monthAfter(month('2026-12'), 1))).toBe('2027-01');
  });
});

describe('target-date planning', () => {
  it('divides exactly when remaining divides evenly', () => {
    const g = goal({ targetMonth: '2026-12' });
    const p = calculateGoal(g, [contribution('c1', '3000')], AUG); // remaining 9000, 4 periods
    expect(p.planning.monthsRemaining).toBe(4);
    expect(p.planning.requiredMonthlyContribution?.minorUnits).toBe(225000n); // $2250.00 exact
    expect(p.planning.isOverdue).toBe(false);
  });

  it('rounds UP on remainder (ceiling) so the target is reached', () => {
    const g = goal({ target: usd('1000'), targetMonth: '2026-09' });
    const p = calculateGoal(g, [contribution('c1', '0.01')], AUG); // remaining 999.99, 1 period
    expect(p.planning.requiredMonthlyContribution?.toDecimalString()).toBe('999.99');
    // remaining 1000.00 over 3 periods → 333.34 (ceil of 333.33…)
    const g3 = goal({ target: usd('1000'), targetMonth: '2026-11' });
    expect(calculateGoal(g3, [], AUG).planning.requiredMonthlyContribution?.toDecimalString()).toBe('333.34');
  });

  it('a goal without a target month has no required contribution and no periods', () => {
    const p = calculateGoal(goal(), [], AUG);
    expect(p.planning.targetMonth).toBeUndefined();
    expect(p.planning.monthsRemaining).toBe(0);
    expect(p.planning.requiredMonthlyContribution).toBeUndefined();
    expect(p.planning.isOverdue).toBe(false);
    expect(p.progress.remaining.minorUnits).toBe(1200000n); // progress still works
  });

  it('a complete goal requires zero regardless of the deadline', () => {
    const g = goal({ targetMonth: '2026-12' });
    const p = calculateGoal(g, [contribution('c1', '12000')], AUG);
    expect(p.progress.isComplete).toBe(true);
    expect(p.planning.requiredMonthlyContribution?.minorUnits).toBe(0n);
    expect(p.planning.monthsRemaining).toBe(0);
  });

  it('an incomplete goal past its deadline is overdue with no required amount', () => {
    const g = goal({ targetMonth: '2026-07' });
    const p = calculateGoal(g, [contribution('c1', '3000')], AUG);
    expect(p.planning.isOverdue).toBe(true);
    expect(p.planning.monthsRemaining).toBe(0);
    expect(p.planning.requiredMonthlyContribution).toBeUndefined();
    expect(p.progress.remaining.minorUnits).toBe(900000n);
  });

  it('a deadline in the current month with work remaining is overdue (no full period)', () => {
    const g = goal({ targetMonth: '2026-08' });
    const p = calculateGoal(g, [contribution('c1', '3000')], AUG);
    expect(p.planning.isOverdue).toBe(true);
  });

  it('one period remaining requires the full remaining amount', () => {
    const g = goal({ targetMonth: '2026-09' });
    const p = calculateGoal(g, [contribution('c1', '3000')], AUG);
    expect(p.planning.monthsRemaining).toBe(1);
    expect(p.planning.requiredMonthlyContribution?.minorUnits).toBe(900000n);
  });
});

describe('multiple goals', () => {
  it('keeps calculations isolated and never leaks contributions', () => {
    const emergency = goal({ id: 'g-em', name: 'Emergency', target: usd('10000') });
    const vacation = createGoal({ id: 'g-vac', name: 'Vacation', target: usd('3000') });
    const results = calculateGoals(
      [emergency, vacation],
      [contribution('c1', '4000', 'g-em'), contribution('c2', '1000', 'g-vac'), contribution('c3', '999', 'g-other')],
      AUG,
    );
    expect(results.length).toBe(2);
    expect(results[0]!.progress.saved.minorUnits).toBe(400000n);
    expect(results[0]!.progress.remaining.minorUnits).toBe(600000n);
    expect(results[1]!.progress.saved.minorUnits).toBe(100000n);
    expect(results[1]!.progress.remaining.minorUnits).toBe(200000n);
  });

  it('supports reallocation via paired negative/positive contributions', () => {
    const a = goal({ id: 'g-a', target: usd('5000') });
    const b = goal({ id: 'g-b', target: usd('5000') });
    const results = calculateGoals(
      [a, b],
      [contribution('c1', '1000', 'g-a'), contribution('c2', '-500', 'g-a'), contribution('c3', '500', 'g-b')],
      AUG,
    );
    expect(results[0]!.progress.saved.minorUnits).toBe(50000n);
    expect(results[1]!.progress.saved.minorUnits).toBe(50000n);
  });
});

describe('goal engine invariants (property-style loops)', () => {
  it('saved = sum of signed contributions, always (no minor unit lost)', () => {
    const amounts = ['1000', '-250', '333.33', '0.01', '-0.01', '99999.99'];
    let expected = 0n;
    const cs = amounts.map((a, i) => {
      expected += usd(a).minorUnits;
      return contribution(`c${i}`, a);
    });
    const g = goal({ target: usd('200000') });
    expect(calculateGoal(g, cs, AUG).progress.saved.minorUnits).toBe(expected);
  });

  it('remaining + overfunded reconciles to target − saved clamped both ways', () => {
    const cases: Array<[string, string]> = [
      ['12000', '4000'], // under
      ['12000', '12000'], // exact
      ['12000', '15000'], // over
      ['0', '0'], // zero target
    ];
    for (const [target, savedStr] of cases) {
      const g = goal({ target: usd(target) });
      const r = calculateGoal(g, savedStr === '0' && target === '0' ? [] : [contribution('c', savedStr)], AUG).progress;
      const clamped = r.target.minorUnits - r.saved.minorUnits;
      if (clamped >= 0n) {
        expect(r.remaining.minorUnits).toBe(clamped);
        expect(r.overfunded.minorUnits).toBe(0n);
      } else {
        expect(r.overfunded.minorUnits).toBe(-clamped);
        expect(r.remaining.minorUnits).toBe(0n);
      }
      expect(r.isComplete).toBe(r.saved.minorUnits >= r.target.minorUnits);
    }
  });

  it('required monthly × periods always reaches the target (ceiling guarantee)', () => {
    for (const periods of [1, 2, 3, 4, 7, 12]) {
      const targetMonth = monthAfter(AUG, periods);
      const g = goal({ target: usd('1000.03'), targetMonth });
      const req = calculateGoal(g, [], AUG).planning.requiredMonthlyContribution!.minorUnits;
      expect(req * BigInt(periods)).toBeGreaterThanOrEqual(100003n);
      // And it never over-requires by a full period:
      expect(req * BigInt(periods) - 100003n).toBeLessThan(req);
    }
  });

  it('percentage is deterministic and never NaN/Infinity for zero targets', () => {
    const r = calculateGoal(goal({ target: Money.zero(USD) }), [contribution('c', '5')], AUG).progress;
    expect(Number.isFinite(r.completionBps)).toBe(true);
    expect(r.completionBps).toBe(10000);
  });
});

describe('acceptance scenario (Stage 3 brief §26)', () => {
  it('Emergency Fund $12,000 by 2027-08 with $4,000 saved', () => {
    const g = createGoal({ id: 'g-ef', name: 'Emergency Fund', target: usd('12000'), targetMonth: '2027-08' });
    const cs = [
      contribution('c1', '2000', 'g-ef', '2026-08-15'),
      contribution('c2', '1500', 'g-ef', '2026-09-01'),
      contribution('c3', '500', 'g-ef', '2026-10-01'),
    ];
    const { progress, planning } = calculateGoal(g, cs, month('2026-08'));
    expect(progress.saved.minorUnits).toBe(400000n); // exactly $4,000.00
    expect(progress.remaining.minorUnits).toBe(800000n); // exactly $8,000.00
    expect(progress.isComplete).toBe(false);
    expect(progress.completionBps).toBe(3333); // floor(4000/12000 × 10000)
    // Months remaining: Sep 2026 … Aug 2027 inclusive = 12 periods.
    expect(planning.monthsRemaining).toBe(12);
    expect(planning.requiredMonthlyContribution?.minorUnits).toBe(66667n); // ceil(800000/12)
    expect(planning.isOverdue).toBe(false);
  });
});
