/**
 * The ledger's search and filters.
 *
 * Search stays in view (it is the constant place to find a row, UX_RULES §3).
 * The other filters sit behind one "Filters (n)" disclosure; whatever is
 * active shows as a removable chip, so a filtered view always says how it is
 * filtered even with the panel closed. Removing a chip moves focus to the next
 * chip, else back to the Filters button — never to `<body>`.
 *
 * The search box keeps its own draft: the query lives in the URL, whose
 * updates can land a beat after a keystroke, and a field driven only by the
 * URL would drop characters typed in between.
 */

import { forwardRef, useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { Button, SelectField, TextField } from '../../components/ui';
import type { Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import type { TransactionKind } from '../../domain/ledger/transaction';
import { DEFAULT_QUERY, UNCATEGORIZED_FILTER, hasActiveFilters, type TransactionQuery } from './query';

const KIND_FILTERS: readonly { readonly kind: TransactionKind; readonly label: string }[] = [
  { kind: 'expense', label: 'Expense' },
  { kind: 'income', label: 'Income' },
  { kind: 'transfer', label: 'Transfer' },
  { kind: 'openingBalance', label: 'Opening' },
];

const MOVEMENT_LABEL = { all: 'All movements', exclude: 'Exclude transfers', only: 'Transfers only' } as const;
const DIRECTION_LABEL = { all: 'In and out', in: 'Money in', out: 'Money out' } as const;

/** Every filter reset, search included ("Clear all"). */
export const CLEARED_FILTERS: Partial<TransactionQuery> = {
  search: DEFAULT_QUERY.search,
  accountId: DEFAULT_QUERY.accountId,
  kinds: DEFAULT_QUERY.kinds,
  transfer: DEFAULT_QUERY.transfer,
  direction: DEFAULT_QUERY.direction,
  fromDate: DEFAULT_QUERY.fromDate,
  toDate: DEFAULT_QUERY.toDate,
  status: DEFAULT_QUERY.status,
  categoryId: '',
};

interface Chip {
  readonly key: string;
  readonly label: string;
  readonly remove: Partial<TransactionQuery>;
}

function activeChips(
  query: TransactionQuery,
  accounts: readonly Account[],
  categories: readonly Category[],
): Chip[] {
  const chips: Chip[] = [];
  if (query.accountId !== '') {
    const name = accounts.find((a) => a.id === query.accountId)?.name ?? query.accountId;
    chips.push({ key: 'account', label: `Account: ${name}`, remove: { accountId: '' } });
  }
  for (const { kind, label } of KIND_FILTERS) {
    if (query.kinds.includes(kind)) {
      chips.push({ key: `kind-${kind}`, label: `Type: ${label}`, remove: { kinds: query.kinds.filter((k) => k !== kind) } });
    }
  }
  if (query.transfer !== 'all') {
    chips.push({ key: 'transfer', label: `Movement: ${MOVEMENT_LABEL[query.transfer]}`, remove: { transfer: 'all' } });
  }
  if (query.direction !== 'all') {
    chips.push({ key: 'direction', label: `Direction: ${DIRECTION_LABEL[query.direction]}`, remove: { direction: 'all' } });
  }
  if (query.status !== '') {
    chips.push({ key: 'status', label: `Status: ${query.status === 'pending' ? 'Pending' : 'Cleared'}`, remove: { status: '' } });
  }
  const categoryId = query.categoryId ?? '';
  if (categoryId !== '') {
    const name =
      categoryId === UNCATEGORIZED_FILTER
        ? 'No category'
        : (categories.find((c) => c.id === categoryId)?.name ?? categoryId);
    chips.push({ key: 'category', label: `Category: ${name}`, remove: { categoryId: '' } });
  }
  if (query.fromDate !== '') chips.push({ key: 'from', label: `From: ${query.fromDate}`, remove: { fromDate: '' } });
  if (query.toDate !== '') chips.push({ key: 'to', label: `To: ${query.toDate}`, remove: { toDate: '' } });
  return chips;
}

export interface FiltersBarProps {
  readonly query: TransactionQuery;
  readonly patchQuery: (patch: Partial<TransactionQuery>) => void;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
}

export const FiltersBar = forwardRef<HTMLInputElement, FiltersBarProps>(function FiltersBar(
  { query, patchQuery, accounts, categories },
  searchRef,
): ReactElement {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // The chip slot that takes focus once a removal has reached the query (the
  // URL may update a render later than the click).
  const pendingFocus = useRef<{ readonly index: number; readonly before: readonly Chip[] } | null>(null);

  // Search draft: see the module comment. `sent` holds values typed here that
  // the query has not echoed back yet; any other change came from outside
  // (Back, Clear all) and replaces the draft.
  const [draft, setDraft] = useState(query.search);
  const sent = useRef<string[]>([]);
  useEffect(() => {
    const echoed = sent.current.indexOf(query.search);
    if (echoed >= 0) {
      sent.current = sent.current.slice(echoed + 1);
      return;
    }
    sent.current = [];
    setDraft(query.search);
  }, [query.search]);

  const chips = useMemo(() => activeChips(query, accounts, categories), [query, accounts, categories]);

  useEffect(() => {
    const pending = pendingFocus.current;
    if (pending === null || pending.before === chips) return;
    pendingFocus.current = null;
    (chipRefs.current[pending.index] ?? filtersButton.current)?.focus();
  }, [chips]);

  const accountOptions = useMemo(
    () => [
      { value: '', label: 'All accounts' },
      ...accounts.map((a) => ({ value: a.id, label: a.archived ? `${a.name} (Archived)` : a.name })),
    ],
    [accounts],
  );

  const categoryOptions = useMemo(() => {
    const known = new Set(categories.map((c) => c.id));
    const current = query.categoryId ?? '';
    return [
      { value: '', label: 'All categories' },
      { value: UNCATEGORIZED_FILTER, label: 'No category' },
      ...categories.map((c) => ({ value: c.id, label: c.archived ? `${c.name} (Archived)` : c.name })),
      // A drill link may name a category id with no Category entity; keep it selectable.
      ...(current !== '' && current !== UNCATEGORIZED_FILTER && !known.has(current) ? [{ value: current, label: current }] : []),
    ];
  }, [categories, query.categoryId]);

  return (
    <div className="txn-filters">
      <div className="txn-filters__bar">
        <TextField
          ref={searchRef}
          label="Search"
          type="search"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            sent.current.push(e.target.value);
            patchQuery({ search: e.target.value });
          }}
          placeholder="Payee, memo, account, amount…"
          autoComplete="off"
        />
        <Button
          ref={filtersButton}
          className="txn-filters__toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
        >
          {chips.length > 0 ? `Filters (${chips.length})` : 'Filters'}
        </Button>
      </div>

      <div id={panelId} className="txn-filters__panel" hidden={!open}>
        <div className="txn-controls">
          <SelectField
            label="Account"
            value={query.accountId}
            onChange={(e) => patchQuery({ accountId: e.target.value })}
            options={accountOptions}
          />
          <SelectField
            label="Movement"
            value={query.transfer}
            onChange={(e) => patchQuery({ transfer: e.target.value as TransactionQuery['transfer'] })}
            options={(['all', 'exclude', 'only'] as const).map((value) => ({ value, label: MOVEMENT_LABEL[value] }))}
          />
          <SelectField
            label="Direction"
            value={query.direction}
            onChange={(e) => patchQuery({ direction: e.target.value as TransactionQuery['direction'] })}
            options={(['all', 'in', 'out'] as const).map((value) => ({ value, label: DIRECTION_LABEL[value] }))}
          />
          <SelectField
            label="Status"
            value={query.status}
            onChange={(e) => patchQuery({ status: e.target.value as TransactionQuery['status'] })}
            options={[
              { value: '', label: 'Any status' },
              { value: 'cleared', label: 'Cleared' },
              { value: 'pending', label: 'Pending' },
            ]}
          />
          <SelectField
            label="Category"
            value={query.categoryId ?? ''}
            onChange={(e) => patchQuery({ categoryId: e.target.value })}
            options={categoryOptions}
          />
          <TextField
            label="From"
            type="date"
            value={query.fromDate}
            onChange={(e) => patchQuery({ fromDate: e.target.value })}
          />
          <TextField
            label="To"
            type="date"
            value={query.toDate}
            onChange={(e) => patchQuery({ toDate: e.target.value })}
          />
        </div>
        <div className="txn-kindfilters" role="group" aria-label="Transaction kind">
          {KIND_FILTERS.map(({ kind, label }) => {
            const active = query.kinds.includes(kind);
            return (
              <Button
                key={kind}
                size="sm"
                variant={active ? 'primary' : 'secondary'}
                aria-pressed={active}
                onClick={() =>
                  patchQuery({ kinds: active ? query.kinds.filter((k) => k !== kind) : [...query.kinds, kind] })
                }
              >
                {label}
              </Button>
            );
          })}
        </div>
      </div>

      {(chips.length > 0 || hasActiveFilters(query)) && (
        <div className="txn-chips" role="group" aria-label="Active filters">
          {chips.map((chip, index) => (
            <button
              key={chip.key}
              ref={(element) => {
                chipRefs.current[index] = element;
              }}
              type="button"
              className="txn-chip"
              aria-label={`Remove filter ${chip.label}`}
              onClick={() => {
                pendingFocus.current = { index, before: chips };
                patchQuery(chip.remove);
              }}
            >
              {chip.label}
              <span aria-hidden="true" className="txn-chip__x">
                ×
              </span>
            </button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              pendingFocus.current = { index: -1, before: chips };
              patchQuery(CLEARED_FILTERS);
            }}
          >
            Clear all
          </Button>
        </div>
      )}
    </div>
  );
});
