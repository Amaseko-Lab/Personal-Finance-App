/**
 * Drill-through URL builders for the `/transactions` query contract.
 *
 * The locked URL contract (Stage 10) initialises the transactions query from
 * URL search params: `accountId`, `kinds` (comma-separated), `status`,
 * `from`/`to` (`YYYY-MM-DD`, inclusive), `search`, `page`. This is the single
 * place the Overview and Net Worth pages build those links, so every drill
 * obeys the same syntax and no param is invented.
 */

import type { TransactionKind, TransactionStatus } from '../../domain/ledger/transaction';
import type { CalendarDate } from '../../domain/ledger/calendar-date';

export interface DrillParams {
  readonly accountId?: string;
  readonly kinds?: readonly TransactionKind[];
  readonly status?: TransactionStatus;
  readonly from?: CalendarDate | string;
  readonly to?: CalendarDate | string;
  readonly search?: string;
  readonly page?: number;
  /** Roadmap Stage 14: a category id, or `none` for uncategorized rows. */
  readonly categoryId?: string;
}

/** Absolute `href` for a transactions drill, omitting every default param. */
export function transactionsDrillLink(params: DrillParams): string {
  const search = new URLSearchParams();
  if (params.accountId !== undefined) search.set('accountId', params.accountId);
  if (params.kinds !== undefined && params.kinds.length > 0) {
    search.set('kinds', params.kinds.join(','));
  }
  if (params.status !== undefined) search.set('status', params.status);
  if (params.from !== undefined) search.set('from', String(params.from));
  if (params.to !== undefined) search.set('to', String(params.to));
  if (params.search !== undefined && params.search !== '') {
    search.set('search', params.search);
  }
  if (params.categoryId !== undefined && params.categoryId !== '') search.set('category', params.categoryId);
  if (params.page !== undefined && params.page > 1) search.set('page', String(params.page));
  const query = search.toString();
  return query === '' ? '/transactions' : `/transactions?${query}`;
}