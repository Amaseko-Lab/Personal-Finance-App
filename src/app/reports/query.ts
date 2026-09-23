/**
 * The Reports read model (Stage 14): spending by category for a selected
 * calendar month, and net spending over the months ending at it.
 *
 * One Store snapshot (accounts, transactions, categories) is folded once into
 * the authoritative `Ledger`, and the month totals come from the same
 * `HistoricalBalances.flow` the Overview uses. This module maps those exact
 * values into the visualization-neutral models; it never re-classifies a
 * transaction, and its only money operation is negation: the authoritative
 * signed flow (and each drill row's recorded amount) becomes net spending.
 *
 * Semantics (locked in `.hermes/plans/STAGE14_REPORTS_PLAN.md`):
 *   - cleared `kind='expense'` only — pending, income, transfers and opening
 *     balances never appear;
 *   - split children classify, the parent is never counted twice;
 *   - un-split expenses with no category form one `Uncategorized` bucket;
 *   - every value is **signed net spending** (charge +, net refund −), so the
 *     items sum exactly to the month total.
 */

import { month, monthEndDate, monthStartDate, type Month } from '../../domain/budget/month';
import type { Account } from '../../domain/ledger/account';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { Ledger } from '../../domain/ledger/ledger';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Store } from '../../store';
import {
  spendingDirectionOf,
  type CategorySeries,
  type CategorySeriesItem,
  type MonthlySpendingPeriod,
  type MonthlySpendingSeries,
} from '../../viz/models';
import type { Money } from '../../domain/money/money';
import {
  categorySpendingTransactions,
  uncategorizedSpendingTransactions,
} from '../budget/spending-query';
import { monthLabel, monthSequence } from '../overview/query';

/** Months shown in the spending-over-time series, ending at the selected month. */
export const REPORT_MONTHS = 12;

export const UNCATEGORIZED_ID = 'uncategorized';
export const UNCATEGORIZED_LABEL = 'Uncategorized';

export interface ReportsModel {
  readonly month: Month;
  readonly currency: string;
  readonly categoryMix: CategorySeries;
  readonly spendingOverTime: MonthlySpendingSeries;
  /** The same snapshot the model was folded from, for exact drill-through. */
  readonly transactions: readonly Transaction[];
  readonly accounts: readonly Account[];
  readonly hasAnyTransaction: boolean;
}

export interface ReportsOptions {
  readonly months?: number;
}

/** Value descending (exact integers), then label, then id — a total order. */
function compareItems(a: CategorySeriesItem, b: CategorySeriesItem): number {
  if (a.value.minorUnits !== b.value.minorUnits) return a.value.minorUnits > b.value.minorUnits ? -1 : 1;
  if (a.label !== b.label) return a.label < b.label ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

export async function loadReports(
  store: Store,
  selectedMonth: string | Month,
  options?: ReportsOptions,
): Promise<ReportsModel> {
  const selected = typeof selectedMonth === 'string' ? month(selectedMonth) : selectedMonth;
  const months = Math.max(1, Math.floor(options?.months ?? REPORT_MONTHS));

  const [accounts, transactions, categories] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
    store.categories.list(),
  ]);

  const ledger = Ledger.from(accounts, transactions);
  const historical = HistoricalBalances.fromValidated(ledger, accounts, transactions);
  const currency = ledger.currency;
  const categoriesById = new Map(categories.map((category) => [category.id, category] as const));

  const netSpending = (m: Month) =>
    historical.flow(monthStartDate(m), monthEndDate(m)).expense.negated();

  const items: CategorySeriesItem[] = [];
  for (const [categoryId, value] of ledger.categoryNetSpendingForMonth(selected)) {
    const category = categoriesById.get(categoryId);
    items.push({
      id: `category:${categoryId}`,
      categoryId,
      label: category?.name ?? categoryId,
      archived: category?.archived ?? false,
      value,
      direction: spendingDirectionOf(value),
    });
  }
  if (uncategorizedSpendingTransactions(transactions, selected).length > 0) {
    const value = ledger.uncategorizedNetSpendingForMonth(selected);
    items.push({
      id: UNCATEGORIZED_ID,
      categoryId: null,
      label: UNCATEGORIZED_LABEL,
      archived: false,
      value,
      direction: spendingDirectionOf(value),
    });
  }
  items.sort(compareItems);

  const periods: MonthlySpendingPeriod[] = monthSequence(selected, months).map((m) => {
    const value = netSpending(m);
    return {
      id: `spend-${m}`,
      month: m,
      label: monthLabel(m),
      netSpending: value,
      direction: spendingDirectionOf(value),
      sourcePeriod: { from: monthStartDate(m), to: monthEndDate(m) },
    };
  });

  return {
    month: selected,
    currency,
    categoryMix: {
      id: `category-mix-${selected}`,
      label: 'Spending by category',
      unit: 'money',
      currency,
      month: selected,
      period: { from: monthStartDate(selected), to: monthEndDate(selected) },
      items,
      total: netSpending(selected),
    },
    spendingOverTime: {
      id: 'monthly-spending',
      label: 'Net spending by month',
      unit: 'money',
      currency,
      periods,
    },
    transactions,
    accounts,
    hasAnyTransaction: transactions.length > 0,
  };
}

/** One source transaction (or split allocation) behind a category-mix item. */
export interface ReportDrillItem {
  readonly transaction: Transaction;
  /** The signed amount as recorded in the ledger (charges −, refunds +). */
  readonly recorded: Money;
  /**
   * This row's contribution to net spending (charges +, refunds −): the
   * recorded amount negated, so the contributions add up exactly to the item's
   * `value` in the same sign the report shows.
   */
  readonly netSpending: Money;
}

/**
 * The exact source rows behind one category-mix item, from the same snapshot
 * and the shared drill classification used by the Budget drill. Ordered by the
 * ledger's total order (newest first, then id).
 */
export function reportDrill(model: ReportsModel, item: CategorySeriesItem): readonly ReportDrillItem[] {
  const contributions = item.categoryId === null
    ? uncategorizedSpendingTransactions(model.transactions, model.month)
    : categorySpendingTransactions(model.transactions, item.categoryId, model.month);
  return contributions.map((c) => ({
    transaction: c.transaction,
    recorded: c.amount,
    netSpending: c.amount.negated(),
  }));
}
