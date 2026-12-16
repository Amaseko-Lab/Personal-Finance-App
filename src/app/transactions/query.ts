/**
 * The transaction read/query layer — the single place the transaction UI's
 * search, filtering, ordering and pagination rules live.
 *
 * It is **pure**: it takes the transaction set the Store returned plus the
 * account index, and produces a deterministic page of rows. No SQL, no React,
 * no store access — so the rules are unit-testable in isolation and the screen
 * stays a rendering concern.
 *
 * Ordering is *total*, not merely "by date": ties on `date` break on `id`
 * ascending. Pagination over a non-total order can repeat or drop rows between
 * pages; a total order cannot.
 */

import type { Account } from '../../domain/ledger/account';
import type {
  Transaction,
  TransactionKind,
  TransactionStatus,
} from '../../domain/ledger/transaction';

/** Filter on whether a row is part of an internal transfer. */
export type TransferScope = 'all' | 'only' | 'exclude';
/** Filter on the sign of the amount: money in (positive) vs money out (negative). */
export type AmountDirection = 'all' | 'in' | 'out';
/** Row order: newest first (the default), oldest first, or by size of the amount. */
export type TransactionSort = 'newest' | 'oldest' | 'largest' | 'smallest';

export const TRANSACTION_SORTS: readonly TransactionSort[] = ['newest', 'oldest', 'largest', 'smallest'];

export interface TransactionQuery {
  /** Free-text search across payee/memo, category, account, kind, status, date, amount. */
  readonly search: string;
  /** `''` means every account. */
  readonly accountId: string;
  /** Empty array means every kind. */
  readonly kinds: readonly TransactionKind[];
  readonly transfer: TransferScope;
  readonly direction: AmountDirection;
  /** Inclusive `YYYY-MM-DD`, or `''` for unbounded. */
  readonly fromDate: string;
  readonly toDate: string;
  /** `''` means both cleared and pending. */
  readonly status: TransactionStatus | '';
  /**
   * `''` means every category; {@link UNCATEGORIZED_FILTER} means un-split rows
   * with no category; any other value matches a row whose own category, or any
   * split child's category, is that id (roadmap Stage 14 report drill).
   */
  readonly categoryId?: string;
  /** Row order; missing means newest first. */
  readonly sort?: TransactionSort;
  /**
   * Size of the amount, either sign, as a plain decimal ("12.50"); `''` or
   * missing means no bound. Both ends are inclusive.
   */
  readonly amountFrom?: string;
  readonly amountTo?: string;
  /** 1-based. */
  readonly page: number;
  readonly pageSize: number;
}

export const PAGE_SIZE = 25;

/** The `categoryId` filter value for un-split income and expense rows that carry no category. */
export const UNCATEGORIZED_FILTER = 'none';

/** True when `transaction` belongs to the category filter value. */
export function matchesCategory(transaction: Transaction, categoryId: string): boolean {
  if (categoryId === '') return true;
  if (categoryId === UNCATEGORIZED_FILTER) {
    // Transfers and opening balances never take a category, so they are never "missing" one.
    return (
      transaction.splits.length === 0 &&
      transaction.categoryId === undefined &&
      transaction.transferId === undefined &&
      transaction.kind !== 'openingBalance'
    );
  }
  if (transaction.splits.length > 0) return transaction.splits.some((split) => split.categoryId === categoryId);
  return transaction.categoryId === categoryId;
}

export const DEFAULT_QUERY: TransactionQuery = {
  search: '',
  accountId: '',
  kinds: [],
  transfer: 'all',
  direction: 'all',
  fromDate: '',
  toDate: '',
  status: '',
  page: 1,
  pageSize: PAGE_SIZE,
};

/** One rendered ledger row: the fact plus the accounts needed to explain it. */
export interface TransactionListItem {
  readonly transaction: Transaction;
  readonly account: Account | undefined;
  /**
   * For a transfer leg, the account on the other side of the movement. Lets the
   * row read "Checking → Savings" instead of presenting two unrelated rows.
   */
  readonly counterpartyAccount: Account | undefined;
  /** True for the outgoing (−) leg of a transfer. */
  readonly isTransferSource: boolean;
  /** True when the transaction is classified by split children rather than one category. */
  readonly isSplit: boolean;
}

