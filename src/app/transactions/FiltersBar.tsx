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

import { forwardRef, useEffect, useId, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Button, IconButton, SelectField, TextField } from '../../components/ui';
import { monthLabel, showChoiceOf, wholeMonthOf } from './ActivityShowBar';
import { ActivityFilterSheet } from './ActivityFilterSheet';
import { useIsPhone } from '../shell/useIsPhone';
import type { Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import type { TransactionKind } from '../../domain/ledger/transaction';
import { DEFAULT_QUERY, PAGE_SIZES, UNCATEGORIZED_FILTER, hasActiveFilters, type TransactionQuery } from './query';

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
  amountFrom: '',
  amountTo: '',
};

interface Chip {
  readonly key: string;
  /** The full words; the button's name keeps them ("Remove filter Type: Income"). */
  readonly label: string;
  /** What a phone shows: the value alone where it explains itself, else the full label. */
  readonly short: string;
  readonly remove: Partial<TransactionQuery>;
}

function activeChips(
  query: TransactionQuery,
  accounts: readonly Account[],
  categories: readonly Category[],
  phone = false,
): Chip[] {
  // Phone: the Show chips under the filters already say Pending or Needs review,
  // and a whole month reads as the month the pill shows.
  const shown = phone ? showChoiceOf(query) : undefined;
  const chips: Chip[] = [];
  if (query.accountId !== '') {
    const name = accounts.find((a) => a.id === query.accountId)?.name ?? query.accountId;
    chips.push({ key: 'account', label: `Account: ${name}`, short: name, remove: { accountId: '' } });
  }
  for (const { kind, label } of KIND_FILTERS) {
    if (query.kinds.includes(kind)) {
      chips.push({ key: `kind-${kind}`, label: `Type: ${label}`, short: label, remove: { kinds: query.kinds.filter((k) => k !== kind) } });
    }
  }
  if (query.transfer !== 'all') {
    chips.push({ key: 'transfer', label: `Movement: ${MOVEMENT_LABEL[query.transfer]}`, short: MOVEMENT_LABEL[query.transfer], remove: { transfer: 'all' } });
  }
  if (query.direction !== 'all' && shown === undefined) {
    chips.push({ key: 'direction', label: `Direction: ${DIRECTION_LABEL[query.direction]}`, short: DIRECTION_LABEL[query.direction], remove: { direction: 'all' } });
  }
  if (query.status !== '' && shown === undefined) {
    const status = query.status === 'pending' ? 'Pending' : 'Cleared';
    chips.push({ key: 'status', label: `Status: ${status}`, short: status, remove: { status: '' } });
  }
  const categoryId = query.categoryId ?? '';
  if (categoryId !== '' && shown === undefined) {
    const name =
      categoryId === UNCATEGORIZED_FILTER
        ? 'No category'
        : (categories.find((c) => c.id === categoryId)?.name ?? categoryId);
    chips.push({ key: 'category', label: `Category: ${name}`, short: name, remove: { categoryId: '' } });
  }
  const from = query.amountFrom ?? '';
  const to = query.amountTo ?? '';
  if (from !== '' || to !== '') {
    const label = from !== '' && to !== '' ? `Amount: ${from} to ${to}` : from !== '' ? `Amount: from ${from}` : `Amount: up to ${to}`;
    chips.push({ key: 'amount', label, short: label, remove: { amountFrom: '', amountTo: '' } });
  }
  // From and To keep their prefix: a bare date would not say which end it is.
  const wholeMonth = phone ? wholeMonthOf(query) : undefined;
  if (wholeMonth !== undefined) {
    const label = `Month: ${monthLabel(wholeMonth)}`;
    chips.push({ key: 'month', label, short: label, remove: { fromDate: '', toDate: '' } });
    return chips;
  }
  if (query.fromDate !== '') chips.push({ key: 'from', label: `From: ${query.fromDate}`, short: `From: ${query.fromDate}`, remove: { fromDate: '' } });
  if (query.toDate !== '') chips.push({ key: 'to', label: `To: ${query.toDate}`, short: `To: ${query.toDate}`, remove: { toDate: '' } });
  return chips;
}

export interface FiltersBarProps {
  readonly query: TransactionQuery;
  readonly patchQuery: (patch: Partial<TransactionQuery>) => void;
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  /** Phone: controls that share the search row (Select / Done). */
  readonly trailing?: ReactNode;
  /** Phone: the header's Search button shows the search field. */
  readonly phoneSearchOpen?: boolean;
  /** Phone: the "Filter and sort" sheet, opened from the header. */
  readonly phoneSheetOpen?: boolean;
  readonly onPhoneSheetClose?: () => void;
  /** Phone: the header's "Filter and sort" button, where focus returns. */
  readonly phoneFiltersButton?: () => HTMLElement | null;
  /** Phone: rows the filters show, for the sheet's "Show N results". */
  readonly resultCount?: number;
  /** Phone: the ledger's other actions, at the foot of the sheet. */
  readonly phoneMoreActions?: ReactNode;
}

