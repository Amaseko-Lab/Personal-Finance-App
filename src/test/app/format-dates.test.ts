import { describe, expect, it } from 'vitest';
import { formatDate, formatMonth, formatShortMonth } from '../../app/format/dates';
import { accountTypeLabel } from '../../app/format/account-types';

describe('human date labels', () => {
  it('formats calendar dates without a timezone shift', () => {
    expect(formatDate('2026-09-02')).toBe('Sep 2, 2026');
    expect(formatDate('2026-01-31')).toBe('Jan 31, 2026');
    expect(formatDate('2026-12-01')).toBe('Dec 1, 2026');
  });

  it('formats months long and short', () => {
    expect(formatMonth('2026-09')).toBe('September 2026');
    expect(formatShortMonth('2026-09')).toBe('Sep 2026');
  });

  it('returns anything not in the expected shape unchanged', () => {
    expect(formatDate('2026-13-01')).toBe('2026-13-01');
    expect(formatDate('not a date')).toBe('not a date');
    expect(formatMonth('2026-09-30')).toBe('2026-09-30');
    expect(formatShortMonth('2026-00')).toBe('2026-00');
  });
});

describe('account type labels', () => {
  it('maps every stored type to a human label', () => {
    expect(accountTypeLabel('checking')).toBe('Checking');
    expect(accountTypeLabel('credit')).toBe('Credit card');
    expect(accountTypeLabel('liability')).toBe('Loan or other debt');
  });
});