export interface TransactionQueryResult {
  /** Activity chips replace status and category, retaining every other filter. */
  readonly counts: Readonly<{ all: number; pending: number; review: number }>;
  readonly items: readonly TransactionListItem[];
  /** Rows matching the filter, before pagination. */
  readonly total: number;
  /** The page actually served (clamped into range). */
  readonly page: number;
  readonly pageCount: number;
  readonly hasPrev: boolean;
  readonly hasNext: boolean;
  /** True when no transaction exists at all — distinct from "no matches". */
  readonly isEmptySource: boolean;
  /** True when the source has rows but the filter excluded all of them. */
  readonly isEmptyByFilter: boolean;
}

const KIND_LABEL: Readonly<Record<TransactionKind, string>> = {
  income: 'income',
  expense: 'expense',
  transfer: 'transfer',
  openingBalance: 'opening balance',
};

function isTransfer(transaction: Transaction): boolean {
  return transaction.transferId !== undefined;
}

/**
 * The lowercased haystack a row is searched against.
 *
 * Search is defined as a case-insensitive substring match over the fields a
 * person would actually name when looking for a transaction: memo/payee,
 * category, account name, the other account of a transfer, kind, status, date
 * the exact decimal amount, and the entry's separate Note when it has one.
 * Documented here because "what does search cover?" must have one answer.
 */
function haystack(
  transaction: Transaction,
  accountName: string,
  counterpartyName: string,
  note: string,
): string {
  return [
    transaction.memo ?? '',
    note,
    transaction.categoryId ?? '',
    accountName,
    counterpartyName,
    KIND_LABEL[transaction.kind],
    transaction.status,
    String(transaction.date),
    transaction.amount.toDecimalString(),
  ]
    .join(' ')
    .toLowerCase();
}

function buildCounterpartyIndex(
  transactions: readonly Transaction[],
  accountsById: ReadonlyMap<string, Account>,
): ReadonlyMap<string, Account> {
  // For each transferId, remember each leg's account so a leg can name the other side.
  const legsByTransfer = new Map<string, string[]>();
  for (const tx of transactions) {
    if (tx.transferId === undefined) continue;
    const legs = legsByTransfer.get(tx.transferId) ?? [];
    legs.push(tx.accountId);
    legsByTransfer.set(tx.transferId, legs);
  }
  const counterpartyByTransfer = new Map<string, string>();
  for (const [transferId, accountIds] of legsByTransfer) {
    if (accountIds.length === 2) {
      counterpartyByTransfer.set(`${transferId}:${accountIds[0]}`, accountIds[1]!);
      counterpartyByTransfer.set(`${transferId}:${accountIds[1]}`, accountIds[0]!);
    }
  }
  const result = new Map<string, Account>();
  for (const [key, otherAccountId] of counterpartyByTransfer) {
    const account = accountsById.get(otherAccountId);
    if (account !== undefined) result.set(key, account);
  }
  return result;
}

/** Deterministic total order: newest first, ties broken by ascending id. */
export function compareTransactions(a: Transaction, b: Transaction): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1; // date DESC
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1; // id ASC
}

const AMOUNT_RE = /^\d{1,13}(\.\d{1,2})?$/;

