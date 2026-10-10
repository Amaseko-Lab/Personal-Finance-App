import { InvalidDateError } from './errors';

/**
 * A canonical calendar date, `YYYY-MM-DD`.
 *
 * Financial transaction dates are **calendar dates, not timestamps** — a bank
 * transaction such as `2026-08-28` must not become a different date because of
 * a UTC/local conversion. We therefore carry dates as a validated ISO
 * `YYYY-MM-DD` string and never attach a timezone. Because the format is
 * zero-padded and fixed-width, two dates compare correctly by plain string
 * lexicographic ordering — no Date object and no timezone is involved.
 *
 * The brand (a unique symbol) keeps a raw string from being silently treated as
 * a date; every date must pass through {@link calendarDate} (or the
 * transaction/account factories that call it).
 */
declare const CALENDAR_DATE: unique symbol;
export type CalendarDate = string & { readonly [CALENDAR_DATE]: true };

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Validates that `input` is a real calendar date in canonical `YYYY-MM-DD` form
 * and returns it branded as a {@link CalendarDate}. Rejects non-ISO forms,
 * fake values like `2026-02-30`, and anything that is not a genuine date.
 * Throws {@link InvalidDateError} on failure.
 */
export function calendarDate(input: string): CalendarDate {
  if (typeof input !== 'string') {
    throw new InvalidDateError('a calendar date must be a string in YYYY-MM-DD form');
  }
  const match = ISO_DATE_RE.exec(input);
  if (match === null) {
    throw new InvalidDateError(`invalid calendar date '${input}' (expected YYYY-MM-DD)`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) {
    throw new InvalidDateError(`invalid calendar date '${input}' (month out of range)`);
  }
  // Days-in-month computed in UTC (month is 1-12; month-0 gives the *last day*
  // of the named month). Timezone-independent and leap-year-correct.
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) {
    throw new InvalidDateError(`invalid calendar date '${input}' (day out of range)`);
  }
  return input as CalendarDate;
}

/**
 * Orders two calendar dates (`-1 | 0 | 1`). ISO `YYYY-MM-DD` strings are
 * lexicographically ordered, so this is pure string comparison with no timezone.
 */
export function compareCalendarDates(a: CalendarDate, b: CalendarDate): -1 | 0 | 1 {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
/**
 * Whole days from `a` to `b` (negative when `b` is earlier). Both dates are
 * read as UTC midnights, so no timezone or daylight-saving shift is involved.
 */
export function daysBetween(a: CalendarDate, b: CalendarDate): number {
  const utc = (date: CalendarDate): number => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}
