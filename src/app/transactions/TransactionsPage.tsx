/**
 * Transactions — the first real screen over the production Store.
 *
 * Hierarchy: page header (title + primary "Add transaction") → form (when
 * open) → filter bar → the ledger.
 *
 * The ledger is rendered **once**. Desktop shows a dense table; below 1024px
 * the same markup reflows into stacked records via CSS grid. Rendering the rows
 * twice — a table for wide screens and a card list for narrow ones — would put
 * every cell, button and amount in the accessibility tree twice, so the
 * presentation changes here and the DOM does not.
 *
 * All money is exact `Money`; nothing here does money math. Filtering, ordering
 * and pagination come from the pure `query` layer; writes go through `commands`
 * and then reload from the Store, so what is on screen is what is persisted.
 *
 * Deleting confirms up-front in a `ConfirmDialog` (Cancel is the default; the
 * wording is the long-standing confirmation text) and then runs the existing
 * command unchanged, exactly once. Opening the editor moves focus into it;
 * closing it returns focus to the control that opened it (repository Stage 16).
 */

import { useMemo, useRef, useState, type ReactElement } from 'react';
import { PageHeader } from '../shell/AppShell';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorNote,
  MoneyText,
  SelectField,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
  useReturnFocus,
} from '../../components/ui';
import { type Transaction, type TransactionKind } from '../../domain/ledger/transaction';
import { useStore } from '../store/StoreProvider';
import { useTransactions } from './useTransactions';
import { hasActiveFilters, UNCATEGORIZED_FILTER, type TransactionQuery } from './query';
import { TransactionForm, type TransactionFormValues } from './TransactionForm';
import { ImportCsvPanel } from './ImportCsvPanel';
import { ImportStatementPanel } from './ImportStatementPanel';
import { downloadTextFile, type DownloadAction } from '../settings/download';
import { ledgerCsvFilename, serializeLedgerCsv } from './export';
import {
  addTransaction,
  addTransfer,
  editTransfer,
  editTransaction,
  removeTransaction,
  removeTransfer,
} from './commands';
import { categorizeTransaction } from './categorization-commands';
import { DateText } from '../format/DateText';
import { formatDate } from '../format/dates';
import './TransactionsPage.css';

const KIND_FILTERS: readonly { readonly kind: TransactionKind; readonly label: string }[] = [
  { kind: 'expense', label: 'Expense' },
  { kind: 'income', label: 'Income' },
  { kind: 'transfer', label: 'Transfer' },
  { kind: 'openingBalance', label: 'Opening' },
];

const CLEARED_FILTERS = {
  search: '',
  accountId: '',
  kinds: [],
  transfer: 'all',
  direction: 'all',
  fromDate: '',
  toDate: '',
  status: '',
  categoryId: '',
} as const;

function KindBadge({ transaction }: { readonly transaction: Transaction }): ReactElement {
  switch (transaction.kind) {
    case 'income':
      return <Badge tone="positive">Income</Badge>;
    case 'expense':
      return <Badge>Expense</Badge>;
    case 'transfer':
      return <Badge tone="info">Transfer</Badge>;
    case 'openingBalance':
      return <Badge tone="accent">Opening</Badge>;
  }
}

/** The row's primary text: the memo when there is one, else what the row is. */
function payeeOf(transaction: Transaction): string {
  if (transaction.memo !== undefined && transaction.memo !== '') return transaction.memo;
  return transaction.transferId !== undefined ? 'Transfer' : '—';
}

export interface TransactionsPageOptions {
  readonly download?: DownloadAction;
  readonly now?: () => Date;
}

