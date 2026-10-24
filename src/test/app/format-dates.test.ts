import { describe, expect, it } from 'vitest';
import { formatDate, formatMonth, formatShortMonth, monthStatusLine } from '../../app/format/dates';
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

describe('month status line', () => {
  const oct17 = new Date(2026, 9, 17, 12);

  it('counts the days left in the current month', () => {
    expect(monthStatusLine('2026-10', oct17, true)).toBe('14 days left in the month.');
    expect(monthStatusLine('2026-10', new Date(2026, 9, 30, 12), true)).toBe('1 day left in the month.');
    expect(monthStatusLine('2026-10', new Date(2026, 9, 31, 12), true)).toBe('The last day of the month.');
    expect(monthStatusLine('2028-02', new Date(2028, 1, 1, 12), false)).toBe('28 days left in the month.');
  });

  it('calls earlier months closed', () => {
    expect(monthStatusLine('2026-09', oct17, true)).toBe('A closed month. Figures are final.');
    expect(monthStatusLine('2025-12', oct17, false)).toBe('A closed month. Figures are final.');
  });

  it('says nothing is recorded in a future month only when that is true', () => {
    expect(monthStatusLine('2026-11', oct17, false)).toBe('Nothing recorded yet. You can still plan this month.');
    expect(monthStatusLine('2027-01', oct17, true)).toBe('A future month. You can still plan it.');
  });
});

describe('account type labels', () => {
  it('maps every stored type to a human label', () => {
    expect(accountTypeLabel('checking')).toBe('Checking');
    expect(accountTypeLabel('credit')).toBe('Credit card');
    expect(accountTypeLabel('liability')).toBe('Loan or other debt');
  });
});
