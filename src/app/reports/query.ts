/**
 * The Reports read model (repository Stage 14, extended by roadmap Stage 14).
 *
 * One Store snapshot (accounts, transactions, categories) is folded once into
 * the authoritative `Ledger`, and every month total comes from the same
 * `HistoricalBalances.flow` the Overview uses. This module maps those exact
 * values into visualization-neutral models. Its only money operations are
 * negation (signed flow → net spending), exact sums of per-month authoritative
 * buckets over a multi-month period, exact differences between two periods,
 * and the documented half-away-from-zero ratio/average helpers.
 *
 * Semantics (repository Stage 14, unchanged):
 *   - cleared `kind='expense'` only for spending — pending, income, transfers and
 *     opening balances never appear;
 *   - split children classify, the parent is never counted twice;
 *   - un-split expenses with no category form one `Uncategorized` bucket;
 *   - every spending value is **signed net spending** (charge +, net refund −),
 *     so the items sum exactly to the period total.
 *
 * Roadmap Stage 14 additions:
 *   - a **period** (`month`, `3m`, `ytd`, `12m`) ending at the selected month;
 *     `month` reproduces the Stage 14 model exactly;
 *   - **income by category** (cleared `kind='income'`, signed, same
 *     classification rule), summing exactly to period income;
 *   - **cash flow** for the months ending at the selected month with period
 *     totals, monthly averages and a savings rate (net ÷ income);
 *   - **category trends**: each category's net spending against the
 *     immediately preceding period of equal length;
 *   - a **net-worth breakdown** (assets, liabilities, by account type and
 *     account) as of the period end, with the change over the period.
 */

