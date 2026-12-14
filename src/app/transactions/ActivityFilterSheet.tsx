/**
 * Phone Activity's "Filter and sort" sheet (board: ActivityFilters.dc.html).
 *
 * Sort by, Show (money in or out), Accounts, Categories and an amount range,
 * as on the board, then "Clear all" and "Show N results". Filters the board
 * leaves out (movement, status, type, dates, rows per page) stay reachable
 * under "More filters", and the ledger's other actions under "More actions",
 * so nothing the page could do before is lost.
 */

import { useEffect, useId, useState, type ReactElement, type ReactNode } from 'react';
import { Check, X } from 'lucide-react';
import { Dialog, IconButton } from '../../components/ui';
import type { Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import { TRANSACTION_SORTS, UNCATEGORIZED_FILTER, amountBound, type TransactionQuery, type TransactionSort } from './query';
import './ActivityFilterSheet.css';

export const SORT_LABEL: Readonly<Record<TransactionSort, string>> = {
  newest: 'Newest',
  oldest: 'Oldest',
  largest: 'Largest',
  smallest: 'Smallest',
};

const SHOW_LABEL = { all: 'All', in: 'Money in', out: 'Money out' } as const;

interface OptionProps {
  readonly on: boolean;
  readonly role: 'radio' | 'checkbox';
  readonly onPick: () => void;
  readonly children: ReactNode;
}

function Option({ on, role, onPick, children }: OptionProps): ReactElement {
  return (
    <button type="button" role={role} aria-checked={on} className="activity-sheet__option m-press" onClick={onPick}>
      {on && <Check size={16} aria-hidden="true" />}
      {children}
    </button>
  );
}

export interface ActivityFilterSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly query: TransactionQuery;
  readonly patchQuery: (patch: Partial<TransactionQuery>) => void;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  /** Rows the current filters show, for "Show N results". */
  readonly resultCount: number;
  readonly onClearAll: () => void;
  /** Filters the board leaves out, behind "More filters". */
  readonly moreFilters: ReactNode;
  /** The ledger's other actions (import, select, suggest), behind "More actions". */
  readonly moreActions?: ReactNode;
  readonly finalFocus?: () => HTMLElement | null;
}

