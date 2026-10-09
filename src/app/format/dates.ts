/**
 * Human labels for the ledger's calendar values.
 *
 * Dates (`YYYY-MM-DD`) and months (`YYYY-MM`) are timezone-free strings in the
 * domain, so these helpers format them by slicing the string — never through a
 * `Date`, which could shift a day across a UTC/local boundary. Anything that is
 * not in the expected shape is returned unchanged rather than guessed at.
 */

const MONTH_NAMES: readonly string[] = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

function monthName(index: string): string | undefined {
  return MONTH_NAMES[Number(index) - 1];
}

/** `2026-09` → "September 2026". */
export function formatMonth(value: string): string {
  const match = MONTH_RE.exec(value);
  const name = match === null ? undefined : monthName(match[2]!);
  return match === null || name === undefined ? value : `${name} ${match[1]!}`;
}

/** `2026-09` → "Sep 2026". */
export function formatShortMonth(value: string): string {
  const match = MONTH_RE.exec(value);
  const name = match === null ? undefined : monthName(match[2]!);
  return match === null || name === undefined ? value : `${name.slice(0, 3)} ${match[1]!}`;
}

/** `2026-09-02` → "Sep 2, 2026". */
export function formatDate(value: string): string {
  const match = DATE_RE.exec(value);
  const name = match === null ? undefined : monthName(match[2]!);
  return match === null || name === undefined ? value : `${name.slice(0, 3)} ${Number(match[3]!)}, ${match[1]!}`;
}