/** A plain decimal amount as minor units, or undefined when it is empty or not a number. */
export function amountBound(value: string | undefined): bigint | undefined {
  const text = (value ?? '').trim().replace(/,/g, '');
  if (!AMOUNT_RE.test(text)) return undefined;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function sizeOf(transaction: Transaction): bigint {
  const minor = transaction.amount.minorUnits;
  return minor < 0n ? -minor : minor;
}

/** The order for a sort choice; every choice ends on the newest-first order, so it stays total. */
export function comparatorFor(sort: TransactionSort | undefined): (a: Transaction, b: Transaction) => number {
  switch (sort) {
    case 'oldest':
      return (a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : compareTransactions(a, b));
    case 'largest':
      return (a, b) => {
        const x = sizeOf(a), y = sizeOf(b);
        return x !== y ? (x > y ? -1 : 1) : compareTransactions(a, b);
      };
    case 'smallest':
      return (a, b) => {
        const x = sizeOf(a), y = sizeOf(b);
        return x !== y ? (x < y ? -1 : 1) : compareTransactions(a, b);
      };
    default:
      return compareTransactions;
  }
}

/** The filters common to the results and all three Activity counts. */
function passesSharedFilters(
  transaction: Transaction,
  query: TransactionQuery,
): boolean {
  if (query.accountId !== '' && transaction.accountId !== query.accountId) return false;
  if (query.kinds.length > 0 && !query.kinds.includes(transaction.kind)) return false;

  const transfer = isTransfer(transaction);
  if (query.transfer === 'only' && !transfer) return false;
  if (query.transfer === 'exclude' && transfer) return false;

  if (query.direction === 'in' && !transaction.amount.isPositive()) return false;
  if (query.direction === 'out' && !transaction.amount.isNegative()) return false;

  if (query.fromDate !== '' && transaction.date < query.fromDate) return false;
  if (query.toDate !== '' && transaction.date > query.toDate) return false;

  const from = amountBound(query.amountFrom);
  const to = amountBound(query.amountTo);
  if (from !== undefined || to !== undefined) {
    const size = sizeOf(transaction);
    if (from !== undefined && size < from) return false;
    if (to !== undefined && size > to) return false;
  }

  return true;
}

/**
 * Filter → order → paginate the transaction set.
 *
 * `page` is clamped into `[1, pageCount]`, so a filter that shrinks the result
 * set can never strand the user on an empty out-of-range page.
 */
export function queryTransactions(
  transactions: readonly Transaction[],
  accounts: readonly Account[],
  query: TransactionQuery,
  /** Each entry's separate Note by transaction id, so search finds it too. */
  notes: ReadonlyMap<string, string> = new Map(),
): TransactionQueryResult {
  const accountsById = new Map(accounts.map((a) => [a.id, a] as const));
  const counterparties = buildCounterpartyIndex(transactions, accountsById);

  const needle = query.search.trim().toLowerCase();
  const counts = { all: 0, pending: 0, review: 0 };
  const matches: Transaction[] = [];
  const otherAccount = (t: Transaction) => t.transferId === undefined
    ? undefined
    : counterparties.get(`${t.transferId}:${t.accountId}`);

  for (const transaction of transactions) {
    if (!passesSharedFilters(transaction, query)) continue;
    if (needle !== '') {
      const name = accountsById.get(transaction.accountId)?.name ?? '';
      const other = otherAccount(transaction)?.name ?? '';
      if (!haystack(transaction, name, other, notes.get(transaction.id) ?? '').includes(needle)) continue;
    }

    counts.all++;
    if (transaction.status === 'pending') counts.pending++;
    if (matchesCategory(transaction, UNCATEGORIZED_FILTER)) counts.review++;

    if (query.status !== '' && transaction.status !== query.status) continue;
    if (matchesCategory(transaction, query.categoryId ?? '')) matches.push(transaction);
  }

  matches.sort(comparatorFor(query.sort));
  const total = matches.length;
  const pageSize = Math.max(1, Math.floor(query.pageSize));
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.floor(query.page)), pageCount);
  const start = (page - 1) * pageSize;

  return {
    counts,
    items: matches.slice(start, start + pageSize).map((transaction) => ({
      transaction,
      account: accountsById.get(transaction.accountId),
      counterpartyAccount: otherAccount(transaction),
      isTransferSource: transaction.amount.isNegative(),
      isSplit: transaction.splits.length > 0,
    })),
    total,
    page,
    pageCount,
    hasPrev: page > 1,
    hasNext: page < pageCount,
    isEmptySource: transactions.length === 0,
    isEmptyByFilter: transactions.length > 0 && total === 0,
  };
}

// --- URL contract --------------------------------------------------------------

/** The rows-per-page choices; anything else in a URL falls back to the default. */
export const PAGE_SIZES: readonly number[] = [25, 50, 100];

