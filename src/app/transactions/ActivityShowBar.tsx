/**
 * Phone Activity's month pill and "Show" chips (Meridian phone redesign, Activity screen).
 *
 * The month is a whole-month date range on the same query the filters use, so the
 * URL, the filters sheet and this bar always agree. With no month picked the pill
 * reads "All months"; a tap picks the current month. The chips are All, Pending
 * and Needs review (rows with no category), each with how many rows it would show
 * under the other filters.
 */

import { useMemo, type ReactElement } from 'react';
import { CalendarDays } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { MonthNav } from '../../components/ui/MonthNav';
import { month, monthEndDate, monthStartDate, nextMonth, previousMonth, type Month } from '../../domain/budget/month';
import type { Account } from '../../domain/ledger/account';
import type { Transaction } from '../../domain/ledger/transaction';
import { queryTransactions, UNCATEGORIZED_FILTER, type TransactionQuery } from './query';
import './ActivityShowBar.css';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

/** The month a query's date range covers exactly, or undefined when it is not one whole month. */
export function wholeMonthOf(query: Pick<TransactionQuery, 'fromDate' | 'toDate'>): Month | undefined {
  if (query.fromDate === '' || !/^\d{4}-\d{2}-01$/.test(query.fromDate)) return undefined;
  const m = month(query.fromDate.slice(0, 7));
  return String(monthEndDate(m)) === query.toDate ? m : undefined;
}

/** "December 2026". */
export function monthLabel(m: Month): string {
  return `${MONTH_NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
}

/** The query patch that shows one whole month. */
export function monthRange(m: Month): Pick<TransactionQuery, 'fromDate' | 'toDate'> {
  return { fromDate: String(monthStartDate(m)), toDate: String(monthEndDate(m)) };
}

export type ShowChoice = 'all' | 'pending' | 'review';

/** Which chip the query matches, or undefined when status or category is set some other way. */
export function showChoiceOf(query: TransactionQuery): ShowChoice | undefined {
  const category = query.categoryId ?? '';
  if (query.status === '' && category === '') return 'all';
  if (query.status === 'pending' && category === '') return 'pending';
  if (query.status === '' && category === UNCATEGORIZED_FILTER) return 'review';
  return undefined;
}

const SHOW_PATCH: Readonly<Record<ShowChoice, Partial<TransactionQuery>>> = {
  all: { status: '', categoryId: '' },
  pending: { status: 'pending', categoryId: '' },
  review: { status: '', categoryId: UNCATEGORIZED_FILTER },
};

const SHOW_LABEL: Readonly<Record<ShowChoice, string>> = { all: 'All', pending: 'Pending', review: 'Needs review' };

export interface ActivityShowBarProps {
  readonly transactions: readonly Transaction[];
  readonly accounts: readonly Account[];
  readonly query: TransactionQuery;
  readonly patchQuery: (patch: Partial<TransactionQuery>) => void;
  /** Today, for "All months" → this month. */
  readonly today: Date;
}

export function ActivityShowBar({ transactions, accounts, query, patchQuery, today }: ActivityShowBarProps): ReactElement {
  const selected = wholeMonthOf(query);
  const choice = showChoiceOf(query);
  const counts = useMemo(() => {
    const count = (c: ShowChoice): number =>
      queryTransactions(transactions, accounts, { ...query, ...SHOW_PATCH[c], page: 1 }).total;
    return { all: count('all'), pending: count('pending'), review: count('review') };
  }, [transactions, accounts, query]);

  const current = month(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`);
  const pick = (m: Month): void => patchQuery(monthRange(m));

  return (
    <div className="activity-show">
      {selected === undefined ? (
        <Button className="activity-show__all-months" onClick={() => pick(current)}>
          <CalendarDays size={18} aria-hidden="true" />
          All months
        </Button>
      ) : (
        <MonthNav
          id="activity-month"
          label="Activity month"
          value={selected}
          display={monthLabel(selected)}
          onPrevious={() => pick(previousMonth(selected))}
          onNext={() => pick(nextMonth(selected))}
          onSelect={pick}
          onCurrent={() => pick(current)}
        />
      )}
      <div className="activity-show__chips" role="group" aria-label="Show">
        {(['all', 'pending', 'review'] as const).map((c) => (
          <button
            key={c}
            type="button"
            className="activity-show__chip"
            aria-pressed={choice === c}
            onClick={() => patchQuery(SHOW_PATCH[c])}
          >
            {SHOW_LABEL[c]}
            <span className="activity-show__count num">{counts[c]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
