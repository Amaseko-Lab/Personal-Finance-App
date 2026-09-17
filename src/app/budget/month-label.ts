import type { Month } from '../../domain/budget/month';

const MONTH_NAMES: readonly string[] = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Timezone-free `YYYY-MM` → "February 2026" (no Date, deterministic). */
export function formatMonthLabel(value: Month): string {
  const year = value.slice(0, 4);
  const monthIndex = Number(value.slice(5, 7)) - 1;
  const name = MONTH_NAMES[monthIndex] ?? value;
  return `${name} ${year}`;
}