export const FiltersBar = forwardRef<HTMLInputElement, FiltersBarProps>(function FiltersBar(
  {
    query, patchQuery, accounts, categories, trailing,
    phoneSearchOpen = false, phoneSheetOpen = false, onPhoneSheetClose, phoneFiltersButton, resultCount = 0, phoneMoreActions,
  },
  searchRef,
): ReactElement {
  const panelId = useId();
  const morePanelId = useId();
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  // Phone: Movement and Direction sit behind "More filters", open from the start when one is set.
  const [moreOpen, setMoreOpen] = useState(() => query.transfer !== 'all' || query.direction !== 'all');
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

  const chips = useMemo(() => activeChips(query, accounts, categories, phone), [query, accounts, categories, phone]);

  useEffect(() => {
    const pending = pendingFocus.current;
    if (pending === null || pending.before === chips) return;
    pendingFocus.current = null;
    (chipRefs.current[pending.index] ?? filtersButton.current ?? phoneFiltersButton?.() ?? null)?.focus();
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

  const movementField = (
    <SelectField
      label="Movement"
      value={query.transfer}
      onChange={(e) => patchQuery({ transfer: e.target.value as TransactionQuery['transfer'] })}
      options={(['all', 'exclude', 'only'] as const).map((value) => ({ value, label: MOVEMENT_LABEL[value] }))}
    />
  );
  const directionField = (
    <SelectField
      label="Direction"
      value={query.direction}
      onChange={(e) => patchQuery({ direction: e.target.value as TransactionQuery['direction'] })}
      options={(['all', 'in', 'out'] as const).map((value) => ({ value, label: DIRECTION_LABEL[value] }))}
    />
  );

  const chipRow = (chips.length > 0 || hasActiveFilters(query)) && (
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
          {phone ? chip.short : chip.label}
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
  );

  const searchField = (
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
      placeholder={phone ? 'Search all months' : 'Payee, memo, account, amount…'}
      autoComplete="off"
    />
  );

  // Phone (board: Activity + ActivityFilters): Search and "Filter and sort" are header icons.
  if (phone) {
    const showSearch = phoneSearchOpen || query.search !== '';
    return (
      <div className="txn-filters txn-filters--phone">
        {(showSearch || trailing !== undefined) && (
          <div className="txn-filters__bar">
            {showSearch && searchField}
            {trailing}
          </div>
        )}
        <ActivityFilterSheet
          open={phoneSheetOpen}
          onClose={() => onPhoneSheetClose?.()}
          query={query}
          patchQuery={patchQuery}
          accounts={accounts}
          categories={categories}
          resultCount={resultCount}
          onClearAll={() => patchQuery({ ...CLEARED_FILTERS, search: query.search, sort: 'newest' })}
          moreFilters={
            <>
              {movementField}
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
              <TextField label="From" type="date" value={query.fromDate} onChange={(e) => patchQuery({ fromDate: e.target.value })} />
              <TextField label="To" type="date" value={query.toDate} onChange={(e) => patchQuery({ toDate: e.target.value })} />
              <div className="txn-kindfilters" role="group" aria-label="Transaction kind">
                {KIND_FILTERS.map(({ kind, label }) => {
                  const active = query.kinds.includes(kind);
                  return (
                    <Button key={kind} size="sm" variant={active ? 'primary' : 'secondary'} aria-pressed={active}
                      onClick={() => patchQuery({ kinds: active ? query.kinds.filter((k) => k !== kind) : [...query.kinds, kind] })}>
                      {label}
                    </Button>
                  );
                })}
              </div>
              <SelectField
                label="Rows per page"
                value={String(query.pageSize)}
                onChange={(e) => patchQuery({ pageSize: Number(e.target.value) })}
                options={PAGE_SIZES.map((size) => ({ value: String(size), label: String(size) }))}
              />
            </>
          }
          {...(phoneMoreActions !== undefined ? { moreActions: phoneMoreActions } : {})}
          {...(phoneFiltersButton !== undefined ? { finalFocus: phoneFiltersButton } : {})}
        />
        {chipRow}
      </div>
    );
  }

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
          placeholder={phone ? 'Search' : 'Payee, memo, account, amount…'}
          autoComplete="off"
        />
        {phone ? (
          <IconButton
            ref={filtersButton}
            label={chips.length > 0 ? `Filters (${chips.length})` : 'Filters'}
            icon={SlidersHorizontal}
            text={chips.length > 0 ? <span aria-hidden="true">{chips.length}</span> : undefined}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((value) => !value)}
          />
        ) : (
          <Button
            ref={filtersButton}
            className="txn-filters__toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((value) => !value)}
          >
            {chips.length > 0 ? `Filters (${chips.length})` : 'Filters'}
          </Button>
        )}
        {trailing}
      </div>

      <div id={panelId} className="txn-filters__panel" hidden={!open}>
        <div className="txn-controls">
          <SelectField
            label="Account"
            value={query.accountId}
            onChange={(e) => patchQuery({ accountId: e.target.value })}
            options={accountOptions}
          />
          {!phone && movementField}
          {!phone && directionField}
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
        {phone && (
          <>
            <Button size="sm" variant="ghost" className="txn-filters__more" aria-expanded={moreOpen} aria-controls={morePanelId}
              onClick={() => setMoreOpen((value) => !value)}>
              More filters
            </Button>
            <div id={morePanelId} className="txn-controls" hidden={!moreOpen}>
              {movementField}
              {directionField}
            </div>
            <SelectField
              label="Rows per page"
              value={String(query.pageSize)}
              onChange={(e) => patchQuery({ pageSize: Number(e.target.value) })}
              options={PAGE_SIZES.map((size) => ({ value: String(size), label: String(size) }))}
            />
          </>
        )}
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
              {phone ? chip.short : chip.label}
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
