/**
 * Transactions — the first real screen over the production Store.
 *
 * Hierarchy: page header (title + primary "Add transaction") → form (when
 * open) → search and filters (FiltersBar) → bulk bar (while rows are
 * selected) → the ledger → pagination.
 *
 * The ledger is rendered **once**, as a real table. From 768px it is dense
 * (Date, Payee / memo, Category, Account, Amount). Under 768px (the phone
 * Activity list) the table drops the Date, Category and Account cells, puts
 * the category and account on a second line inside the payee cell, and groups
 * the rows under day headings. Each fact is in the accessibility tree once.
 *
 * All money is exact `Money`; nothing here does money math beyond the bulk
 * bar's same-currency net. Filtering, ordering and pagination come from the
 * pure `query` layer; writes go through `commands` and then reload from the
 * Store, so what is on screen is what is persisted.
 *
 * Deleting (UX_RULES §4): one row — a transaction, or a transfer with both its
 * legs — is deleted at once and offered back with Undo in a toast; two or more
 * selected entries confirm first, then offer Undo too. The delete is real the
 * moment it happens (balances, reports and sync are never told a fiction); the
 * Undo snapshot lives in memory until the toast leaves, another delete
 * replaces it, the page unmounts or a restore replaces the database. After a
 * delete focus moves to the next row (else the previous, else `main`); after
 * Undo, to the first restored row on the page.
 *
 * Opening the editor moves focus into it; closing it returns focus to the
 * control that opened it (repository Stage 16). Keyboard shortcuts are in
 * `useLedgerShortcuts` and listed in the `?` sheet.
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { Check, ChevronLeft, ChevronRight, Download, ListChecks, ScanLine, Search, SlidersHorizontal, X } from 'lucide-react';
import { PageHeader } from '../shell/AppShell';
import { useIsNarrow, useIsPhone } from '../shell/useIsPhone';
import {
  CategoryChip,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  IconButton,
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
  formatMoney,
  mainContent,
  useReturnFocus,
  useToast,
} from '../../components/ui';
import { type Transaction } from '../../domain/ledger/transaction';
import { categoryColor } from '../../viz/category-colors';
import { createCategory, type Category } from '../../domain/categorization/category';
import type { DeletionSelection, DeletionSnapshot } from '../../store';
import { useStore } from '../store/StoreProvider';
import { useTransactions, type QueryControl } from './useTransactions';
import { groupByDay, localIsoDate } from './day-groups';
import { hasActiveFilters, PAGE_SIZES, type TransactionListItem, type TransactionQuery } from './query';
import { initialOf } from '../format/initial';
import { billTint } from '../recurring/UpcomingBills';
import { ActivityShowBar, monthLabel, wholeMonthOf } from './ActivityShowBar';
import { TransactionDetails } from './TransactionDetails';
import { useTransactionAttachment } from './useTransactionAttachment';
import { TransactionForm, type FormCarryOver, type TransactionFormValues } from './TransactionForm';
import { RecurringItemDialog, seedFromTransaction } from '../recurring/RecurringItemDialog';
import { ImportCsvPanel } from './ImportCsvPanel';
import { ImportStatementPanel } from './ImportStatementPanel';
import { ReceiptScanPanel } from './ReceiptScanPanel';
import { CapturedSpendingPanel } from './CapturedSpendingPanel';
import { isNativeApp } from '../../capture/native';
import { downloadTextFile, type DownloadAction } from '../settings/download';
import { ledgerCsvFilename, serializeLedgerCsv } from './export';
import {
  addTransfer,
  deleteEntries,
  editTransfer,
  restoreEntries,
  saveTransaction,
  saveTransactionNote,
} from './commands';
import { categorizeTransaction, categorizeTransactions, isCategorizable, planBulkCategorize, type CategorizePlan } from './categorization-commands';
import { CategorySuggestions } from './CategorySuggestions';
import { DateText } from '../format/DateText';
import { formatDate } from '../format/dates';
import { CLEARED_FILTERS, FiltersBar } from './FiltersBar';
import { BulkBar, selectionNet } from './BulkBar';
import { ShortcutSheet } from './ShortcutSheet';
import { useLedgerShortcuts } from './useLedgerShortcuts';
import { resolveSelection, useSelection } from './useSelection';
import { loadSingleKeyShortcuts, saveSingleKeyShortcuts } from './ledger-preferences';
import './TransactionsPage.css';
import './AddTyping.css';

/** What the row's category says, in words. */
type CategoryKind = 'transfer' | 'opening' | 'split' | 'needs' | 'category';

function categoryKindOf(t: Transaction): CategoryKind {
  if (t.transferId !== undefined) return 'transfer';
  if (t.kind === 'openingBalance') return 'opening';
  if (t.splits.length > 0) return 'split';
  return t.categoryId === undefined ? 'needs' : 'category';
}

/** The dot before a category: neutral where there is none, attention for "Needs a category". */
function Dot({ kind, categoryId }: { readonly kind: CategoryKind; readonly categoryId?: string | undefined }): ReactElement {
  const color =
    kind === 'needs' ? 'var(--c-attention)'
    : kind === 'category' && categoryId !== undefined ? categoryColor(categoryId)
    : 'var(--c-series-other)';
  return <span className="txn-dot" aria-hidden="true" style={{ backgroundColor: color }} />;
}

/** The row's category, as the Category column shows it. */
function CategoryCell({
  transaction,
  categories,
}: {
  readonly transaction: Transaction;
  readonly categories: readonly Category[];
}): ReactElement {
  const kind = categoryKindOf(transaction);
  if (kind === 'transfer') return <span className="txn-cell__none">Transfer</span>;
  if (kind === 'opening') return <span className="txn-cell__none">Opening balance</span>;
  if (kind === 'split') return <>Split ({transaction.splits.length})</>;
  if (kind === 'needs') return <span className="txn-needs"><Dot kind="needs" />Needs a category</span>;
  const id = transaction.categoryId!;
  return <CategoryChip categoryId={id} name={categories.find((c) => c.id === id)?.name} />;
}

/** The first letter or digit of a name, upper-cased, for the row's initial tile; "·" when there is none. */
export { initialOf } from '../format/initial';