import { compareMonths, month, monthEndDate, monthStartDate, shiftMonth, type Month } from '../../domain/budget/month';
import type { Account, AccountType } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { Ledger } from '../../domain/ledger/ledger';
import type { Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { averageOf, ratioBasisPoints } from '../../domain/money/ratio';
import type { Store } from '../../store';
import {
  spendingDirectionOf,
  toneOf,
  type CategorySeries,
  type CategorySeriesItem,
  type MonthlyFlowPeriod,
  type MonthlyFlowSeries,
  type MonthlySpendingPeriod,
  type MonthlySpendingSeries,
} from '../../viz/models';
import {
  categorySpendingTransactions,
  uncategorizedSpendingTransactions,
  type CategorySpendingContribution,
} from '../budget/spending-query';
import { monthLabel, monthSequence } from '../overview/query';

/** Months shown in the spending-over-time and cash-flow series, ending at the selected month. */
export const REPORT_MONTHS = 12;

export const UNCATEGORIZED_ID = 'uncategorized';
export const UNCATEGORIZED_LABEL = 'Uncategorized';

/** The window a report aggregates, always ending at the selected month. */
export type ReportPeriod = 'month' | '3m' | 'ytd' | '12m';
export const REPORT_PERIODS: readonly ReportPeriod[] = ['month', '3m', 'ytd', '12m'];

export function isReportPeriod(value: string | null | undefined): value is ReportPeriod {
  return value === 'month' || value === '3m' || value === 'ytd' || value === '12m';
}

export interface ReportPeriodRange {
  readonly period: ReportPeriod;
  /** Every month in the window, oldest first. */
  readonly months: readonly Month[];
  readonly from: CalendarDate;
  readonly to: CalendarDate;
  /** Human label, e.g. `Aug 2026` or `Jun – Aug 2026`. */
  readonly label: string;
}

/** The months a period covers, ending at `selected`. */
export function periodMonths(selected: Month, period: ReportPeriod): Month[] {
  switch (period) {
    case 'month':
      return [selected];
    case '3m':
      return monthSequence(selected, 3);
    case '12m':
      return monthSequence(selected, 12);
    case 'ytd':
      return monthSequence(selected, Number(selected.slice(5, 7)));
  }
}

/** `Aug 2026`, `Jun – Aug 2026` or `Nov 2025 – Jan 2026` for an ascending month list. */
function monthsLabel(months: readonly Month[]): string {
  const first = months[0]!;
  const last = months[months.length - 1]!;
  if (months.length === 1) return monthLabel(last);
  return first.slice(0, 4) === last.slice(0, 4)
    ? `${monthLabel(first).slice(0, 3)} – ${monthLabel(last)}`
    : `${monthLabel(first)} – ${monthLabel(last)}`;
}

function rangeOf(selected: Month, period: ReportPeriod): ReportPeriodRange {
  const months = periodMonths(selected, period);
  const first = months[0]!;
  const last = months[months.length - 1]!;
  return { period, months, from: monthStartDate(first), to: monthEndDate(last), label: monthsLabel(months) };
}

/** One category (or the Uncategorized bucket) of the period's income. */
export interface IncomeSeriesItem {
  readonly id: string;
  readonly categoryId: string | null;
  readonly label: string;
  readonly archived: boolean;
  /** Signed cleared income (a clawback recorded as negative income stays negative). */
  readonly value: Money;
}

export interface IncomeSeries {
  readonly id: string;
  readonly label: string;
  readonly currency: string;
  readonly period: { readonly from: CalendarDate; readonly to: CalendarDate };
  /** Value descending, then label, then id. Sums exactly to `total`. */
  readonly items: readonly IncomeSeriesItem[];
  /** Cleared ordinary income for the period (HistoricalBalances authority). */
  readonly total: Money;
}

export interface CashFlowSummary {
  readonly income: Money;
  readonly spending: Money;
  /** Signed: income plus the signed ordinary expense movement. */
  readonly net: Money;
  /** Monthly averages over the period's months, rounded half away from zero to the cent. */
  readonly averageIncome: Money;
  readonly averageSpending: Money;
  readonly averageNet: Money;
  /** `net / income` in basis points; `null` when period income is zero. */
  readonly savingsRateBp: bigint | null;
  readonly monthCount: number;
}

/** One category's net spending in this period against the preceding equal-length period. */
export interface CategoryTrendItem {
  readonly id: string;
  readonly categoryId: string | null;
  readonly label: string;
  readonly archived: boolean;
  readonly current: Money;
  readonly previous: Money;
  /** `current − previous` (positive = spending more). */
  readonly change: Money;
  /** `change / previous` in basis points; `null` when there was no previous spending. */
  readonly changeBp: bigint | null;
}

export interface CategoryTrends {
  readonly previousRange: { readonly from: CalendarDate; readonly to: CalendarDate; readonly label: string };
  /** Ordered by the magnitude of change, largest first, then label, then id. */
  readonly items: readonly CategoryTrendItem[];
  readonly currentTotal: Money;
  readonly previousTotal: Money;
}

export type BalanceClass = 'asset' | 'liability';

/** Credit cards and liability accounts are liabilities; every other type is an asset. */
export function balanceClassOf(type: AccountType): BalanceClass {
  return type === 'credit' || type === 'liability' ? 'liability' : 'asset';
}

export interface NetWorthAccountRow {
  readonly account: Account;
  readonly archived: boolean;
  readonly classification: BalanceClass;
  /** Cleared balance as of the period end. */
  readonly balance: Money;
  /** Movement during the period (balance − balance just before the period). */
  readonly change: Money;
}

export interface NetWorthTypeRow {
  readonly type: AccountType;
  readonly classification: BalanceClass;
  readonly total: Money;
  readonly accountCount: number;
}

export interface NetWorthBreakdown {
  readonly asOf: CalendarDate;
  /** Signed sum of cleared balances of asset-type accounts. */
  readonly assets: Money;
  /** Signed sum of cleared balances of liability-type accounts (normally ≤ 0). */
  readonly liabilities: Money;
  /** `assets + liabilities`, identical to `HistoricalBalances.asOf(asOf).netWorth`. */
  readonly netWorth: Money;
  /** Net-worth movement during the period. */
  readonly change: Money;
  readonly byType: readonly NetWorthTypeRow[];
  readonly accounts: readonly NetWorthAccountRow[];
}

export interface ReportsModel {
  readonly month: Month;
  readonly currency: string;
  readonly period: ReportPeriod;
  readonly range: ReportPeriodRange;
  /** Spending by category over the period (identical to repository Stage 14 when `period = 'month'`). */
  readonly categoryMix: CategorySeries;
  readonly spendingOverTime: MonthlySpendingSeries;
  readonly incomeMix: IncomeSeries;
  /** Monthly cleared ordinary flow for the {@link REPORT_MONTHS} ending at the selected month. */
  readonly cashFlow: MonthlyFlowSeries;
  /**
   * The phone Money in/out bars: {@link RECENT_FLOW_MONTHS} months that stay put while the
   * selected month moves inside them (see {@link recentFlowEnd}). Only built when
   * `flowThrough` is passed.
   */
  readonly recentFlow?: readonly MonthlyFlowPeriod[];
  /** Totals, averages and savings rate for the period. */
  readonly cashFlowSummary: CashFlowSummary;
  readonly categoryTrends: CategoryTrends;
  readonly netWorth: NetWorthBreakdown;
  /** The same snapshot the model was folded from, for exact drill-through. */
  readonly transactions: readonly Transaction[];
  readonly accounts: readonly Account[];
  /** The categories in the same snapshot, for the CSV export. */
  readonly categories?: readonly Category[];
  readonly hasAnyTransaction: boolean;
}

export interface ReportsOptions {
  readonly months?: number;
  readonly period?: ReportPeriod;
  /** The latest month the Money in/out bars should reach (usually this month); builds `recentFlow`. */
  readonly flowThrough?: Month;
}

/** How many months the phone Money in/out bars show. */
export const RECENT_FLOW_MONTHS = 6;

/**
 * The last month of the Money in/out bars. The bars end at `through` (this month) so later
 * months stay in view when an earlier one is picked; they only move when the pick falls
 * outside them (after `through`, or more than `size - 1` months before it).
 */
export function recentFlowEnd(selected: Month, through: Month, size: number = RECENT_FLOW_MONTHS): Month {
  if (compareMonths(selected, through) >= 0) return selected;
  if (compareMonths(selected, shiftMonth(through, -(size - 1))) >= 0) return through;
  return shiftMonth(selected, size - 1);
}

/** Value descending (exact integers), then label, then id — a total order. */
function compareByValue(a: { value: Money; label: string; id: string }, b: { value: Money; label: string; id: string }): number {
  if (a.value.minorUnits !== b.value.minorUnits) return a.value.minorUnits > b.value.minorUnits ? -1 : 1;
  if (a.label !== b.label) return a.label < b.label ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** Sum per-month category buckets into one map (exact). */
function sumBuckets(maps: readonly ReadonlyMap<string, Money>[], zero: Money): Map<string, Money> {
  const out = new Map<string, Money>();
  for (const map of maps) {
    for (const [id, value] of map) out.set(id, (out.get(id) ?? zero).plus(value));
  }
  return out;
}

function compareAccounts(left: Account, right: Account): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

const TYPE_ORDER: readonly AccountType[] = ['checking', 'savings', 'cash', 'investment', 'credit', 'liability'];

export async function loadReports(
  store: Store,
  selectedMonth: string | Month,
  options?: ReportsOptions,
): Promise<ReportsModel> {
  const selected = typeof selectedMonth === 'string' ? month(selectedMonth) : selectedMonth;
  const months = Math.max(1, Math.floor(options?.months ?? REPORT_MONTHS));
  const period = options?.period ?? 'month';

  const [accounts, transactions, categories] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
    store.categories.list(),
  ]);

  const ledger = Ledger.from(accounts, transactions);
  const historical = HistoricalBalances.fromValidated(ledger, accounts, transactions);
  const currency = ledger.currency;
  const zero = Money.zero(currency);
  const categoriesById = new Map(categories.map((category) => [category.id, category] as const));
  const range = rangeOf(selected, period);

  const flowOf = (from: CalendarDate, to: CalendarDate) => historical.flow(from, to);
  const netSpendingOf = (from: CalendarDate, to: CalendarDate) => flowOf(from, to).expense.negated();

  // --- Spending by category over the period --------------------------------
  const spendingItems = (monthsInRange: readonly Month[]): CategorySeriesItem[] => {
    const byCategory = sumBuckets(monthsInRange.map((m) => ledger.categoryNetSpendingForMonth(m)), zero);
    const items: CategorySeriesItem[] = [];
    for (const [categoryId, value] of byCategory) {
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
    const hasUncategorized = monthsInRange.some((m) => uncategorizedSpendingTransactions(transactions, m).length > 0);
    if (hasUncategorized) {
      const value = monthsInRange.reduce((sum, m) => sum.plus(ledger.uncategorizedNetSpendingForMonth(m)), zero);
      items.push({ id: UNCATEGORIZED_ID, categoryId: null, label: UNCATEGORIZED_LABEL, archived: false, value, direction: spendingDirectionOf(value) });
    }
    return items.sort(compareByValue);
  };
  const mixItems = spendingItems(range.months);

  // --- Spending over time ------------------------------------------------------
  const periods: MonthlySpendingPeriod[] = monthSequence(selected, months).map((m) => {
    const value = netSpendingOf(monthStartDate(m), monthEndDate(m));
    return {
      id: `spend-${m}`,
      month: m,
      label: monthLabel(m),
      netSpending: value,
      direction: spendingDirectionOf(value),
      sourcePeriod: { from: monthStartDate(m), to: monthEndDate(m) },
    };
  });

  // --- Income by category -------------------------------------------------------
  const incomeByCategory = sumBuckets(range.months.map((m) => ledger.categoryIncomeForMonth(m)), zero);
  const incomeItems: IncomeSeriesItem[] = [];
  for (const [categoryId, value] of incomeByCategory) {
    const category = categoriesById.get(categoryId);
    incomeItems.push({ id: `category:${categoryId}`, categoryId, label: category?.name ?? categoryId, archived: category?.archived ?? false, value });
  }
  const hasUncategorizedIncome = transactions.some((tx) =>
    tx.status === 'cleared' && tx.kind === 'income' && tx.splits.length === 0 && tx.categoryId === undefined &&
    tx.date >= range.from && tx.date <= range.to);
  if (hasUncategorizedIncome) {
    const value = range.months.reduce((sum, m) => sum.plus(ledger.uncategorizedIncomeForMonth(m)), zero);
    incomeItems.push({ id: UNCATEGORIZED_ID, categoryId: null, label: UNCATEGORIZED_LABEL, archived: false, value });
  }
  incomeItems.sort(compareByValue);
  const periodFlow = flowOf(range.from, range.to);

  // --- Cash flow --------------------------------------------------------------------
  const flowPeriodOf = (m: Month): MonthlyFlowPeriod => {
    const from = monthStartDate(m);
    const to = monthEndDate(m);
    const flow = flowOf(from, to);
    const net = flow.income.plus(flow.expense);
    return {
      id: `cashflow-${m}`,
      month: m,
      label: monthLabel(m),
      income: flow.income,
      // Magnitude of the signed month net, exactly as the Overview reports it.
      spending: flow.expense.abs(),
      net,
      sourcePeriod: { from, to },
      netTone: toneOf(net),
    };
  };
  const flowPeriods: MonthlyFlowPeriod[] = monthSequence(selected, months).map(flowPeriodOf);
  const recentFlow = options?.flowThrough === undefined
    ? undefined
    : monthSequence(recentFlowEnd(selected, options.flowThrough), RECENT_FLOW_MONTHS).map(flowPeriodOf);
  const periodSpending = periodFlow.expense.abs();
  const periodNet = periodFlow.income.plus(periodFlow.expense);
  const monthCount = range.months.length;
  const cashFlowSummary: CashFlowSummary = {
    income: periodFlow.income,
    spending: periodSpending,
    net: periodNet,
    averageIncome: averageOf(periodFlow.income, monthCount),
    averageSpending: averageOf(periodSpending, monthCount),
    averageNet: averageOf(periodNet, monthCount),
    savingsRateBp: periodFlow.income.isPositive() ? ratioBasisPoints(periodNet, periodFlow.income) : null,
    monthCount,
  };

  // --- Category trends (vs the preceding equal-length period) ----------------------
  const previousMonths = range.months.map((m) => shiftMonth(m, -monthCount));
  const previousItems = spendingItems(previousMonths);
  const previousById = new Map(previousItems.map((item) => [item.id, item] as const));
  const trendIds = new Set([...mixItems.map((i) => i.id), ...previousItems.map((i) => i.id)]);
  const currentById = new Map(mixItems.map((item) => [item.id, item] as const));
  const trendItems: CategoryTrendItem[] = [...trendIds].map((id) => {
    const cur = currentById.get(id);
    const prev = previousById.get(id);
    const base = cur ?? prev!;
    const current = cur?.value ?? zero;
    const previous = prev?.value ?? zero;
    const change = current.minus(previous);
    return {
      id,
      categoryId: base.categoryId,
      label: base.label,
      archived: base.archived,
      current,
      previous,
      change,
      changeBp: previous.isZero() ? null : ratioBasisPoints(change, previous.abs()),
    };
  }).sort((a, b) => {
    const am = a.change.abs().minorUnits;
    const bm = b.change.abs().minorUnits;
    if (am !== bm) return am > bm ? -1 : 1;
    if (a.label !== b.label) return a.label < b.label ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const previousFrom = monthStartDate(previousMonths[0]!);
  const previousTo = monthEndDate(previousMonths[previousMonths.length - 1]!);

  // --- Net worth breakdown -------------------------------------------------------------
  const snapshot = historical.asOf(range.to);
  const before = historical.asOfBefore(range.from);
  const accountRows: NetWorthAccountRow[] = [...accounts].sort(compareAccounts).map((account) => {
    const balance = snapshot.balances.get(account.id) ?? zero;
    return {
      account,
      archived: account.archived ?? false,
      classification: balanceClassOf(account.type),
      balance,
      change: balance.minus(before.get(account.id) ?? zero),
    };
  });
  let assets = zero;
  let liabilities = zero;
  const typeTotals = new Map<AccountType, { total: Money; count: number }>();
  for (const row of accountRows) {
    if (row.classification === 'asset') assets = assets.plus(row.balance);
    else liabilities = liabilities.plus(row.balance);
    const entry = typeTotals.get(row.account.type) ?? { total: zero, count: 0 };
    typeTotals.set(row.account.type, { total: entry.total.plus(row.balance), count: entry.count + 1 });
  }
  const byType: NetWorthTypeRow[] = TYPE_ORDER.filter((type) => typeTotals.has(type)).map((type) => ({
    type,
    classification: balanceClassOf(type),
    total: typeTotals.get(type)!.total,
    accountCount: typeTotals.get(type)!.count,
  }));

  return {
    month: selected,
    currency,
    period,
    range,
    categoryMix: {
      id: period === 'month' ? `category-mix-${selected}` : `category-mix-${period}-${selected}`,
      label: 'Spending by category',
      unit: 'money',
      currency,
      month: selected,
      period: { from: range.from, to: range.to },
      items: mixItems,
      total: netSpendingOf(range.from, range.to),
    },
    spendingOverTime: {
      id: 'monthly-spending',
      label: 'Net spending by month',
      unit: 'money',
      currency,
      periods,
    },
    incomeMix: {
      id: `income-mix-${period}-${selected}`,
      label: 'Income by category',
      currency,
      period: { from: range.from, to: range.to },
      items: incomeItems,
      total: periodFlow.income,
    },
    cashFlow: {
      id: 'report-cash-flow',
      label: 'Cash flow',
      unit: 'money',
      currency,
      periods: flowPeriods,
    },
    ...(recentFlow === undefined ? {} : { recentFlow }),
    cashFlowSummary,
    categoryTrends: {
      previousRange: { from: previousFrom, to: previousTo, label: monthsLabel(previousMonths) },
      items: trendItems,
      currentTotal: netSpendingOf(range.from, range.to),
      previousTotal: netSpendingOf(previousFrom, previousTo),
    },
    netWorth: {
      asOf: range.to,
      assets,
      liabilities,
      netWorth: snapshot.netWorth,
      change: snapshot.netWorth.minus(historical.netWorthBefore(range.from)),
      byType,
      accounts: accountRows,
    },
    transactions,
    accounts,
    categories,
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
 * The exact source rows behind one category-mix item over the model's period,
 * from the same snapshot and the shared drill classification used by the
 * Budget drill. Ordered by the ledger's total order (newest first, then id).
 */
export function reportDrill(model: ReportsModel, item: CategorySeriesItem): readonly ReportDrillItem[] {
  const months = model.range.months;
  const contributions: CategorySpendingContribution[] = [];
  for (const m of [...months].reverse()) {
    contributions.push(...(item.categoryId === null
      ? uncategorizedSpendingTransactions(model.transactions, m)
      : categorySpendingTransactions(model.transactions, item.categoryId, m)));
  }
  return contributions.map((c) => ({
    transaction: c.transaction,
    recorded: c.amount,
    netSpending: c.amount.negated(),
  }));
}

/** One source income row (or split allocation) behind an income item. */
export interface IncomeDrillItem {
  readonly transaction: Transaction;
  /** The row's signed contribution to the item's income. */
  readonly amount: Money;
}

/**
 * The exact cleared income rows (or split allocations) behind one income item,
 * newest first then id. Contributions add up exactly to the item's value.
 */
export function incomeDrill(model: ReportsModel, item: IncomeSeriesItem): readonly IncomeDrillItem[] {
  const out: IncomeDrillItem[] = [];
  for (const tx of model.transactions) {
    if (tx.status !== 'cleared' || tx.kind !== 'income') continue;
    if (tx.date < model.range.from || tx.date > model.range.to) continue;
    if (item.categoryId === null) {
      if (tx.splits.length === 0 && tx.categoryId === undefined) out.push({ transaction: tx, amount: tx.amount });
    } else if (tx.splits.length > 0) {
      let allocated: Money | undefined;
      for (const split of tx.splits) {
        if (split.categoryId === item.categoryId) allocated = allocated === undefined ? split.amount : allocated.plus(split.amount);
      }
      if (allocated !== undefined) out.push({ transaction: tx, amount: allocated });
    } else if (tx.categoryId === item.categoryId) {
      out.push({ transaction: tx, amount: tx.amount });
    }
  }
  return out.sort((a, b) => {
    if (a.transaction.date !== b.transaction.date) return a.transaction.date < b.transaction.date ? 1 : -1;
    return a.transaction.id < b.transaction.id ? -1 : a.transaction.id > b.transaction.id ? 1 : 0;
  });
}
