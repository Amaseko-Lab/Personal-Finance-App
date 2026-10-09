/**
 * Drill-through URL builders for the `/transactions` query contract.
 *
 * The locked URL contract (Stage 10) initialises the transactions query from
 * URL search params: `accountId`, `kinds` (comma-separated), `status`,
 * `from`/`to` (`YYYY-MM-DD`, inclusive), `search`, `page`. This is the single
 * place the Overview and Net Worth pages build those links, so every drill
 * obeys the same syntax and no param is invented. The syntax itself lives in
 * `queryToSearchParams` (transactions/query.ts), which the ledger also uses to
 * write its own URL — one contract, two callers.
 */

import type { TransactionKind, TransactionStatus } from '../../domain/ledger/transaction';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import { DEFAULT_QUERY, queryToSearchParams } from '../transactions/query';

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
  const query = queryToSearchParams({
    ...DEFAULT_QUERY,
    accountId: params.accountId ?? '',
    kinds: params.kinds ?? [],
    status: params.status ?? '',
    fromDate: params.from !== undefined ? String(params.from) : '',
    toDate: params.to !== undefined ? String(params.to) : '',
    search: params.search ?? '',
    categoryId: params.categoryId ?? '',
    page: params.page ?? 1,
  }).toString();
  return query === '' ? '/transactions' : `/transactions?${query}`;
}
