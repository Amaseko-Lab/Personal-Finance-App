/**
 * Day headings for the phone Activity list. Dates are `YYYY-MM-DD` strings and
 * stay strings: "today" is the caller's local calendar date, so comparing
 * strings never shifts a day across a timezone.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

const pad = (n: number): string => String(n).padStart(2, '0');

/** The local calendar date of `now` as `YYYY-MM-DD`. */
export function localIsoDate(now: Date): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The calendar day before `iso`, as `YYYY-MM-DD` (UTC arithmetic: no DST edge). */
function previousDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  return `${prev.getUTCFullYear()}-${pad(prev.getUTCMonth() + 1)}-${pad(prev.getUTCDate())}`;
}

/** "Today", "Yesterday", else "Thursday 12 November" (with the year when it is not `today`'s year). */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today';
  if (date === previousDay(today)) return 'Yesterday';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return date;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const month = MONTHS[m - 1];
  if (weekday === undefined || month === undefined) return date;
  return `${weekday} ${d} ${month}${match[1] === today.slice(0, 4) ? '' : ` ${y}`}`;
}

export interface DayGroup<T> {
  readonly date: string;
  readonly label: string;
  readonly items: readonly T[];
}

/** Group consecutive items that share a date (the list is already date-sorted). */
export function groupByDay<T>(items: readonly T[], dateOf: (item: T) => string, today: string): DayGroup<T>[] {
  const groups: { date: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const date = dateOf(item);
    const last = groups[groups.length - 1];
    if (last !== undefined && last.date === date) last.items.push(item);
    else groups.push({ date, label: dayLabel(date, today), items: [item] });
  }
  return groups;
}