/** Category and account share a second line on phones and tablets. */
function PhoneDetail({
  item,
  categories,
}: {
  readonly item: TransactionListItem;
  readonly categories: readonly Category[];
}): ReactElement {
  const t = item.transaction;
  const kind = categoryKindOf(t);
  const label =
    kind === 'transfer' ? 'Transfer'
    : kind === 'opening' ? 'Opening balance'
    : kind === 'split' ? `Split (${t.splits.length})`
    : kind === 'needs' ? <span className="txn-needs">Needs a category</span>
    : (categories.find((c) => c.id === t.categoryId)?.name ?? t.categoryId);
  return (
    <span className="txn-cell__detail">
      <Dot kind={kind} categoryId={t.categoryId} />
      <span className="txn-cell__detail-text">
        {label} · {item.account?.name ?? '—'}
      </span>
    </span>
  );
}

/** "Checking → Savings", in the direction the money moved: the outgoing leg is the source. */
function routeOf(item: TransactionListItem): string | undefined {
  if (item.counterpartyAccount === undefined) return undefined;
  const here = item.account?.name ?? '—';
  const there = item.counterpartyAccount.name;
  return item.isTransferSource ? `${here} → ${there}` : `${there} → ${here}`;
}

/** Transfer legs are muted, income is positive, the rest is neutral. */
function amountTone(t: Transaction): 'muted' | 'positive' | 'neutral' {
  if (t.transferId !== undefined) return 'muted';
  return t.kind === 'income' ? 'positive' : 'neutral';
}

/** The row's primary text: the memo when there is one, else what the row is. */
function payeeOf(transaction: Transaction): string {
  if (transaction.memo !== undefined && transaction.memo !== '') return transaction.memo;
  return transaction.transferId !== undefined ? 'Transfer' : '—';
}

function records(count: number): string {
  return `${count} ${count === 1 ? 'record' : 'records'}`;
}

/** "Categorized 12; skipped 2 transfers, 1 split (edit splits individually)." */
function categorizeSummary(count: number, plan: CategorizePlan): string {
  const skipped: string[] = [];
  if (plan.transfers > 0) skipped.push(`${plan.transfers} ${plan.transfers === 1 ? 'transfer' : 'transfers'}`);
  if (plan.splits > 0) skipped.push(`${plan.splits} ${plan.splits === 1 ? 'split' : 'splits'} (edit splits individually)`);
  if (plan.openingBalances > 0) {
    skipped.push(`${plan.openingBalances} ${plan.openingBalances === 1 ? 'opening balance' : 'opening balances'}`);
  }
  const head = count > 0 ? `Categorized ${count}` : 'Nothing was categorized';
  return skipped.length > 0 ? `${head}; skipped ${skipped.join(', ')}.` : `${head}.`;
}

/** Where focus goes once the rows on screen have caught up with a write. */
type FocusRequest =
  | { readonly kind: 'index'; readonly index: number }
  | { readonly kind: 'ids'; readonly ids: ReadonlySet<string> };

interface PendingUndo {
  readonly snapshot: DeletionSnapshot;
  toastId: number;
  /** A restore is in flight; guards against a double Undo. */
  running: boolean;
}

export interface TransactionsPageOptions {
  readonly download?: DownloadAction;
  readonly now?: () => Date;
}