export function TransactionsPage({
  initialQuery,
  options,
}: {
  readonly initialQuery?: TransactionQuery;
  readonly options?: TransactionsPageOptions;
}): ReactElement {
  const store = useStore();
  const data = useTransactions(store, initialQuery);
  const { result, query, patchQuery } = data;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Transaction | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);
  const deleteStatusRef = useRef<HTMLParagraphElement>(null);
  // Set by a confirmed deletion: the row (and its Delete button) is gone.
  const deletedRef = useRef(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const editorFocus = useReturnFocus();
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const download = options?.download ?? downloadTextFile;
  const now = options?.now ?? (() => new Date());

  /** The other leg of a transfer, looked up from the authoritative set. */
  function partnerOf(transaction: Transaction): Transaction | undefined {
    if (transaction.transferId === undefined) return undefined;
    return data.transactions.find(
      (t) => t.transferId === transaction.transferId && t.id !== transaction.id,
    );
  }

  /** The other leg of the transfer being edited (if any). */
  const transferPartner = useMemo(
    () => (editing !== null ? partnerOf(editing) : undefined),
    [editing, data.transactions],
  );

  const accountOptions = useMemo(
    () => [
      { value: '', label: 'All accounts' },
      ...data.accounts.map((a) => ({ value: a.id, label: a.archived ? `${a.name} (Archived)` : a.name })),
    ],
    [data.accounts],
  );

  const categoryOptions = useMemo(() => {
    const known = new Set(data.categories.map((c) => c.id));
    const current = query.categoryId ?? '';
    return [
      { value: '', label: 'All categories' },
      { value: UNCATEGORIZED_FILTER, label: 'No category' },
      ...data.categories.map((c) => ({ value: c.id, label: c.archived ? `${c.name} (Archived)` : c.name })),
      // A drill link may name a category id with no Category entity; keep it selectable.
      ...(current !== '' && current !== UNCATEGORIZED_FILTER && !known.has(current) ? [{ value: current, label: current }] : []),
    ];
  }, [data.categories, query.categoryId]);

  function openAdd(): void {
    editorFocus.capture();
    setEditing(null);
    setActionError(null);
    setFormOpen(true);
  }

  function openEdit(transaction: Transaction): void {
    // A transfer leg with no partner is corrupt data. Editing it through the
    // single-leg path would "repair" it by silently turning it into an expense,
    // so refuse instead and say why.
    if (transaction.transferId !== undefined && partnerOf(transaction) === undefined) {
      setActionError(
        'This transfer is missing its other side, so it can’t be edited safely. Reload to re-read the ledger.',
      );
      return;
    }
    editorFocus.capture();
    setEditing(transaction);
    setActionError(null);
    setFormOpen(true);
  }

  /** Close the editor (cancelled or saved) and return focus to what opened it. */
  function closeForm(): void {
    setFormOpen(false);
    setEditing(null);
    editorFocus.restore(() => addButtonRef.current);
  }

  async function handleSubmit(values: TransactionFormValues): Promise<void> {
    let saved: Transaction | undefined;
    if (values.mode === 'transfer') {
      const draft = {
        fromAccountId: values.fromAccountId,
        toAccountId: values.toAccountId,
        date: values.date,
        amount: values.amount,
        status: values.status,
        ...(values.memo !== '' ? { memo: values.memo } : {}),
      };
      if (editing !== null && editing.transferId !== undefined) {
        // One amount, two accounts: the command rewrites both legs together so
        // the pair stays exact. The id is preserved, so the rows keep identity.
        await editTransfer(store, editing.transferId, draft);
      } else {
        await addTransfer(store, draft);
      }
    } else if (editing !== null) {
    saved = await editTransaction(store, editing.id, {
        accountId: values.accountId,
        date: values.date,
        amount: values.amount,
        kind: values.kind,
        status: values.status,
        ...(values.categoryId !== '' ? { categoryId: values.categoryId } : {}),
        ...(values.memo !== '' ? { memo: values.memo } : {}),
        ...(values.splits !== undefined ? { splits: values.splits } : {}),
      });
    } else {
      saved = await addTransaction(store, {
        accountId: values.accountId,
        date: values.date,
        amount: values.amount,
        kind: values.kind,
        status: values.status,
        ...(values.categoryId !== '' ? { categoryId: values.categoryId } : {}),
        ...(values.memo !== '' ? { memo: values.memo } : {}),
        ...(values.splits !== undefined ? { splits: values.splits } : {}),
      });
    }
    if (saved !== undefined && values.mode === 'single' && saved.splits.length === 0) {
      if (values.categoryId !== '') await categorizeTransaction(store, saved, values.categoryId);
      else await store.categorizationProvenance.delete(saved.id);
    }
    await data.reload();
    closeForm();
  }

  /** Open the confirmation — nothing is deleted from this click alone. */
  function requestDelete(transaction: Transaction): void {
    setDeleteError(null);
    setDeleteStatus(null);
    setPendingDelete(transaction);
  }

  /** The confirmed deletion: the existing command, run once. */
  async function confirmDelete(): Promise<void> {
    const transaction = pendingDelete;
    if (transaction === null) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      if (transaction.transferId !== undefined) {
        await removeTransfer(store, transaction.transferId);
      } else {
        await removeTransaction(store, transaction.id);
      }
      await data.reload();
      deletedRef.current = true;
      setDeleteStatus(
        `Deleted ${transaction.transferId !== undefined ? 'transfer' : 'transaction'} “${payeeOf(transaction)}” (${formatDate(String(transaction.date))}).`,
      );
      setPendingDelete(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  function exportCsv(): void {
    setExporting(true);
    setExportStatus(null);
    setExportError(null);
    try {
      const text = serializeLedgerCsv({
        transactions: data.transactions,
        accounts: data.accounts,
        categories: data.categories,
        query,
      });
      const filename = ledgerCsvFilename(now());
      download(filename, text, 'text/csv;charset=utf-8');
      setExportStatus(
        `${result.total} matching ${result.total === 1 ? 'record' : 'records'} exported to ${filename}. CSV is spreadsheet data, not a backup.`,
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  const filtersActive = hasActiveFilters(query);

  /** Loading / error / empty / rows — exactly one of these renders. */
  function renderBody(): ReactElement {
    if (data.loading) {
      return (
        <div className="txn-skeleton" aria-busy="true" aria-live="polite">
          <span className="txn-visually-hidden">Loading transactions…</span>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} height={20} />
          ))}
        </div>
      );
    }

    if (data.error !== null) {
      return (
        <ErrorNote
          title="We couldn't read your transactions"
          detail={`${data.error.message} — your data is still on disk; reload to try again.`}
        />
      );
    }

    if (result.isEmptySource) {
      return (
        <EmptyState
          title="No transactions yet"
          guidance="Record your first transaction. Your balances and reports are built from these records."
          action={
            <Button variant="primary" onClick={openAdd}>
              Add your first transaction
            </Button>
          }
        />
      );
    }

    if (result.isEmptyByFilter) {
      return (
        <EmptyState
          title="No transactions match these filters"
          guidance="Your ledger has transactions, but none match the current search and filters."
          action={<Button onClick={() => patchQuery(CLEARED_FILTERS)}>Clear all filters</Button>}
        />
      );
    }

    return (
      <div className="txn-ledger">
        <Table stickyHeader={true}>
          <THead>
            <tr>
              <TH width="110px">Date</TH>
              <TH width="32%">Payee / memo</TH>
              <TH width="150px">Type</TH>
              <TH width="16%">Account</TH>
              <TH numeric={true} width="140px">
                Amount
              </TH>
              <TH width="150px">
                <span className="txn-visually-hidden">Actions</span>
              </TH>
            </tr>
          </THead>
          <TBody>
            {result.items.map((item) => {
              const t = item.transaction;
              const payee = payeeOf(t);
              return (
                <TR key={t.id}>
                  <TD className="txn-cell--date num"><DateText value={String(t.date)} /></TD>
                  <TD className="txn-cell--payee">
                    <button
                      type="button"
                      className="txn-cell__link"
                      onClick={() => openEdit(t)}
                      aria-label={`Edit ${payee}`}
                    >
                      {payee}
                    </button>
                    {item.counterpartyAccount !== undefined && (
                      <div className="txn-cell__sub">
                        {item.account?.name ?? '—'} → {item.counterpartyAccount.name}
                      </div>
                    )}
                    {t.categoryId !== undefined && (
                      <div className="txn-cell__sub">
                        Category: {data.categories.find((category) => category.id === t.categoryId)?.name ?? t.categoryId}
                      </div>
                    )}
                  </TD>
                  <TD className="txn-cell--type">
                    <KindBadge transaction={t} />
                    {t.status === 'pending' && (
                      <>
                        {' '}
                        <Badge tone="attention">Pending</Badge>
                      </>
                    )}
                  </TD>
                  <TD className="txn-cell--account">{item.account?.name ?? '—'}</TD>
                  <TD className="txn-cell--amount" numeric={true}>
                    <MoneyText value={t.amount} sign="auto" align="right" />
                  </TD>
                  <TD className="txn-cell--actions">
                    <Button size="sm" variant="ghost" onClick={() => openEdit(t)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => requestDelete(t)}>
                      Delete
                    </Button>
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Transactions"
        context={`${result.total} ${result.total === 1 ? 'record' : 'records'}${filtersActive ? ' · filtered' : ''}`}
        actions={
          <>
            <ImportCsvPanel store={store} accounts={data.accounts} reload={data.reload} />
            <ImportStatementPanel store={store} accounts={data.accounts} reload={data.reload} />
            <Button disabled={data.loading || data.error !== null || exporting} onClick={exportCsv}>
              {exporting ? 'Preparing CSV…' : 'Export CSV'}
            </Button>
            <Button ref={addButtonRef} variant="primary" onClick={openAdd}>
              Add transaction
            </Button>
          </>
        }
      />

      {exportStatus !== null && <p role="status">{exportStatus}</p>}
      {deleteStatus !== null && (
        <p ref={deleteStatusRef} role="status" tabIndex={-1}>
          {deleteStatus}
        </p>
      )}
      {exportError !== null && <ErrorNote title="CSV export failed" detail={exportError} />}

      {formOpen && (
        <div className="txn-form-host">
          <h2 className="txn-form-host__title">
            {editing === null
              ? 'Add transaction'
              : editing.transferId !== undefined
                ? 'Edit transfer'
                : 'Edit transaction'}
          </h2>
          <TransactionForm
            key={editing?.id ?? 'new'}
            accounts={data.accounts}
            categories={data.categories}
            {...(editing !== null ? { editing } : {})}
            {...(transferPartner !== undefined ? { transferPartner } : {})}
            onCancel={closeForm}
            onSubmit={handleSubmit}
          />
        </div>
      )}

      {actionError !== null && (
        <ErrorNote title="That change didn't save" detail={actionError} />
      )}

      <div className="txn-controls">
        <TextField
          label="Search"
          type="search"
          value={query.search}
          onChange={(e) => patchQuery({ search: e.target.value })}
          placeholder="Payee, memo, account, amount…"
          autoComplete="off"
        />
        <SelectField
          label="Account"
          value={query.accountId}
          onChange={(e) => patchQuery({ accountId: e.target.value })}
          options={accountOptions}
        />
        <SelectField
          label="Movement"
          value={query.transfer}
          onChange={(e) => patchQuery({ transfer: e.target.value as 'all' | 'only' | 'exclude' })}
          options={[
            { value: 'all', label: 'All movements' },
            { value: 'exclude', label: 'Exclude transfers' },
            { value: 'only', label: 'Transfers only' },
          ]}
        />
        <SelectField
          label="Direction"
          value={query.direction}
          onChange={(e) => patchQuery({ direction: e.target.value as 'all' | 'in' | 'out' })}
          options={[
            { value: 'all', label: 'In and out' },
            { value: 'in', label: 'Money in' },
            { value: 'out', label: 'Money out' },
          ]}
        />
        <SelectField
          label="Status"
          value={query.status}
          onChange={(e) =>
            patchQuery({ status: e.target.value as '' | 'cleared' | 'pending' })
          }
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
                patchQuery({
                  kinds: active
                    ? query.kinds.filter((k) => k !== kind)
                    : [...query.kinds, kind],
                })
              }
            >
              {label}
            </Button>
          );
        })}
        {filtersActive && (
          <Button size="sm" variant="ghost" onClick={() => patchQuery(CLEARED_FILTERS)}>
            Clear filters
          </Button>
        )}
      </div>

      {renderBody()}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.transferId !== undefined ? 'Delete this transfer?' : 'Delete this transaction?'}
        confirmLabel={pendingDelete?.transferId !== undefined ? 'Delete transfer' : 'Delete transaction'}
        busy={deleteBusy}
        error={deleteError}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
        finalFocus={() => {
          const target = deletedRef.current ? deleteStatusRef.current : null;
          deletedRef.current = false;
          return target;
        }}
      >
        {pendingDelete !== null && (
          <>
            <p>
              <strong>“{payeeOf(pendingDelete)}”</strong> · <DateText value={String(pendingDelete.date)} /> ·{' '}
              <MoneyText
                value={pendingDelete.transferId !== undefined ? pendingDelete.amount.abs() : pendingDelete.amount}
                sign="auto"
              />{' '}
              · {data.accounts.find((a) => a.id === pendingDelete.accountId)?.name ?? pendingDelete.accountId}
            </p>
            {pendingDelete.transferId !== undefined && <p>Both sides of the movement are removed.</p>}
          </>
        )}
      </ConfirmDialog>

      {!data.loading && data.error === null && result.total > 0 && (
        <div className="txn-pagination">
          <span className="txn-pagination__summary num">
            {result.total} {result.total === 1 ? 'record' : 'records'} · page {result.page} of{' '}
            {result.pageCount}
          </span>
          <div className="txn-pagination__controls">
            <Button
              size="sm"
              disabled={!result.hasPrev}
              onClick={() => patchQuery({ page: result.page - 1 })}
            >
              Previous
            </Button>
            <Button
              size="sm"
              disabled={!result.hasNext}
              onClick={() => patchQuery({ page: result.page + 1 })}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </>
  );
}