import { describe, expect, it } from 'vitest';
import { aheadOfPace, dailyAllowance, monthPace } from '../../app/budget/PhoneBudget';
import { Money } from '../../domain/money/money';
import type { BudgetRow } from '../../app/budget/query';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');

describe('phone Budget helpers (approved board: Budget.dc.html)', () => {
  it('knows where today falls in the current month only', () => {
    expect(monthPace('2026-12', new Date(2026, 11, 6))).toEqual({ day: 6, days: 31 });
    expect(monthPace('2026-11', new Date(2026, 11, 6))).toBeNull();
  });

  it('spreads what is left over the days left, today included', () => {
    expect(dailyAllowance(usd('1513.70'), { day: 6, days: 31 })).toBe('About $58 a day for the rest of the month');
    expect(dailyAllowance(usd('0.00'), { day: 6, days: 31 })).toBeNull();
    expect(dailyAllowance(usd('-5.00'), { day: 6, days: 31 })).toBeNull();
    // Exact integer arithmetic: a very large amount never rounds up past what is left.
    expect(dailyAllowance(usd('9007199254740991.99'), { day: 31, days: 31 })).toBe('About $9,007,199,254,740,991 a day for the rest of the month');
  });

  it('flags a category more than ten points ahead of the month', () => {
    const row = (spent: string, available: string): BudgetRow => ({
      spent: usd(spent), available: usd(available), isOverspent: false,
    } as unknown as BudgetRow);
    const pace = { day: 6, days: 31 };
    expect(aheadOfPace(row('60.00', '100.00'), pace)).toBe(true);
    expect(aheadOfPace(row('25.00', '100.00'), pace)).toBe(false);
    expect(aheadOfPace(row('60.00', '100.00'), null)).toBe(false);
  });
});