const KIND_SET: ReadonlySet<string> = new Set<TransactionKind>(['income', 'expense', 'transfer', 'openingBalance']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The `/transactions` URL params this module owns. Every other param (e.g.
 * `?seed=1`) belongs to someone else and is left alone.
 */
export const QUERY_PARAM_NAMES: readonly string[] = [
  'accountId',
  'kinds',
  'transfer',
  'direction',
  'status',
  'from',
  'to',
  'search',
  'category',
  'sort',
  'min',
  'max',
  'page',
  'size',
];

/**
 * Read a {@link TransactionQuery} from the URL — the one drill-through and
 * shareable-view contract (Stage 10, Stage 14 `category`, plus `transfer`,
 * `direction` and `size`). Unknown params are ignored and an invalid value
 * falls back to the neutral default, so a bad link shows the whole ledger
 * rather than an error.
 */
export function queryFromSearchParams(params: URLSearchParams): TransactionQuery {
  const kinds = [
    ...new Set(
      (params.get('kinds') ?? '')
        .split(',')
        .map((k) => k.trim())
        .filter((k): k is TransactionKind => KIND_SET.has(k)),
    ),
  ];
  const statusRaw = params.get('status');
  const transferRaw = params.get('transfer');
  const directionRaw = params.get('direction');
  const date = (name: string): string => {
    const value = params.get(name);
    return value !== null && ISO_DATE_RE.test(value) ? value : '';
  };
  const sortRaw = params.get('sort');
  const amount = (name: string): string => {
    const value = params.get(name);
    return value !== null && amountBound(value) !== undefined ? value : '';
  };
  const pageRaw = Number(params.get('page'));
  const sizeRaw = Number(params.get('size'));
  return {
    ...DEFAULT_QUERY,
    accountId: params.get('accountId') ?? '',
    kinds,
    transfer: transferRaw === 'only' || transferRaw === 'exclude' ? transferRaw : 'all',
    direction: directionRaw === 'in' || directionRaw === 'out' ? directionRaw : 'all',
    status: statusRaw === 'cleared' || statusRaw === 'pending' ? statusRaw : '',
    fromDate: date('from'),
    toDate: date('to'),
    search: params.get('search') ?? '',
    categoryId: params.get('category') ?? '',
    ...(sortRaw !== null && sortRaw !== 'newest' && (TRANSACTION_SORTS as readonly string[]).includes(sortRaw)
      ? { sort: sortRaw as TransactionSort }
      : {}),
    ...(amount('min') !== '' ? { amountFrom: amount('min') } : {}),
    ...(amount('max') !== '' ? { amountTo: amount('max') } : {}),
    page: Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1,
    pageSize: PAGE_SIZES.includes(sizeRaw) ? sizeRaw : PAGE_SIZE,
  };
}

/**
 * Write a query as URL params, omitting every default — so the plain ledger is
 * plain `/transactions` and a drill link names only what it filters. The order
 * is fixed, so equal queries always produce equal URLs.
 */
export function queryToSearchParams(query: TransactionQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.accountId !== '') params.set('accountId', query.accountId);
  if (query.kinds.length > 0) params.set('kinds', query.kinds.join(','));
  if (query.transfer !== 'all') params.set('transfer', query.transfer);
  if (query.direction !== 'all') params.set('direction', query.direction);
  if (query.status !== '') params.set('status', query.status);
  if (query.fromDate !== '') params.set('from', query.fromDate);
  if (query.toDate !== '') params.set('to', query.toDate);
  if (query.search !== '') params.set('search', query.search);
  if ((query.categoryId ?? '') !== '') params.set('category', query.categoryId!);
  if (query.sort !== undefined && query.sort !== 'newest') params.set('sort', query.sort);
  if ((query.amountFrom ?? '') !== '') params.set('min', query.amountFrom!);
  if ((query.amountTo ?? '') !== '') params.set('max', query.amountTo!);
  if (query.page > 1) params.set('page', String(query.page));
  if (query.pageSize !== PAGE_SIZE) params.set('size', String(query.pageSize));
  return params;
}

const FILTER_KEYS: readonly (keyof TransactionQuery)[] = [
  'search',
  'accountId',
  'kinds',
  'transfer',
  'direction',
  'fromDate',
  'toDate',
  'status',
  'categoryId',
  'sort',
  'amountFrom',
  'amountTo',
  'pageSize',
];

/**
 * Apply a change to the query. Any filter or page-size change goes back to
 * page 1 — staying on page 7 of a filter that now has 2 pages is the classic
 * empty-page pagination bug (and the category filter is a filter too).
 */
export function applyQueryPatch(current: TransactionQuery, patch: Partial<TransactionQuery>): TransactionQuery {
  const next = { ...current, ...patch };
  const filterChanged = FILTER_KEYS.some((key) => patch[key] !== undefined);
  return filterChanged ? { ...next, page: 1 } : next;
}

/**
 * The filter predicate expressed as "is any filter active?" — used to decide
 * between the "no transactions yet" and "nothing matches" empty states.
 */
export function hasActiveFilters(query: TransactionQuery): boolean {
  return (
    query.search.trim() !== '' ||
    query.accountId !== '' ||
    query.kinds.length > 0 ||
    query.transfer !== 'all' ||
    query.direction !== 'all' ||
    query.fromDate !== '' ||
    query.toDate !== '' ||
    query.status !== '' ||
    (query.categoryId ?? '') !== '' ||
    amountBound(query.amountFrom) !== undefined ||
    amountBound(query.amountTo) !== undefined
  );
}