export function ActivityFilterSheet({
  open, onClose, query, patchQuery, accounts, categories, resultCount, onClearAll, moreFilters, moreActions, finalFocus,
}: ActivityFilterSheetProps): ReactElement {
  const headingId = useId();
  const sortId = useId();
  const showId = useId();
  const accountsId = useId();
  const categoriesId = useId();
  const amountId = useId();
  const [moreOpen, setMoreOpen] = useState(() => query.transfer !== 'all' || query.status !== '' || query.kinds.length > 0
    || query.fromDate !== '' || query.toDate !== '');

  // The amount boxes keep their own text, so a half-typed "12." is not lost.
  const [from, setFrom] = useState(query.amountFrom ?? '');
  const [to, setTo] = useState(query.amountTo ?? '');
  useEffect(() => { if (amountBound(from) !== amountBound(query.amountFrom)) setFrom(query.amountFrom ?? ''); }, [query.amountFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (amountBound(to) !== amountBound(query.amountTo)) setTo(query.amountTo ?? ''); }, [query.amountTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const sort = query.sort ?? 'newest';
  const categoryId = query.categoryId ?? '';
  const openAccounts = accounts.filter((a) => !a.archived || a.id === query.accountId);
  const openCategories = categories.filter((c) => !c.archived || c.id === categoryId);

  const amountChange = (key: 'amountFrom' | 'amountTo', value: string, set: (v: string) => void): void => {
    set(value);
    const trimmed = value.trim();
    if (trimmed === '') patchQuery({ [key]: '' });
    else if (amountBound(trimmed) !== undefined) patchQuery({ [key]: trimmed.replace(/,/g, '') });
  };

  return (
    <Dialog open={open} labelledBy={headingId} onDismiss={onClose} className="activity-sheet"
      {...(finalFocus !== undefined ? { finalFocus } : {})}>
      <div className="activity-sheet__grip" aria-hidden="true" />
      <div className="activity-sheet__head">
        <h2 id={headingId} className="activity-sheet__title">Filter and sort</h2>
        <IconButton label="Close" icon={X} onClick={onClose} />
      </div>

      <div className="activity-sheet__body">
        <div className="activity-sheet__group">
          <span id={sortId} className="activity-sheet__label">Sort by</span>
          <div className="activity-sheet__options" role="radiogroup" aria-labelledby={sortId}>
            {TRANSACTION_SORTS.map((s) => (
              <Option key={s} role="radio" on={sort === s} onPick={() => patchQuery({ sort: s })}>{SORT_LABEL[s]}</Option>
            ))}
          </div>
        </div>

        <div className="activity-sheet__group">
          <span id={showId} className="activity-sheet__label">Show</span>
          <div className="activity-sheet__options" role="radiogroup" aria-labelledby={showId}>
            {(['all', 'in', 'out'] as const).map((d) => (
              <Option key={d} role="radio" on={query.direction === d} onPick={() => patchQuery({ direction: d })}>{SHOW_LABEL[d]}</Option>
            ))}
          </div>
        </div>

        {openAccounts.length > 0 && (
          <div className="activity-sheet__group">
            <span id={accountsId} className="activity-sheet__label">Accounts</span>
            <div className="activity-sheet__options" role="group" aria-labelledby={accountsId}>
              {openAccounts.map((a) => (
                <Option key={a.id} role="checkbox" on={query.accountId === a.id}
                  onPick={() => patchQuery({ accountId: query.accountId === a.id ? '' : a.id })}>{a.name}</Option>
              ))}
            </div>
          </div>
        )}

        <div className="activity-sheet__group">
          <span id={categoriesId} className="activity-sheet__label">Categories</span>
          <div className="activity-sheet__options" role="group" aria-labelledby={categoriesId}>
            {openCategories.map((c) => (
              <Option key={c.id} role="checkbox" on={categoryId === c.id}
                onPick={() => patchQuery({ categoryId: categoryId === c.id ? '' : c.id })}>{c.name}</Option>
            ))}
            <Option role="checkbox" on={categoryId === UNCATEGORIZED_FILTER}
              onPick={() => patchQuery({ categoryId: categoryId === UNCATEGORIZED_FILTER ? '' : UNCATEGORIZED_FILTER })}>No category</Option>
          </div>
        </div>

        <div className="activity-sheet__group" role="group" aria-labelledby={amountId}>
          <span id={amountId} className="activity-sheet__label">Amount</span>
          <div className="activity-sheet__amounts">
            <label className="activity-sheet__amount">
              From
              <input type="text" inputMode="decimal" placeholder="0" value={from} autoComplete="off"
                onChange={(e) => amountChange('amountFrom', e.target.value, setFrom)} />
            </label>
            <label className="activity-sheet__amount">
              To
              <input type="text" inputMode="decimal" placeholder="Any" value={to} autoComplete="off"
                onChange={(e) => amountChange('amountTo', e.target.value, setTo)} />
            </label>
          </div>
        </div>

        <div className="activity-sheet__group">
          <button type="button" className="activity-sheet__disclosure" aria-expanded={moreOpen}
            onClick={() => setMoreOpen((v) => !v)}>
            More filters
          </button>
          {moreOpen && <div className="activity-sheet__more">{moreFilters}</div>}
        </div>

        {moreActions !== undefined && <div className="activity-sheet__group activity-sheet__actions-more">{moreActions}</div>}
      </div>

      <div className="activity-sheet__foot">
        <button type="button" className="activity-sheet__clear m-press" onClick={onClearAll}>Clear all</button>
        <button type="button" className="activity-sheet__show m-press" onClick={onClose}>
          Show {resultCount} {resultCount === 1 ? 'result' : 'results'}
        </button>
      </div>
    </Dialog>
  );
}
