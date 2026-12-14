/**
 * The phone Budget screen in the approved board's look (meridian-ds/board/Budget.dc.html): a hero card with
 * what is left to spend this month, then the categories as rows with a tinted letter, "spent of budget", what
 * is left and a bar with the month's pace mark. The owner chose to keep the app's extras on this page (month
 * switching, Ready to assign and covering overspending), so those sit in board patterns around it.
 */
import type { ReactElement } from 'react';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { Money } from '../../domain/money/money';
import { divideRoundHalfAway, ratioBasisPoints } from '../../domain/money/ratio';
import type { BudgetRow } from './query';
import { formatMoney, MoneyText } from '../../components/ui';
import { plainAmount } from '../overview/MobileHome';
import { billTint } from '../recurring/UpcomingBills';

export interface MonthPace {
  /** Day of the month (1-based) and the month's length; null for a month that isn't the current one. */
  readonly day: number;
  readonly days: number;
}

/** Where today falls in the selected month, or null when the selected month isn't this month. */
export function monthPace(selected: string, now: Date): MonthPace | null {
  const [year, month] = selected.split('-').map(Number) as [number, number];
  if (now.getFullYear() !== year || now.getMonth() + 1 !== month) return null;
  return { day: now.getDate(), days: new Date(year, month, 0).getDate() };
}

/** "About $60 a day for the rest of the month": what's left spread over the days left, today included. */
export function dailyAllowance(remaining: Money, pace: MonthPace): string | null {
  if (!remaining.isPositive()) return null;
  const daysLeft = pace.days - pace.day + 1;
  // Whole units per day, floored, in exact integer minor units (every supported currency has two decimals).
  const wholePerDay = remaining.minorUnits / BigInt(daysLeft) / 100n;
  if (wholePerDay < 1n) return null;
  const amount = formatMoney(Money.fromMinorUnits(wholePerDay * 100n, remaining.currency)).replace(/\.00$/, '');
  return `About ${amount} a day for the rest of the month`;
}

/** Share of a budget used, as a whole percent from 0 to 100. */
function usedPercent(spent: Money, available: Money): number {
  if (!available.isPositive()) return spent.isPositive() ? 100 : 0;
  const basisPoints = ratioBasisPoints(spent, available) ?? 0n;
  return Number(basisPoints < 0n ? 0n : basisPoints > 10_000n ? 100n : divideRoundHalfAway(basisPoints, 100n));
}

/** A category is ahead of pace when it has used more than 10 points more of its budget than of the month. */
export function aheadOfPace(row: BudgetRow, pace: MonthPace | null): boolean {
  if (pace === null || row.isOverspent || !row.available.isPositive()) return false;
  return usedPercent(row.spent, row.available) > Math.round((pace.day / pace.days) * 100) + 10;
}

export function BudgetHero({ rows, currency, monthName, pace }: {
  readonly rows: readonly BudgetRow[];
  readonly currency: string;
  readonly monthName: string;
  readonly pace: MonthPace | null;
}): ReactElement {
  const zero = Money.zero(currency);
  const available = rows.reduce((sum, row) => sum.plus(row.available), zero);
  const spent = rows.reduce((sum, row) => sum.plus(row.spent), zero);
  const remaining = rows.reduce((sum, row) => sum.plus(row.remaining), zero);
  const over = remaining.isNegative();
  const percent = usedPercent(spent, available);
  const allowance = pace === null ? null : dailyAllowance(remaining, pace);
  return (
    <section className="m-card m-card--hero phone-budget__hero" aria-label={`Left to spend in ${monthName}`} data-testid="budget-summary">
      <span className="phone-budget__hero-label">{over ? `Over budget in ${monthName}` : `Left to spend in ${monthName}`}</span>
      <span className="phone-budget__figure">
        <span className="phone-budget__currency">{currency}</span>
        <span className={over ? 'phone-budget__amount phone-budget__amount--over' : 'phone-budget__amount'} data-testid="budget-left">{plainAmount(remaining)}</span>
      </span>
      <span className="phone-budget__bar" role="img" aria-label={`${percent}% of budget used`}>
        <span className={over ? 'phone-budget__bar-fill phone-budget__bar-fill--over' : 'phone-budget__bar-fill'} style={{ width: `${percent}%` }} />
      </span>
      <span className="phone-budget__hero-meta">
        <span>{spent.isNegative() ? <>Refunded <MoneyText value={spent.abs()} />, budget {plainAmount(available)}</> : <><MoneyText value={spent.abs()} /> spent of {plainAmount(available)}</>}</span>
        {pace !== null && <span>Day {pace.day} of {pace.days}</span>}
      </span>
      {allowance !== null && (
        <span className="phone-budget__allowance"><CalendarDays size={16} aria-hidden={true} />{allowance}</span>
      )}
    </section>
  );
}

/** One category row: a tinted letter, the name, "spent of budget", what's left or over, and its bar. */
export function PhoneCategoryRow({ row, pace, onOpen }: {
  readonly row: BudgetRow;
  readonly pace: MonthPace | null;
  readonly onOpen: () => void;
}): ReactElement {
  const unset = row.assignment === undefined && row.available.isZero() && row.spent.isZero();
  const percent = usedPercent(row.spent, row.available);
  const ahead = aheadOfPace(row, pace);
  const label = unset
    ? `${row.name} No budget yet`
    : `${row.name} ${formatMoney(row.remaining.abs())} ${row.isOverspent ? 'over' : 'left'}${row.available.isPositive() ? ` of ${formatMoney(row.available)}` : ''}`;
  return (
    <li className="phone-budget__item">
      <button type="button" className="phone-budget__row m-press" aria-haspopup="dialog" aria-label={label} onClick={onOpen}>
        <span className="phone-budget__row-head">
          <span className={`phone-budget__initial m-tint--${billTint(row.name)}`} aria-hidden={true}>{row.name.slice(0, 1).toUpperCase()}</span>
          <span className="phone-budget__row-text">
            <span className="phone-budget__row-name">{row.name}{row.archived && <span className="phone-budget__archived"> · archived</span>}</span>
            <span className="phone-budget__row-sub">
              {unset ? 'No budget yet' : <>{row.spent.isNegative() && 'Refunded '}<MoneyText value={row.spent.abs()} /> of {plainAmount(row.available)}</>}
              {row.carryIn.isNegative() && ' · carried deficit'}
            </span>
          </span>
          {!unset && (
            <span className="phone-budget__row-left">
              <span className={row.isOverspent ? 'phone-budget__row-amount phone-budget__row-amount--over' : 'phone-budget__row-amount'}>{plainAmount(row.remaining)}</span>
              <span className={ahead ? 'phone-budget__row-state phone-budget__row-state--ahead' : row.isOverspent ? 'phone-budget__row-state phone-budget__row-state--over' : 'phone-budget__row-state'}>
                {row.isOverspent ? 'over' : ahead ? 'Ahead of pace' : 'left'}
              </span>
            </span>
          )}
          <ChevronRight size={18} aria-hidden={true} className="phone-budget__chevron" />
        </span>
        {!unset && (
          <span className="phone-budget__row-bar" aria-hidden={true} data-state={row.isOverspent ? 'over' : ahead ? 'ahead' : 'ok'}>
            <span className="phone-budget__row-fill" style={{ width: `${Math.max(2, percent)}%` }} />
            {pace !== null && <span className="phone-budget__pace" style={{ left: `${Math.round((pace.day / pace.days) * 100)}%` }} />}
          </span>
        )}
      </button>
    </li>
  );
}
