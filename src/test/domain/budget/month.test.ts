import { describe, it, expect } from 'vitest';
import {
  month,
  compareMonths,
  isMonthBefore,
  nextMonth,
  previousMonth,
  shiftMonth,
} from '../../../domain/budget/month';
import { InvalidMonthError } from '../../../domain/budget/errors';

describe('BudgetMonth — canonical YYYY-MM representation & validation', () => {
  it('accepts valid calendar months', () => {
    expect(month('2026-01')).toBe('2026-01');
    expect(month('2026-12')).toBe('2026-12');
    expect(month('2026-09')).toBe('2026-09');
    const m = month('2026-02');
    // The branded Month is a plain, timezone-free string you can stringify/compare.
    expect(typeof m).toBe('string');
  });

  it('rejects month 00 and 13', () => {
    expect(() => month('2026-00')).toThrow(InvalidMonthError);
    expect(() => month('2026-13')).toThrow(InvalidMonthError);
  });

  it('rejects single-digit months and non-zero-padded years', () => {
    expect(() => month('2026-1')).toThrow(InvalidMonthError);
    expect(() => month('26-01')).toThrow(InvalidMonthError);
  });

  it('rejects malformed strings, timestamps, empty and non-strings', () => {
    expect(() => month('')).toThrow(InvalidMonthError);
    expect(() => month('202601')).toThrow(InvalidMonthError);
    expect(() => month('2026-01-01')).toThrow(InvalidMonthError); // a date, not a month
    expect(() => month('2026-01 ')).toThrow(InvalidMonthError);
    expect(() => month(' 2026-01')).toThrow(InvalidMonthError);
    expect(() => month('2026-XX')).toThrow(InvalidMonthError);
    expect(() => month('not-a-month')).toThrow(InvalidMonthError);
    expect(() => month(new Date().toISOString())).toThrow(InvalidMonthError);
    expect(() => month('2026/01')).toThrow(InvalidMonthError);
    expect(() => month('2026-3')).toThrow(InvalidMonthError);
  });

  it('rejects a non-string input (timestamp numbers / dates)', () => {
    expect(() => month(202601 as unknown as string)).toThrow(InvalidMonthError);
  });

  it('total significant ordering: compareMonths and isMonthBefore are pure string ordering', () => {
    const jan = month('2025-12');
    const feb = month('2026-01');
    const same = month('2026-01');
    expect(compareMonths(jan, feb)).toBe(-1);
    expect(compareMonths(feb, jan)).toBe(1);
    expect(compareMonths(feb, same)).toBe(0);
    expect(compareMonths(same, feb)).toBe(0);
    expect(isMonthBefore(jan, feb)).toBe(true);
    expect(isMonthBefore(feb, jan)).toBe(false);
    // Year boundary.
    expect(isMonthBefore(month('2026-12'), month('2027-01'))).toBe(true);
  });
});

describe('BudgetMonth — month arithmetic helpers', () => {
  it('nextMonth rolls over the year boundary', () => {
    expect(nextMonth(month('2026-01'))).toBe('2026-02');
    expect(nextMonth(month('2026-12'))).toBe('2027-01');
    expect(nextMonth(month('2026-02'))).toBe('2026-03');
  });

  it('previousMonth rolls back the year boundary', () => {
    expect(previousMonth(month('2026-01'))).toBe('2025-12');
    expect(previousMonth(month('2026-12'))).toBe('2026-11');
    expect(previousMonth(month('2026-03'))).toBe('2026-02');
  });

  it('next and previous are mutual inverses', () => {
    const m = month('2026-06');
    expect(previousMonth(nextMonth(m))).toBe('2026-06');
    expect(nextMonth(previousMonth(m))).toBe('2026-06');
  });

  it('shiftMonth steps forward and backward deterministically', () => {
    expect(shiftMonth(month('2026-01'), 1)).toBe('2026-02');
    expect(shiftMonth(month('2026-01'), 13)).toBe('2027-02');
    expect(shiftMonth(month('2026-01'), -1)).toBe('2025-12');
    expect(shiftMonth(month('2026-01'), 0)).toBe('2026-01');
  });
});