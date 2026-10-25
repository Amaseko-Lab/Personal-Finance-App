import type { Month } from '../../domain/budget/month';
import type { Money } from '../../domain/money';

/** Calendar days include today; show the smallest exact share of the remainder. */
export function dailyAllowance(selected: Month, remaining: Money, today: Date): { days: number; amount: Money } | null {
  const current = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  if (selected !== current || !remaining.isPositive()) return null;
  const days = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() - today.getDate() + 1;
  const amount = remaining.allocateEqually(days).reduce((smallest, part) => part.isLessThan(smallest) ? part : smallest);
  return { days, amount };
}