export function TransactionsPage({
  initialQuery,
  control,
  options,
  captureOpenRequest,
  addRequest,
  onAddRequestHandled,
  importRequest,
  onImportRequestHandled,
  detailsRequest,
  onDetailsRequestHandled,
}: {
  readonly initialQuery?: TransactionQuery;
  /** The route passes the URL-backed query; without it the query is local. */
  readonly control?: QueryControl;
  readonly options?: TransactionsPageOptions;
  readonly captureOpenRequest?: string | undefined;
  readonly addRequest?: string | undefined;
  readonly onAddRequestHandled?: () => void;
  readonly importRequest?: string | undefined;
  readonly onImportRequestHandled?: () => void;
  /** A transaction id to open (details on a phone, the edit form wider), e.g. from Money in/out. */
  readonly detailsRequest?: string | undefined;
  readonly onDetailsRequestHandled?: () => void;
}): ReactElement {
  const store = useStore();
  const data = useTransactions(store, initialQuery, control);
  const { result, query, patchQuery } = data;
  const toast = useToast();
  const selection = useSelection();
  // Phone (under 768px): rows carry no checkbox until Select mode is on.
  const isPhone = useIsPhone();
  // Under 1024px (tablet and phone): category and account move to a line under the payee.
  const isNarrow = useIsNarrow() || isPhone;
  const navigate = useNavigate();
  const [selectMode, setSelectMode] = useState(false);
  const selecting = !isPhone || selectMode;
  const selectToggleRef = useRef<HTMLButtonElement>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [repeatFrom, setRepeatFrom] = useState<Transaction | null>(null);
  // Phone: a row tap opens Transaction details first (Meridian redesign); Edit there opens the form.
  const [detailsId, setDetailsId] = useState<string | null>(null);
  // Re-read after any reload (an edit or a restore) so the sheet shows the stored Note and photo.
  const detailsAttachment = useTransactionAttachment(store, detailsId, data.transactions);
  const editingAttachment = useTransactionAttachment(store, editing?.id ?? null, editing);
  const detailsOpener = useRef<HTMLElement | null>(null);
  // "Save and add another": the next entry's starting values, and a key that
  // re-mounts the form for it.
  const [carryOver, setCarryOver] = useState<FormCarryOver | undefined>(undefined);
  const [entryCount, setEntryCount] = useState(0);
  // Bumped when the open form is rebuilt from the stored row (see categorizeSelected).
  const [reloadCount, setReloadCount] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmingBulk, setConfirmingBulk] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [importChooserOpen, setImportChooserOpen] = useState(false);
  const [csvOpenRequest, setCsvOpenRequest] = useState(0);
  const [receiptOpenRequest, setReceiptOpenRequest] = useState(0);
  const lastAddRequest = useRef<string | undefined>(undefined);
  const formHostRef = useRef<HTMLDivElement>(null);
  const [statementOpenRequest, setStatementOpenRequest] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  // Rows the "Suggest categories" dialog works on; null while it is closed.
  const [suggestRows, setSuggestRows] = useState<readonly Transaction[] | null>(null);
  // Opened from More, whose button is gone by close time; from the bulk bar, focus returns to its own button.
  const suggestFromMore = useRef(false);
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  // Phone: Import, Scan receipt and Captured spending live inside More, so focus comes back to More.
  const triggerFocus = (): HTMLElement | null => (isPhone ? moreButtonRef : importButtonRef).current;
  // Receipt scan opened from the add form returns to the form, otherwise to its trigger.
  const receiptFromForm = useRef(false);
  const receiptFocus = (): HTMLElement | null =>
    receiptFromForm.current
      ? (formHostRef.current ?? document.querySelector<HTMLElement>('[data-nav-add]') ?? addButtonRef.current)
      : moreButtonRef.current;
  // A tap on Captured spending (phone) or a notification tap (router key) both reach the panel as one request.
  const [captureTap, setCaptureTap] = useState<string | undefined>(undefined);
  const [captureCount, setCaptureCount] = useState(0);
  useEffect(() => { if (captureOpenRequest !== undefined) setCaptureTap(captureOpenRequest); }, [captureOpenRequest]);
  const lastImportRequest = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (importRequest === undefined || lastImportRequest.current === importRequest) return;
    lastImportRequest.current = importRequest;
    setImportChooserOpen(true);
    onImportRequestHandled?.();
  }, [importRequest, onImportRequestHandled]);
  const [singleKey, setSingleKey] = useState(loadSingleKeyShortcuts);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const pendingUndo = useRef<PendingUndo | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Phone (board: Activity): Search shows the field; "Filter and sort" opens the sheet.
  const [phoneSearchOpen, setPhoneSearchOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  useEffect(() => {
    if (phoneSearchOpen) searchRef.current?.focus();
  }, [phoneSearchOpen]);
  const ledgerRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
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

  const pageRows = useMemo(() => result.items.map((item) => item.transaction), [result.items]);
  const resolved = useMemo(
    () => resolveSelection(selection.keys, data.transactions),
    [selection.keys, data.transactions],
  );

  // A selection belongs to one view: a new query, page or page size clears it,
  // and a reload drops entries whose rows are gone.
  const { clear: clearSelection, prune: pruneSelection } = selection;
  useEffect(() => clearSelection(), [query, clearSelection]);
  useEffect(() => pruneSelection(data.transactions), [data.transactions, pruneSelection]);

  // A restore replaced the database: any pending Undo is void.
  const seenRevision = useRef(data.revision);
  useEffect(() => {
    if (seenRevision.current === data.revision) return;
    seenRevision.current = data.revision;
    const pending = pendingUndo.current;
    pendingUndo.current = null;
    if (pending !== null) toast.dismiss(pending.toastId);
  }, [data.revision, toast]);

  // Move focus once the rows on screen reflect the write that asked for it.
  useEffect(() => {
    if (focusRequest === null || data.loading) return;
    setFocusRequest(null);
    const rows = [...(ledgerRef.current?.querySelectorAll<HTMLElement>('tr[data-ledger-row]') ?? [])];
    let row: HTMLElement | undefined;
    if (focusRequest.kind === 'index') {
      row = rows[Math.min(focusRequest.index, rows.length - 1)];
    } else {
      row = rows.find((r) => focusRequest.ids.has(r.dataset.ledgerRow ?? ''));
      // The restored rows are not in this view: leave focus where it is, unless
      // it was on the toast's Undo button, which has gone.
      if (row === undefined && document.activeElement !== document.body && document.activeElement !== null) return;
    }
    const target = row?.querySelector<HTMLElement>('[data-row-focus]') ?? mainContent();
    target?.focus();
  }, [focusRequest, data.loading, result]);

  // Header checkbox: indeterminate when only some rows on the page are selected.
  const selectedOnPage = pageRows.filter((t) => selection.has(t)).length;
  useEffect(() => {
    if (selectAllRef.current !== null) {
      selectAllRef.current.indeterminate = selectedOnPage > 0 && selectedOnPage < pageRows.length;
    }
  }, [selectedOnPage, pageRows.length]);

  // When the bulk bar leaves while it held focus, land on the header checkbox.
  const hadSelection = useRef(false);
  useEffect(() => {
    const has = selection.keys.size > 0;
    if (hadSelection.current && !has && (document.activeElement === document.body || document.activeElement === null)) {
      (selectAllRef.current ?? mainContent())?.focus();
    }
    hadSelection.current = has;
  }, [selection.keys]);

  /** Leave Select mode: the checkboxes go and so does the selection. */
  function exitSelectMode(): void {
    setSelectMode(false);
    clearSelection();
    selectToggleRef.current?.focus();
  }

  function openAdd(): void {
    editorFocus.capture();
    setEditing(null);
    setCarryOver(undefined);
    setActionError(null);
    setFormOpen(true);
  }

  /** Close the add form and open the receipt scanner in its place. */
  function scanInstead(): void {
    setFormOpen(false);
    receiptFromForm.current = true;
    setReceiptOpenRequest((request) => request + 1);
  }

  useEffect(() => {
    if (addRequest === undefined || lastAddRequest.current === addRequest || data.loading) return;
    lastAddRequest.current = addRequest;
    openAdd();
    onAddRequestHandled?.();
  }, [addRequest, data.loading]);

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
    setCarryOver(undefined);
    setActionError(null);
    setFormOpen(true);
  }

  function openDetails(transaction: Transaction): void {
    const active = document.activeElement;
    detailsOpener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setActionError(null);
    setDetailsId(transaction.id);
  }

  // TransactionDetails unmounts on close. Its opener is inert until the
  // modal has left the DOM, including when Edit needs to capture that opener.
  const editAfterClose = useRef<Transaction | null>(null);
  useEffect(() => {
    if (detailsId !== null) return;
    const opener = detailsOpener.current;
    const pendingEdit = editAfterClose.current;
    detailsOpener.current = null;
    editAfterClose.current = null;
    if (opener) (opener.isConnected ? opener : mainContent())?.focus();
    if (pendingEdit) openEdit(pendingEdit);
  }, [detailsId]);

  /** What the details sheet calls the row: the payee, the transfer route, or the category. */
  function detailsName(transaction: Transaction): string {
    if (transaction.memo !== undefined && transaction.memo.trim() !== '') return transaction.memo;
    if (transaction.transferId !== undefined) {
      const partner = partnerOf(transaction);
      const here = data.accounts.find((a) => a.id === transaction.accountId)?.name ?? 'Unknown account';
      const there = partner === undefined ? undefined : data.accounts.find((a) => a.id === partner.accountId)?.name;
      if (there === undefined) return 'Transfer';
      return transaction.amount.isNegative() ? `${here} → ${there}` : `${there} → ${here}`;
    }
    if (transaction.kind === 'openingBalance') return 'Opening balance';
    const category = data.categories.find((c) => c.id === transaction.categoryId)?.name;
    return category ?? (transaction.kind === 'income' ? 'Income' : 'Spending');
  }

  const lastDetailsRequest = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (detailsRequest === undefined) { lastDetailsRequest.current = undefined; return; }
    if (lastDetailsRequest.current === detailsRequest || data.loading) return;
    lastDetailsRequest.current = detailsRequest;
    const t = data.transactions.find((row) => row.id === detailsRequest);
    if (t !== undefined) {
      if (isPhone) setDetailsId(t.id);
      else openEdit(t);
    }
    onDetailsRequestHandled?.();
  }, [detailsRequest, data.loading]);

  /** Close the editor (cancelled or saved) and return focus to what opened it. */
  function closeForm(): void {
    setFormOpen(false);
    setEditing(null);
    setCarryOver(undefined);
    editorFocus.restore(() => addButtonRef.current);
  }

  async function handleSubmit(values: TransactionFormValues, submit: { readonly addAnother: boolean }): Promise<void> {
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
    } else {
      // The row and its categorization record are one write.
      await saveTransaction(store, editing !== null ? editing.id : null, {
        accountId: values.accountId,
        date: values.date,
        amount: values.amount,
        kind: values.kind,
        status: values.status,
        ...(values.categoryId !== '' ? { categoryId: values.categoryId } : {}),
        ...(values.memo !== '' ? { memo: values.memo } : {}),
        ...(values.splits !== undefined ? { splits: values.splits } : {}),
        ...(values.attachment !== undefined ? { attachment: values.attachment } : {}),
      });
    }
    await data.reload();
    if (!submit.addAnother) {
      closeForm();
      return;
    }
    // Keep the editor open for the next entry with the same account, date,
    // type and status; announce the save without moving focus off the form.
    setCarryOver(
      values.mode === 'transfer'
        ? { mode: 'transfer', accountId: values.fromAccountId, toAccountId: values.toAccountId, date: values.date, kind: 'expense', status: values.status }
        : { mode: 'single', accountId: values.accountId, toAccountId: '', date: values.date, kind: values.kind, status: values.status },
    );
    setEntryCount((count) => count + 1);
    notify(values.memo !== '' ? `Added “${values.memo}”. Ready for the next one.` : 'Added. Ready for the next one.');
  }

  /** Put a deleted set back; focus the first restored row. */
  async function undo(entry: PendingUndo): Promise<void> {
    if (pendingUndo.current !== entry || entry.running) return;
    entry.running = true;
    try {
      await restoreEntries(store, entry.snapshot);
      // Only a successful restore spends the snapshot; a failure keeps it so
      // Undo (or Ctrl/Cmd+Z) can try again.
      pendingUndo.current = null;
      toast.dismiss(entry.toastId);
      await data.reload();
      setFocusRequest({ kind: 'ids', ids: new Set(entry.snapshot.entries.map((e) => e.transaction.id)) });
      toast.show({ message: `Restored ${records(entry.snapshot.entries.length)}.` });
    } catch (err) {
      entry.running = false;
      notify(err instanceof Error ? err.message : String(err));
      if (document.activeElement === document.body || document.activeElement === null) mainContent()?.focus();
    }
  }

  /** Show `message` on the toast, with the pending Undo (if any) kept on it. */
  function showUndoToast(entry: PendingUndo, message: string): void {
    entry.toastId = toast.show({
      message,
      action: { label: 'Undo', onAction: () => void undo(entry) },
      onClose: (reason) => {
        // Replacement by another message keeps the Undo; only the 10 s timeout
        // or a dismissal ends it. A later delete supersedes it in `offerUndo`.
        if ((reason === 'timeout' || reason === 'dismissed') && pendingUndo.current === entry) {
          pendingUndo.current = null;
        }
      },
    });
  }

  /** A non-delete message: it must not destroy a pending Undo. */
  function notify(message: string): void {
    const pending = pendingUndo.current;
    if (pending === null) toast.show({ message });
    else showUndoToast(pending, message);
  }

  /** Offer Undo for a delete that has already happened. One pending Undo at a time. */
  function offerUndo(snapshot: DeletionSnapshot, message: string): void {
    // A second delete finalises the earlier one: it is simply superseded.
    const entry: PendingUndo = { snapshot, toastId: 0, running: false };
    pendingUndo.current = entry;
    showUndoToast(entry, message);
  }

  /** The index on this page of the first row in `rows`: where focus goes after they leave. */
  function anchorIndexOf(rows: readonly Transaction[]): number {
    const ids = new Set(rows.map((t) => t.id));
    const index = pageRows.findIndex((t) => ids.has(t.id));
    return index < 0 ? 0 : index;
  }

  function deletedMessage(snapshot: DeletionSnapshot): string {
    const rows = snapshot.entries.map((e) => e.transaction);
    const first = rows[0];
    const isOneTransfer = first?.transferId !== undefined && rows.every((t) => t.transferId === first.transferId);
    if (first !== undefined && (rows.length === 1 || isOneTransfer)) {
      return isOneTransfer
        ? `Deleted transfer “${payeeOf(first)}” (${formatDate(String(first.date))}), both sides.`
        : `Deleted “${payeeOf(first)}” (${formatDate(String(first.date))}).`;
    }
    return `Deleted ${records(rows.length)}.`;
  }

  /** Delete now (one entry, or a confirmed bulk set) and offer Undo. */
  async function deleteNow(target: DeletionSelection, rows: readonly Transaction[]): Promise<boolean> {
    const anchor = anchorIndexOf(rows);
    const snapshot = await deleteEntries(store, target);
    await data.reload();
    setFocusRequest({ kind: 'index', index: anchor });
    offerUndo(snapshot, deletedMessage(snapshot));
    return true;
  }

  // One row delete at a time: Undo keeps only the latest, so a second press mid-delete must not stack.
  const deletingRow = useRef(false);

  /** A row's Delete: no confirmation — Undo is the safety net. Resolves true when it deleted. */
  async function deleteRow(transaction: Transaction): Promise<boolean> {
    if (deletingRow.current) return false;
    deletingRow.current = true;
    setActionError(null);
    const partner = partnerOf(transaction);
    const rows = partner !== undefined ? [transaction, partner] : [transaction];
    try {
      return await deleteNow(
        transaction.transferId !== undefined ? { transferIds: [transaction.transferId] } : { ids: [transaction.id] },
        rows,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      deletingRow.current = false;
    }
  }

  function requestBulkDelete(): void {
    if (resolved.entries.length === 0) return;
    if (resolved.entries.length === 1) {
      void deleteSelected();
      return;
    }
    setBulkError(null);
    setConfirmingBulk(true);
  }

  async function deleteSelected(): Promise<void> {
    setBulkBusy(true);
    setBulkError(null);
    try {
      await deleteNow(resolved.deletion, resolved.rows);
      clearSelection();
      setConfirmingBulk(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (confirmingBulk) setBulkError(message);
      else setActionError(message);
    } finally {
      setBulkBusy(false);
    }
  }

  async function categorizeSelected(categoryId: string): Promise<void> {
    const plan = planBulkCategorize(resolved.rows);
    if (plan.ids.length === 0) {
      notify(categorizeSummary(0, plan));
      return;
    }
    setBulkBusy(true);
    setActionError(null);
    try {
      const count = await categorizeTransactions(store, plan.ids, categoryId);
      await data.reload();
      // The open form was built from the row as it was; saving it would write
      // those old values back over the new category. Rebuild it from storage.
      let message = categorizeSummary(count, plan);
      if (formOpen && editing !== null && plan.ids.includes(editing.id)) {
        const fresh = await store.transactions.get(editing.id);
        if (fresh !== undefined) {
          setEditing(fresh);
          setReloadCount((n) => n + 1);
          message += ' The row you were editing was reloaded with the new category; any unsaved edits to it were discarded.';
        }
      }
      notify(message);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkBusy(false);
    }
  }

  /** After an accepted suggestion: reload, and rebuild an open edit of that row so it cannot write the old category back. */
  async function suggestionSaved(id: string): Promise<void> {
    await data.reload();
    if (formOpen && editing !== null && editing.id === id) {
      const fresh = await store.transactions.get(id);
      if (fresh !== undefined) {
        setEditing(fresh);
        setReloadCount((n) => n + 1);
      }
    }
  }

  function changeSingleKey(enabled: boolean): void {
    setSingleKey(enabled);
    saveSingleKeyShortcuts(enabled);
  }

  const findTransaction = (id: string): Transaction | undefined => data.transactions.find((t) => t.id === id);

  useLedgerShortcuts(
    {
      focusSearch: () => {
        searchRef.current?.focus();
        searchRef.current?.select();
      },
      addTransaction: openAdd,
      toggleRow: (id) => {
        const t = findTransaction(id);
        if (t !== undefined) selection.toggle(t);
      },
      editRow: (id) => {
        const t = findTransaction(id);
        if (t !== undefined) openEdit(t);
      },
      deleteRow: (id) => {
        const t = findTransaction(id);
        if (t !== undefined) void deleteRow(t);
      },
      escape: () => {
        if (isPhone && selectMode) {
          exitSelectMode();
          return true;
        }
        if (selection.keys.size === 0) return false;
        clearSelection();
        return true;
      },
      undo: () => {
        const pending = pendingUndo.current;
        if (pending === null) return false;
        void undo(pending);
        return true;
      },
      openHelp: () => setHelpOpen(true),
    },
    { singleKey, blocked: formOpen, rows: () => ledgerRef.current },
  );

  async function exportCsv(): Promise<void> {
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
      await download(filename, text, 'text/csv;charset=utf-8');
      // Phone: a toast, so the list does not move; the caution stays in it.
      if (isPhone) notify(`Exported ${records(result.total)}. CSV is not a backup.`);
      else {
        setExportStatus(
          `${result.total} matching ${result.total === 1 ? 'record' : 'records'} exported to ${filename}. CSV is spreadsheet data, not a backup.`,
        );
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  const filtersActive = hasActiveFilters(query);
  const allOnPageSelected = pageRows.length > 0 && selectedOnPage === pageRows.length;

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
          {...(isPhone ? {} : { guidance: 'Record your first transaction. Your balances and reports are built from these records.' })}
          action={
            // Phone: adding has its own screen; this page is the list.
            <Button variant="primary" onClick={isPhone ? () => void navigate('/add') : openAdd}>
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
          {...(isPhone ? {} : { guidance: 'Your ledger has transactions, but none match the current search and filters.' })}
          action={<Button onClick={() => patchQuery(CLEARED_FILTERS)}>{isPhone ? 'Clear filters' : 'Clear all filters'}</Button>}
        />
      );
    }

    const columns = (selecting ? 1 : 0) + (isPhone ? 2 : isNarrow ? 4 : 6);
    const renderRow = (item: TransactionListItem): ReactElement => {
      const t = item.transaction;
      const payee = payeeOf(t);
      const selected = selection.has(t);
      const route = routeOf(item);
      return (
        <TR key={t.id} data-ledger-row={t.id} className={selected ? 'txn-row--selected' : undefined}>
          {selecting && (
            <TD className="txn-cell--select">
              {/* On a phone in Select mode the label covers the row, so a tap anywhere toggles it. */}
              <label className="txn-check-hit">
                <input
                  type="checkbox"
                  className="txn-check"
                  aria-label={`Select ${payee}, ${formatDate(String(t.date))}, ${formatMoney(t.amount, 'signed')}`}
                  checked={selected}
                  onChange={() => selection.toggle(t)}
                />
              </label>
            </TD>
          )}
          {!isPhone && <TD className="txn-cell--date num"><DateText value={String(t.date)} /></TD>}
          <TD className={isPhone ? 'txn-cell--payee txn-cell--with-avatar' : 'txn-cell--payee'}>
            {/* The redesign's Activity rows open with the payee's initial in a round tile; decorative. */}
            {isPhone && (
              <span className={`txn-avatar m-tint--${billTint(route ?? payee)}`} aria-hidden="true">
                {initialOf(route ?? payee)}
              </span>
            )}
            <button
              type="button"
              className="txn-cell__link"
              data-row-focus=""
              onClick={() => (isPhone ? openDetails(t) : openEdit(t))}
              aria-label={`Edit ${payee}`}
            >
              {isPhone && route !== undefined ? route : payee}
            </button>
            {isPhone && (t.status === 'pending' || categoryKindOf(t) === 'needs') && (
              <span className="txn-badges">
                {t.status === 'pending' && <span className="txn-badge txn-badge--pending">Pending</span>}
                {categoryKindOf(t) === 'needs' && <span className="txn-badge txn-badge--review">Review</span>}
              </span>
            )}
            {!isPhone && route !== undefined && <span className="txn-cell__route">{route}</span>}
            {!isPhone && t.status === 'pending' && <span className="txn-pending">Pending</span>}
            {isNarrow && <PhoneDetail item={item} categories={data.categories} />}
          </TD>
          {!isNarrow && (
            <TD className="txn-cell--category">
              <CategoryCell transaction={t} categories={data.categories} />
            </TD>
          )}
          {!isNarrow && (
            <TD className="txn-cell--account" title={item.account?.name}>
              {item.account?.name ?? '—'}
            </TD>
          )}
          <TD className="txn-cell--amount" numeric={true}>
            <MoneyText value={t.amount} tone={amountTone(t)} sign="signed" align="right" quietCode={isPhone} />
          </TD>
          {!isPhone && (
            <TD className="txn-cell--actions">
              {/* Mouse only: keyboard users press Delete on the row (two Tab stops per row). */}
              <Button
                size="sm"
                variant="ghost"
                className="txn-row__delete"
                tabIndex={-1}
                aria-label={`Delete ${payee} ${formatDate(String(t.date))}`}
                onClick={() => void deleteRow(t)}
              >
                Delete
              </Button>
            </TD>
          )}
        </TR>
      );
    };

    return (
      <div className="txn-ledger" ref={ledgerRef}>
        <Table stickyHeader={true}>
          <THead>
            <tr>
              {selecting && (
                <TH className="txn-cell--select" width="36px">
                  {isPhone ? (
                    <span className="txn-visually-hidden">Select</span>
                  ) : (
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      className="txn-check"
                      aria-label="Select all on this page"
                      checked={allOnPageSelected}
                      onChange={() => selection.setMany(pageRows, !allOnPageSelected)}
                    />
                  )}
                </TH>
              )}
              {!isPhone && <TH className="txn-th--date">Date</TH>}
              <TH>Payee / memo</TH>
              {!isNarrow && <TH className="txn-th--category">Category</TH>}
              {!isNarrow && <TH className="txn-th--account">Account</TH>}
              <TH numeric={true} className="txn-th--amount">
                Amount
              </TH>
              {!isPhone && (
                <TH className="txn-th--actions">
                  <span className="txn-visually-hidden">Actions</span>
                </TH>
              )}
            </tr>
          </THead>
          {isPhone ? (
            // Sorted by size, the board shows one list under "Largest first" (or "Smallest first") and the month.
            (query.sort === 'largest' || query.sort === 'smallest'
              ? [{
                  date: query.sort,
                  label: `${query.sort === 'largest' ? 'Largest' : 'Smallest'} first${(() => {
                    const m = wholeMonthOf(query);
                    return m === undefined ? '' : ` · ${monthLabel(m)}`;
                  })()}`,
                  items: result.items,
                }]
              : groupByDay(result.items, (item) => String(item.transaction.date), localIsoDate(now()))).map((group) => (
              <TBody key={group.date}>
                <tr className="txn-day">
                  <th colSpan={columns} scope="rowgroup">
                    <h2 className="txn-day__title">{group.label}</h2>
                  </th>
                </tr>
                {group.items.map(renderRow)}
              </TBody>
            ))
          ) : (
            <TBody>{result.items.map(renderRow)}</TBody>
          )}
        </Table>
      </div>
    );
  }

  const bulkNet = selectionNet(resolved.rows);
  const capturePanel = isNativeApp() && (
    <CapturedSpendingPanel store={store} accounts={data.accounts} categories={data.categories} reload={data.reload}
      openRequest={captureTap} hideTrigger={isPhone} returnFocus={() => moreButtonRef.current} onCountChange={setCaptureCount} />
  );

  // Phone: Select / Done is an icon in the filters row, once there are rows to select.
  const canSelect = isPhone && !data.loading && data.error === null && !result.isEmptySource && !result.isEmptyByFilter;
  const selectToggle = canSelect
    ? <IconButton ref={selectToggleRef} label={selectMode ? 'Done' : 'Select'} icon={selectMode ? Check : ListChecks}
        onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))} />
    : null;

  return (
    <>
      <PageHeader
        title={isPhone ? 'Activity' : 'Transactions'}
        {...(isPhone ? {} : { context: `${result.total} ${result.total === 1 ? 'record' : 'records'}${filtersActive ? ' · filtered' : ''}` })}
        actions={
          <>
            {!isPhone && <Button ref={importButtonRef} variant="ghost" aria-haspopup="dialog" onClick={() => setImportChooserOpen(true)}>Import</Button>}
            <ReceiptScanPanel store={store} accounts={data.accounts} categories={data.categories} reload={data.reload}
              openRequest={receiptOpenRequest} onType={openAdd} hideTrigger={isPhone} triggerVariant="ghost"
              returnFocus={receiptFocus} />
            {!isPhone && capturePanel}
            {/* Phone (board: Activity): Search, Export, then Filter and sort, all icons. */}
            {isPhone && <IconButton label="Search transactions" icon={Search} aria-expanded={phoneSearchOpen}
              onClick={() => setPhoneSearchOpen((v) => !v)} />}
            {isPhone && <IconButton label={exporting ? 'Preparing export' : 'Export transactions'} icon={Download}
              disabled={data.loading || data.error !== null || exporting} onClick={() => void exportCsv()} />}
            {isPhone
              ? <IconButton ref={moreButtonRef} label="Filter and sort" icon={SlidersHorizontal} className="txn-filter-sort"
                  aria-haspopup="dialog" onClick={() => setFilterSheetOpen(true)} />
              : <Button ref={moreButtonRef} variant="ghost" className="txn-more" aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>More</Button>}
            {/* The phone bar's raised Add opens the same add-by-typing form, so the header drops its copy there. */}
            {!isPhone && (
              <Button
                ref={addButtonRef}
                variant="primary"
                aria-keyshortcuts={singleKey ? 'n' : undefined}
                onClick={openAdd}
              >
                Add transaction
              </Button>
            )}
          </>
        }
      />

      {isPhone && capturePanel}

      <Dialog open={importChooserOpen} label="Import transactions" onDismiss={() => setImportChooserOpen(false)} finalFocus={triggerFocus}>
        <h2 className="meridian-dialog__title">Import transactions</h2>
        {/* Phone: no hints. Each import panel still says the file is read on this device, and the statement
            button keeps its full name for assistive technology. */}
        <div className="meridian-dialog__body txn-action-choices">
          <div className="txn-choice">
            <Button {...(isPhone ? {} : { 'aria-describedby': 'txn-import-csv-hint' })} onClick={() => { setImportChooserOpen(false); setCsvOpenRequest((request) => request + 1); }}>CSV</Button>
            {!isPhone && <p id="txn-import-csv-hint" className="txn-choice__hint">A spreadsheet export from your bank or another app.</p>}
          </div>
          <div className="txn-choice">
            <Button {...(isPhone ? { 'aria-label': 'Bank statement (OFX, QFX or QIF)' } : { 'aria-describedby': 'txn-import-statement-hint' })} onClick={() => { setImportChooserOpen(false); setStatementOpenRequest((request) => request + 1); }}>
              {isPhone ? 'Bank statement' : 'Bank statement (OFX, QFX or QIF)'}
            </Button>
            {!isPhone && <p id="txn-import-statement-hint" className="txn-choice__hint">A statement file from online banking.</p>}
          </div>
          <p className="txn-choice__hint">The file is read on this device and is not uploaded.</p>
        </div>
        <div className="meridian-dialog__actions">
          {isPhone
            ? <IconButton label="Cancel" icon={X} onClick={() => setImportChooserOpen(false)} />
            : <Button variant="ghost" onClick={() => setImportChooserOpen(false)}>Cancel</Button>}
        </div>
      </Dialog>
      <ImportCsvPanel store={store} accounts={data.accounts} reload={data.reload} openRequest={csvOpenRequest} returnFocus={triggerFocus} />
      <ImportStatementPanel store={store} accounts={data.accounts} reload={data.reload} openRequest={statementOpenRequest} returnFocus={triggerFocus} />

      <Dialog open={moreOpen} label="More actions" onDismiss={() => setMoreOpen(false)} finalFocus={() => moreButtonRef.current}>
        <h2 className={isPhone ? 'meridian-dialog__title meridian-visually-hidden' : 'meridian-dialog__title'}>More actions</h2>
        <div className="meridian-dialog__body txn-action-choices">
          {isPhone && (
            <>
              <Button aria-haspopup="dialog" onClick={() => { setMoreOpen(false); setImportChooserOpen(true); }}>Import</Button>
              <Button aria-haspopup="dialog" onClick={() => { setMoreOpen(false); receiptFromForm.current = false; setReceiptOpenRequest((request) => request + 1); }}>Scan receipt</Button>
              {isNativeApp() && <Button aria-haspopup="dialog" onClick={() => { setMoreOpen(false); setCaptureTap(`more-${Date.now()}`); }}>
                {captureCount > 0 ? `Captured spending (${captureCount})` : 'Captured spending'}
              </Button>}
            </>
          )}
          {!isPhone && (
            <Button disabled={data.loading || data.error !== null || exporting} onClick={() => { setMoreOpen(false); void exportCsv(); }}>
              {exporting ? 'Preparing CSV…' : 'Export CSV'}
            </Button>
          )}
          <Button aria-haspopup="dialog" disabled={data.loading || data.error !== null}
            onClick={() => { setMoreOpen(false); suggestFromMore.current = true; setSuggestRows(pageRows.filter((t) => isCategorizable(t) && t.categoryId === undefined)); }}>
            {isPhone ? 'Suggest categories' : 'Suggest categories for uncategorized rows'}
          </Button>
          <Button className="txn-shortcuts-trigger" variant="ghost" aria-keyshortcuts={singleKey ? '?' : undefined} onClick={() => { setMoreOpen(false); setHelpOpen(true); }}>Shortcuts</Button>
        </div>
        <div className="meridian-dialog__actions">
          {isPhone
            ? <IconButton label="Close" icon={X} onClick={() => setMoreOpen(false)} />
            : <Button variant="ghost" onClick={() => setMoreOpen(false)}>Close</Button>}
        </div>
      </Dialog>

      {exportStatus !== null && <p role="status">{exportStatus}</p>}
      {exportError !== null && <ErrorNote title="CSV export failed" detail={exportError} />}

      {formOpen && (
        <div className="txn-form-host" ref={formHostRef} tabIndex={-1}>
          <div className="txn-add-heading">
            <h2 className="txn-form-host__title">
              {editing === null
                ? 'Add transaction'
                : editing.transferId !== undefined
                  ? 'Edit transfer'
                  : 'Edit transaction'}
            </h2>
            {editing === null && (isPhone
              ? <IconButton label="Scan a receipt instead" icon={ScanLine} aria-haspopup="dialog" onClick={scanInstead} />
              : <Button className="txn-scan-instead" aria-haspopup="dialog" onClick={scanInstead}>Scan a receipt instead</Button>)}
          </div>
          <TransactionForm
            key={`${editing?.id ?? `new-${entryCount}`}:${reloadCount}`}
            accounts={data.accounts}
            categories={data.categories}
            {...(editing !== null ? { editing } : {})}
            {...(transferPartner !== undefined ? { transferPartner } : {})}
            {...(editing !== null && editingAttachment?.transactionId === editing.id ? { attachment: editingAttachment } : {})}
            {...(carryOver !== undefined ? { carryOver } : {})}
            onCancel={closeForm}
            {...(editing !== null
              ? {
                  onDelete: () => {
                    // Close only once deleted, so a failed delete keeps the person's edits.
                    void deleteRow(editing).then((deleted) => { if (deleted) closeForm(); });
                  },
                }
              : {})}
            {...(editing !== null ? { onMakeRepeating: () => setRepeatFrom(editing) } : {})}
            onSubmit={handleSubmit}
          />
        </div>
      )}
      {detailsId !== null && (() => {
        const t = data.transactions.find((row) => row.id === detailsId);
        if (t === undefined) return null;
        return (
          <TransactionDetails
            transaction={t}
            name={detailsName(t)}
            accountName={data.accounts.find((a) => a.id === t.accountId)?.name ?? 'Unknown account'}
            categories={data.categories}
            accounts={data.accounts}
            onEdit={() => { editAfterClose.current = t; setDetailsId(null); }}
            onClose={() => setDetailsId(null)}
            {...(detailsAttachment !== undefined && detailsAttachment.transactionId === t.id ? { attachment: detailsAttachment } : {})}
            onCategoryChange={async (categoryId) => {
              await categorizeTransaction(store, t, categoryId);
              await data.reload();
            }}
            onCreateCategory={async (categoryName) => {
              const id = `category-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;
              await store.categories.create(createCategory({ id, name: categoryName }));
              await data.reload();
              return id;
            }}
            onNoteChange={async (note) => {
              await saveTransactionNote(store, t.id, note);
              await data.reload();
            }}
            onSave={async (draft) => {
              await saveTransaction(store, t.id, draft);
              await data.reload();
            }}
            onDelete={async () => {
              // The page's delete offers Undo; the sheet closes once the row is gone.
              if (await deleteRow(t)) setDetailsId(null);
              else throw new Error('That transaction could not be deleted. Try again.');
            }}
          />
        );
      })()}
      {repeatFrom !== null && (
        <RecurringItemDialog seed={seedFromTransaction(repeatFrom)} accounts={data.accounts} categories={data.categories} onClose={() => setRepeatFrom(null)} />
      )}

      {actionError !== null && (
        <ErrorNote title="That change didn't save" detail={actionError} />
      )}

      <FiltersBar
        ref={searchRef}
        query={query}
        patchQuery={patchQuery}
        accounts={data.accounts}
        categories={data.categories}
        {...(selectToggle !== null && !isPhone ? { trailing: selectToggle } : {})}
        phoneSearchOpen={phoneSearchOpen}
        phoneSheetOpen={filterSheetOpen}
        onPhoneSheetClose={() => setFilterSheetOpen(false)}
        phoneFiltersButton={() => moreButtonRef.current}
        resultCount={result.total}
        phoneMoreActions={
          <Button className="txn-more" aria-haspopup="dialog" onClick={() => { setFilterSheetOpen(false); setMoreOpen(true); }}>
            More actions
          </Button>
        }
      />

      {isPhone && !data.loading && data.error === null && !result.isEmptySource && (
        <ActivityShowBar counts={result.counts} query={query} patchQuery={patchQuery} today={now()}
          {...(selectToggle !== null ? { trailing: selectToggle } : {})} />
      )}

      {selection.keys.size > 0 && (
        <BulkBar
          count={resolved.entries.length}
          rows={resolved.rows}
          categories={data.categories}
          busy={bulkBusy}
          onCategorize={(categoryId) => void categorizeSelected(categoryId)}
          onSuggest={() => { suggestFromMore.current = false; setSuggestRows(resolved.rows); }}
          onDelete={requestBulkDelete}
          onClear={() => {
            clearSelection();
            selectAllRef.current?.focus();
          }}
        />
      )}

      {selectToggle !== null && selectMode && (
        <div className="txn-selectbar">
          <label className="txn-selectbar__all">
            <input
              ref={selectAllRef}
              type="checkbox"
              className="txn-check"
              checked={allOnPageSelected}
              onChange={() => selection.setMany(pageRows, !allOnPageSelected)}
            />
            Select all on this page
          </label>
        </div>
      )}

      {renderBody()}

      <CategorySuggestions
        open={suggestRows !== null}
        rows={suggestRows ?? []}
        categories={data.categories}
        store={store}
        onClose={() => setSuggestRows(null)}
        onSaved={suggestionSaved}
        {...(suggestFromMore.current ? { finalFocus: () => moreButtonRef.current } : {})}
      />

      <ConfirmDialog
        open={confirmingBulk}
        title={`Delete ${records(resolved.rows.length)}?`}
        confirmLabel={isPhone ? 'Delete' : `Delete ${records(resolved.rows.length)}`}
        busy={bulkBusy}
        error={bulkError}
        onCancel={() => setConfirmingBulk(false)}
        onConfirm={() => void deleteSelected()}
      >
        <p>
          {[
            resolved.entries.length - resolved.transfers > 0 &&
              `${resolved.entries.length - resolved.transfers} ${resolved.entries.length - resolved.transfers === 1 ? 'transaction' : 'transactions'}`,
            resolved.transfers > 0 &&
              `${resolved.transfers} ${resolved.transfers === 1 ? 'transfer' : 'transfers'} (both sides of each)`,
          ]
            .filter(Boolean)
            .join(' and ')}
          {bulkNet !== null && (
            <>
              {' · net '}
              <MoneyText value={bulkNet} sign="signed" />
            </>
          )}
        </p>
        {!isPhone && <p>You can undo this straight after.</p>}
      </ConfirmDialog>

      <ShortcutSheet
        open={helpOpen}
        singleKey={singleKey}
        onSingleKeyChange={changeSingleKey}
        onClose={() => setHelpOpen(false)}
      />

      {!data.loading && data.error === null && result.total > 0 && isPhone && (
        <div className="txn-pagination txn-pagination--phone">
          <IconButton label="Previous" icon={ChevronLeft} disabled={!result.hasPrev} onClick={() => patchQuery({ page: result.page - 1 })} />
          <span className="txn-pagination__summary num">Page {result.page} of {result.pageCount}</span>
          <IconButton label="Next" icon={ChevronRight} disabled={!result.hasNext} onClick={() => patchQuery({ page: result.page + 1 })} />
        </div>
      )}

      {!data.loading && data.error === null && result.total > 0 && !isPhone && (
        <div className="txn-pagination">
          <span className="txn-pagination__summary num">
            {result.total} {result.total === 1 ? 'record' : 'records'} · page {result.page} of{' '}
            {result.pageCount}
          </span>
          <div className="txn-pagination__controls">
            <SelectField
              label="Rows per page"
              value={String(query.pageSize)}
              onChange={(e) => patchQuery({ pageSize: Number(e.target.value) })}
              options={PAGE_SIZES.map((size) => ({ value: String(size), label: String(size) }))}
            />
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
