import { InvalidMonthError } from './errors';
import { calendarDate, type CalendarDate } from '../ledger/calendar-date';

/**
 * A canonical budget month, `YYYY-MM`.
 *
 * Budgets operate on calendar months. A month must be represented deterministically
 * and must be timezone-independent — we never use a timezone-sensitive `Date`
 * object. The fixed-width, zero-padded `YYYY-MM` form compares correctly by plain
 * string lexicographic ordering (like the ledger's `CalendarDate`), so no timezone
 * and no Date arithmetic is involved.
 *
 * The brand (a unique symbol) keeps a raw string from being silently treated as a
 * month; every month must pass through {@link month} (or a factory that calls it).
 */
export type Month = string & { readonly [MONTH]: true };

declare const MONTH: unique symbol;

/** Matches the exact `YYYY-MM` shape — nothing else (no timestamps, no `-DD`, no dates). */
const MONTH_RE = /^(\d{4})-(\d{2})$/;

/**
 * Validates that `input` is a real month in canonical `YYYY-MM` form and returns it
 * branded as a {@link Month}. Rejects non-ISO forms, fake values like `2026-00` or
 * `2026-13`, single-digit months (`2026-1`), leading whitespace, timestamps, and
 * anything that is not a genuine `YYYY-MM`. Throws {@link InvalidMonthError}.
 */
export function month(input: string): Month {
  if (typeof input !== 'string') {
    throw new InvalidMonthError('a budget month must be a string in YYYY-MM form');
  }
  const match = MONTH_RE.exec(input);
  if (match === null) {
    throw new InvalidMonthError(`invalid budget month '${input}' (expected YYYY-MM)`);
  }
  const monthIndex = Number(match[2]);
  if (monthIndex < 1 || monthIndex > 12) {
    throw new InvalidMonthError(`invalid budget month '${input}' (month out of range)`);
  }
  return input as Month;
}

/**
 * Orders two months (`-1 | 0 | 1`). ISO `YYYY-MM` strings are lexicographically
 * ordered, so this is pure string comparison with no timezone.
 */
export function compareMonths(a: Month, b: Month): -1 | 0 | 1 {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** True when `a` is strictly before `b`. */
export function isMonthBefore(a: Month, b: Month): boolean {
  return a < b;
}

/** The month immediately after `m` (e.g. `2026-12` → `2027-01`). Pure arithmetic, no timezone. */
export function nextMonth(m: Month): Month {
  const year = Number(m.slice(0, 4));
  const monthIndex = Number(m.slice(5, 7));
  if (monthIndex === 12) {
    return `${year + 1}-01` as Month;
  }
  return `${year}-${pad2(monthIndex + 1)}` as Month;
}

/** The month immediately before `m` (e.g. `2026-01` → `2025-12`). Pure arithmetic, no timezone. */
export function previousMonth(m: Month): Month {
  const year = Number(m.slice(0, 4));
  const monthIndex = Number(m.slice(5, 7));
  if (monthIndex === 1) {
    return `${year - 1}-12` as Month;
  }
  return `${year}-${pad2(monthIndex - 1)}` as Month;
}

/** Steps `m` forward (positive) or backward (negative) by `delta` months. */
export function shiftMonth(m: Month, delta: number): Month {
  let result = m;
  if (delta >= 0) {
    for (let i = 0; i < delta; i++) result = nextMonth(result);
  } else {
    for (let i = 0; i < -delta; i++) result = previousMonth(result);
  }
  return result;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * The first calendar day of `m` (`YYYY-MM-01`), returned as a timezone-free
 * {@link CalendarDate} (the ledger's date model). Because `m` is already a
 * validated `YYYY-MM` month, the first day always exists. This is the bridge
 * between month-granular budgets (rollover/carry chains) and day-granular
 * ledger history (as-of net worth), both of which stay on calendar dates.
 */
export function monthStartDate(m: Month): CalendarDate {
  return calendarDate(`${m}-01`);
}

/**
 * The last calendar day of `m`, e.g. `2026-02` → `2026-02-28` and `2028-02` →
 * `2028-02-29`. Uses the same timezone-free, UTC days-in-month rule as the
 * ledger's `calendar-date` module (`Date.UTC(year, month, 0)` gives the last
 * day of the named month), so leap years are handled exactly with no timezone.
 */
export function monthEndDate(m: Month): CalendarDate {
  const year = Number(m.slice(0, 4));
  const monthIndex = Number(m.slice(5, 7));
  const daysInMonth = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  return calendarDate(`${m}-${pad2(daysInMonth)}`);
}
