/**
 * Phone Activity's month row and "Quick sort and show" chips (board: Activity.dc.html).
 *
 * The month is a whole-month date range on the same query the filters use, so the
 * URL, the filters sheet and this bar always agree. With no month picked the pill
 * reads "All months"; a tap picks the current month. The first chip steps the sort
 * (Newest, Largest, Smallest); then All, Money in, Money out, Pending and Needs
 * review (rows with no category), the last two with how many rows they would show.
 */

import type { ReactElement, ReactNode } from 'react';
import { ArrowDownUp, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { MonthPicker } from '../../components/ui/MonthNav';
import { SORT_LABEL } from './ActivityFilterSheet';
import { month, monthEndDate, monthStartDate, nextMonth, previousMonth, type Month } from '../../domain/budget/month';
import { type TransactionQueryResult, type TransactionSort, UNCATEGORIZED_FILTER, type TransactionQuery } from './query';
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

export type ShowChoice = 'all' | 'in' | 'out' | 'pending' | 'review';

/** Which chip the query matches, or undefined when status, category or direction is set some other way. */
export function showChoiceOf(query: TransactionQuery): ShowChoice | undefined {
  const category = query.categoryId ?? '';
  const direction = query.direction;
  if (query.status === '' && category === '') return direction === 'all' ? 'all' : direction;
  if (direction !== 'all') return undefined;
  if (query.status === 'pending' && category === '') return 'pending';
  if (query.status === '' && category === UNCATEGORIZED_FILTER) return 'review';
  return undefined;
}

const SHOW_PATCH: Readonly<Record<ShowChoice, Partial<TransactionQuery>>> = {
  all: { status: '', categoryId: '', direction: 'all' },
  in: { status: '', categoryId: '', direction: 'in' },
  out: { status: '', categoryId: '', direction: 'out' },
  pending: { status: 'pending', categoryId: '', direction: 'all' },
  review: { status: '', categoryId: UNCATEGORIZED_FILTER, direction: 'all' },
};

const SHOW_LABEL: Readonly<Record<ShowChoice, string>> = {
  all: 'All', in: 'Money in', out: 'Money out', pending: 'Pending', review: 'Needs review',
};

/** The quick sort chip steps through these, as on the board. */
const QUICK_SORTS: readonly TransactionSort[] = ['newest', 'largest', 'smallest'];

export function nextQuickSort(sort: TransactionSort | undefined): TransactionSort {
  const at = QUICK_SORTS.indexOf(sort ?? 'newest');
  return at < 0 ? 'newest' : QUICK_SORTS[(at + 1) % QUICK_SORTS.length]!;
}

export interface ActivityShowBarProps {
  readonly counts: TransactionQueryResult['counts'];
  readonly query: TransactionQuery;
  readonly patchQuery: (patch: Partial<TransactionQuery>) => void;
  /** Today, for "All months" → this month, and the newest month the arrows reach. */
  readonly today: Date;
  /** Select / Done, at the end of the chip row. */
  readonly trailing?: ReactNode;
}

export function ActivityShowBar({ counts, query, patchQuery, today, trailing }: ActivityShowBarProps): ReactElement {
  const selected = wholeMonthOf(query);
  const choice = showChoiceOf(query);
  const sort = query.sort ?? 'newest';

  const current = month(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`);
  const pick = (m: Month): void => patchQuery(monthRange(m));
  const atNewest = selected !== undefined && selected >= current;

  const countOf = (c: ShowChoice): number => (c === 'pending' ? counts.pending : c === 'review' ? counts.review : 0);

  return (
    <div className="activity-show">
      <div className="activity-show__month">
        {selected === undefined ? (
          <button type="button" className="activity-show__pill m-press" onClick={() => pick(current)}>
            All months
            <ChevronDown size={18} aria-hidden="true" />
          </button>
        ) : (
          <>
            <MonthPicker id="activity-month" value={selected} display={monthLabel(selected)} onSelect={pick} onCurrent={() => pick(current)}>
              <span className="activity-show__pill-text">
                {monthLabel(selected)}
                <ChevronDown size={18} aria-hidden="true" />
              </span>
            </MonthPicker>
            <div className="activity-show__steps">
              <button type="button" className="activity-show__step m-press" aria-label="Previous month" onClick={() => pick(previousMonth(selected))}>
                <ChevronLeft size={20} aria-hidden="true" />
              </button>
              <button type="button" className="activity-show__step m-press" aria-label="Next month" disabled={atNewest}
                onClick={() => pick(nextMonth(selected))}>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>
      <div className="activity-show__chips" role="group" aria-label="Quick sort and show">
        <button type="button" className="activity-show__sort m-press" aria-label={`Sort: ${SORT_LABEL[sort]}. Tap to change`}
          onClick={() => patchQuery({ sort: nextQuickSort(sort) })}>
          <ArrowDownUp size={16} aria-hidden="true" />
          {SORT_LABEL[sort]}
        </button>
        {(['all', 'in', 'out', 'pending', 'review'] as const).map((c) => (
          <button
            key={c}
            type="button"
            className="activity-show__chip m-press"
            aria-pressed={choice === c}
            onClick={() => patchQuery(SHOW_PATCH[c])}
          >
            {SHOW_LABEL[c]}
            {countOf(c) > 0 && <span className="activity-show__count num">{countOf(c)}</span>}
          </button>
        ))}
        {trailing}
      </div>
    </div>
  );
}
