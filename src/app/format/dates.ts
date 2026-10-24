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

/**
 * The line under a month page's title: where the selected `YYYY-MM` month
 * stands relative to `now` (local time). `recorded` says whether a future
 * month already has activity, so it never claims "Nothing recorded yet" wrongly.
 */
export function monthStatusLine(selected: string, now: Date, recorded: boolean): string {
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (selected < current) return 'A closed month. Figures are final.';
  if (selected > current) {
    return recorded ? 'A future month. You can still plan it.' : 'Nothing recorded yet. You can still plan this month.';
  }
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate();
  if (daysLeft === 0) return 'The last day of the month.';
  return `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left in the month.`;
}

/** `2026-09-02` → "Sep 2, 2026". */
export function formatDate(value: string): string {
  const match = DATE_RE.exec(value);
  const name = match === null ? undefined : monthName(match[2]!);
  return match === null || name === undefined ? value : `${name.slice(0, 3)} ${Number(match[3]!)}, ${match[1]!}`;
}
