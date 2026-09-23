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
  /** 1-based. */
  readonly page: number;
  readonly pageSize: number;
}

export const PAGE_SIZE = 25;

/** The `categoryId` filter value for un-split rows that carry no category. */
export const UNCATEGORIZED_FILTER = 'none';

/** True when `transaction` belongs to the category filter value. */
export function matchesCategory(transaction: Transaction, categoryId: string): boolean {
  if (categoryId === '') return true;
  if (categoryId === UNCATEGORIZED_FILTER) {
    return transaction.splits.length === 0 && transaction.categoryId === undefined;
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
 * and the exact decimal amount. Documented here because "what does search
 * cover?" must have one answer.
 */
function haystack(
  transaction: Transaction,
  accountName: string,
  counterpartyName: string,
): string {
  return [
    transaction.memo ?? '',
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

/** True when `transaction` passes every non-search filter in `query`. */
function passesFilters(
  transaction: Transaction,
  query: TransactionQuery,
  accountName: string,
  counterpartyName: string,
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

  if (query.status !== '' && transaction.status !== query.status) return false;

  if (!matchesCategory(transaction, query.categoryId ?? '')) return false;

  if (query.search.trim() !== '') {
    const needle = query.search.trim().toLowerCase();
    const hay = haystack(transaction, accountName, counterpartyName);
    if (!hay.includes(needle)) return false;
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
): TransactionQueryResult {
  const accountsById = new Map(accounts.map((a) => [a.id, a] as const));
  const counterparties = buildCounterpartyIndex(transactions, accountsById);

  const items: TransactionListItem[] = [];
  for (const transaction of transactions) {
    const account = accountsById.get(transaction.accountId);
    const counterpartyAccount =
      transaction.transferId !== undefined
        ? counterparties.get(`${transaction.transferId}:${transaction.accountId}`)
        : undefined;

    if (
      !passesFilters(
        transaction,
        query,
        account?.name ?? '',
        counterpartyAccount?.name ?? '',
      )
    ) {
      continue;
    }

    items.push({
      transaction,
      account,
      counterpartyAccount,
      isTransferSource: transaction.amount.isNegative(),
      isSplit: transaction.splits.length > 0,
    });
  }

  items.sort((a, b) => compareTransactions(a.transaction, b.transaction));

  const total = items.length;
  const pageSize = Math.max(1, Math.floor(query.pageSize));
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.floor(query.page)), pageCount);
  const start = (page - 1) * pageSize;

  return {
    items: items.slice(start, start + pageSize),
    total,
    page,
    pageCount,
    hasPrev: page > 1,
    hasNext: page < pageCount,
    isEmptySource: transactions.length === 0,
    isEmptyByFilter: transactions.length > 0 && total === 0,
  };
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
    (query.categoryId ?? '') !== ''
  );
}