import { describe, it, expect } from 'vitest';
import { calendarDate, compareCalendarDates, daysBetween } from '../../../domain/ledger/calendar-date';
import { InvalidDateError } from '../../../domain/ledger/errors';

describe('calendarDate — canonical ISO calendar date', () => {
  it('accepts a canonical YYYY-MM-DD date', () => {
    expect(calendarDate('2026-08-28')).toBe('2026-08-28');
  });

  it('preserves zero-padded single-digit month and day', () => {
    expect(calendarDate('2026-01-09')).toBe('2026-01-09');
  });

  it('accepts a leap-year February 29', () => {
    expect(calendarDate('2024-02-29')).toBe('2024-02-29');
  });

  it('rejects a non-leap-year February 29', () => {
    expect(() => calendarDate('2025-02-29')).toThrow(InvalidDateError);
  });

  it('rejects a day out of the month range', () => {
    expect(() => calendarDate('2026-02-30')).toThrow(InvalidDateError);
    expect(() => calendarDate('2026-04-31')).toThrow(InvalidDateError);
    expect(() => calendarDate('2026-13-01')).toThrow(InvalidDateError);
    expect(() => calendarDate('2026-00-10')).toThrow(InvalidDateError);
  });

  it('rejects non-ISO formats', () => {
    expect(() => calendarDate('28-08-2026')).toThrow(InvalidDateError);
    expect(() => calendarDate('2026/08/28')).toThrow(InvalidDateError);
    expect(() => calendarDate('2026-8-28')).toThrow(InvalidDateError);
    expect(() => calendarDate('20260828')).toThrow(InvalidDateError);
    expect(() => calendarDate('2026-08-28T00:00:00Z')).toThrow(InvalidDateError);
    expect(() => calendarDate('')).toThrow(InvalidDateError);
    expect(() => calendarDate('abc')).toThrow(InvalidDateError);
    // @ts-expect-error — a non-string is rejected, not coerced
    expect(() => calendarDate(20260828)).toThrow(InvalidDateError);
  });

  it('compares calendar dates lexicographically with no timezone', () => {
    expect(compareCalendarDates(calendarDate('2026-01-01'), calendarDate('2026-01-02'))).toBe(-1);
    expect(compareCalendarDates(calendarDate('2026-12-31'), calendarDate('2027-01-01'))).toBe(-1);
    expect(compareCalendarDates(calendarDate('2026-01-01'), calendarDate('2026-01-01'))).toBe(0);
    expect(compareCalendarDates(calendarDate('2026-02-01'), calendarDate('2026-01-01'))).toBe(1);
  });

  it('is a stable dating scheme that does not shift with UTC/local time', () => {
    // The date string is stored verbatim; no Date object or timezone is involved.
    const stored = calendarDate('2026-08-28');
    expect(stored.startsWith('2026-08-28')).toBe(true);
    expect(stored).toBe('2026-08-28');
  });
});
describe('daysBetween', () => {
  it('counts whole days across months, years and leap days', () => {
    expect(daysBetween(calendarDate('2026-05-01'), calendarDate('2026-05-04'))).toBe(3);
    expect(daysBetween(calendarDate('2026-05-04'), calendarDate('2026-05-01'))).toBe(-3);
    expect(daysBetween(calendarDate('2025-12-30'), calendarDate('2026-01-02'))).toBe(3);
    expect(daysBetween(calendarDate('2028-02-28'), calendarDate('2028-03-01'))).toBe(2);
    expect(daysBetween(calendarDate('2026-03-28'), calendarDate('2026-03-30'))).toBe(2);
  });
});
