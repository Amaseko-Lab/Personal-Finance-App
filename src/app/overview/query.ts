import { Budget } from '../../domain/budget/budget';
import { month, monthEndDate, monthStartDate, shiftMonth, type Month } from '../../domain/budget/month';
import type { Category } from '../../domain/categorization/category';
import type { Account } from '../../domain/ledger/account';
import { Ledger } from '../../domain/ledger/ledger';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { calendarDate, type CalendarDate } from '../../domain/ledger/calendar-date';
import { Money } from '../../domain/money/money';
import type { Store } from '../../store';
import {
  DEFAULT_QUERY,
  queryTransactions,
  type TransactionQueryResult,
} from '../transactions/query';
import { availabilityPulse } from '../goals/availability';
import { calculateGoals } from '../../domain/goals';
import { ratioBasisPoints } from '../../domain/money/ratio';
import type { AllocationSlice } from '../../domain/investments';
import { marketNetWorth } from '../investments/market-value';
import { buildBaseline, projectScenario } from '../plan/query';
import type { Category } from '../../domain/categorization/category';
import { upcomingBills, type UpcomingBills } from '../../domain/recurring';
import { localDate } from '../../capture/alerts';
import {
  toneOf,
  type MoneyTimeSeries,
  type MoneyTimeSeriesPoint,
  type MonthlyFlowPeriod,
  type MonthlyFlowSeries,
} from '../../viz/models';

const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** Deterministic account order shared by every Overview/NetWorth read model. */
function compareAccounts(left: Account, right: Account): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

/** Short human label for a month, e.g. `Aug 2026`. */
export function monthLabel(m: Month): string {
  const year = m.slice(0, 4);
  const monthIndex = Number(m.slice(5, 7));
  return `${MONTH_LABELS[monthIndex - 1]} ${year}`;
}

/** The `count` months ascending that end at `selected` (inclusive). */
export function monthSequence(selected: Month, count: number): Month[] {
  const out: Month[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(shiftMonth(selected, -i));
  }
  return out;
}

/** The magnitude of a signed Money, mirroring `Ledger.ordinarySpending`. */
function magnitude(value: Money): Money {
  return value.minorUnits < 0n ? value.negated() : value;
}

/** spent ÷ available in basis points; null when nothing is available. */
export function usedShare(spent: Money, available: Money): bigint | null {
  if (!available.isPositive()) return null;
  // A net refund (negative spent) has used none of the envelope; never show a negative share.
  return spent.isNegative() ? 0n : ratioBasisPoints(spent, available);
}

export interface OverviewAccountRow {
  readonly account: Account;
  readonly currentBalance: Money;
  readonly clearedBalance: Money;
  readonly archived: boolean;
}

export interface OverviewMonthFlow {
  readonly income: Money;
  readonly spending: Money;
  readonly ordinaryNet: Money;
}

export interface OverviewBudgetPulse {
  readonly assigned: Money;
  /** Assigned plus rollover: what the month had to spend (`spent + remaining`). */
  readonly available: Money;
  readonly spent: Money;
  readonly remaining: Money;
  /** spent ÷ available in basis points; null when nothing is available. */
  readonly usedBp: bigint | null;
  readonly overspentCount: number;
  readonly categoryCount: number;
}

export interface OverviewGoalPulse {
  readonly liquidCleared: Money;
  readonly budgetRemaining: Money;
  readonly allocatedToGoals: Money;
  readonly availableToBudget: Money;
  readonly availableCapacity: Money;
}

export interface OverviewHistoryRange {
  readonly months: number;
  readonly from: Month;
  readonly to: Month;
  readonly earliestFactDate: CalendarDate | undefined;
  readonly hasAnyTransaction: boolean;
}

/** Net worth with investment accounts at market value (roadmap Stage 16 authority). */
export interface OverviewMarketValue {
  readonly ledgerNetWorth: Money;
  readonly marketAdjustment: Money;
  readonly marketNetWorth: Money;
  readonly marketAccountCount: number;
  readonly partialAccountCount: number;
}

export interface OverviewInvestments {
  readonly accountCount: number;
  readonly marketValue: Money;
  readonly netContributions: Money;
  readonly gain: Money;
  readonly gainBp: bigint | null;
  readonly allocation: readonly AllocationSlice[];
}

/** One category's signed net spending in the selected month (`none` = uncategorized). */
export interface OverviewCategorySpend {
  readonly categoryId: string;
  readonly label: string;
  readonly value: Money;
}

export interface OverviewBudgetRow {
  readonly categoryId: string;
  readonly name: string;
  readonly available: Money;
  readonly spent: Money;
  readonly remaining: Money;
  readonly isOverspent: boolean;
  /** spent ÷ available in basis points; null when nothing is available. */
  readonly usedBp: bigint | null;
}

export interface OverviewGoalRow {
  readonly id: string;
  readonly name: string;
  readonly saved: Money;
  readonly target: Money;
  readonly remaining: Money;
  readonly completionBps: number;
  readonly isComplete: boolean;
  readonly isOverdue: boolean;
  readonly targetMonth?: Month;
  /** Exact monthly amount still needed to reach the target by its month, when defined. */
  readonly requiredMonthly?: Money;
}

/** Net spending per category for the last few months (ascending), for trends. */
export interface OverviewCategoryHistory {
  readonly months: readonly Month[];
  /** One row per category with any spending in the window; `values` aligns with `months`. */
  readonly rows: readonly { readonly categoryId: string; readonly label: string; readonly values: readonly Money[] }[];
}

/** The first saved plan scenario, projected from this same snapshot. */
export interface OverviewPlanSnapshot {
  readonly scenarioId: string;
  readonly name: string;
  readonly horizonYears: number;
  readonly finalMonth: Month;
  readonly finalNetWorth: Money;
  readonly finalRealNetWorth: Money;
  readonly fiMonth: Month | null;
  readonly scenarioCount: number;
}

export interface OverviewModel {
  readonly month: Month;
  readonly asOfDate: CalendarDate;
  readonly currency: string;
  /**
   * Today's book net worth: every cleared fact on every date
   * (`Ledger.netWorth()`), independent of the selected month. Label it as
   * today's figure, never "as of" the selected month-end (F-M2b).
   */
  readonly netWorth: Money;
  /**
   * Book net worth through the end of the selected month (`asOfDate`), from
   * the historical fold — the same figure as the last net-worth history
   * point. This is the value any "as of {month-end}" label must show.
   */
  readonly monthEndNetWorth: Money;
  readonly accounts: readonly OverviewAccountRow[];
  readonly monthFlow: OverviewMonthFlow;
  readonly budgetPulse: OverviewBudgetPulse;
  readonly goalPulse: OverviewGoalPulse;
  readonly recentTransactions: TransactionQueryResult;
  /** Every category's name by id (archived ones too), so any row can name its category. */
  readonly categoryNames: ReadonlyMap<string, string>;
  readonly netWorthHistory: MoneyTimeSeries;
  readonly monthlyFlow: MonthlyFlowSeries;
  readonly history: OverviewHistoryRange;
  /** Roadmap Stage 17 dashboard additions, all from the same snapshot. */
  readonly market: OverviewMarketValue;
  /** Null when there is no investment account. */
  readonly investments: OverviewInvestments | null;
  /** The last {@link DASHBOARD_FLOW_MONTHS} months of `monthlyFlow`. */
  readonly recentFlow: MonthlyFlowSeries;
  /** Ordinary net ÷ income for the selected month; null without positive income. */
  readonly savingsRateBp: bigint | null;
  /** Selected-month spending by category, largest first (non-zero only). */
  readonly spendingByCategory: readonly OverviewCategorySpend[];
  /** Budget rows for the selected month: overspent first, then most spent. */
  readonly budgetRows: readonly OverviewBudgetRow[];
  readonly goalRows: readonly OverviewGoalRow[];
  readonly plan: OverviewPlanSnapshot | null;
  /** The last {@link DASHBOARD_FLOW_MONTHS} months of spending by category (roadmap Stage 18 assistant). */
  readonly categoryHistory: OverviewCategoryHistory;
  /** Repeating bills still to pay this month (issue #130); null when another month is selected. */
  readonly upcomingBills: UpcomingBills | null;
  /** Every category, for the repeating bill form. */
  readonly categories: readonly Category[];
}

export const DEFAULT_HISTORY_MONTHS = 24;
export const DEFAULT_RECENT_LIMIT = 5;
export const DASHBOARD_FLOW_MONTHS = 6;
export const UNCATEGORIZED_SPEND_ID = 'none';

/** Shown for an id with no category record that is not a readable name (an opaque or malformed id). */
export const UNKNOWN_CATEGORY_LABEL = 'Unknown category';

/** A short name-like id ("dining", "eating-out"): readable as it is. A UUID or long opaque id is not. */
const READABLE_ID = /^(?![0-9a-f]{8}-[0-9a-f]{4}-)[A-Za-z][A-Za-z0-9 _-]{0,31}$/i;

/**
 * The name Home shows for a category id, decided once at the model boundary so it agrees with Budget:
 * a current category by its name; an archived one by its name plus "(archived)" (its history still
 * resolves); an id with no category record (categories are archived, never deleted, so this is data that
 * arrived without one, such as a fixture or an import) by the id itself when it reads as a name, else
 * {@link UNKNOWN_CATEGORY_LABEL}.
 */
export function categoryLabel(id: string, categories: readonly Pick<Category, 'id' | 'name' | 'archived'>[]): string {
  const found = categories.find((c) => c.id === id);
  if (found === undefined) return READABLE_ID.test(id) ? id : UNKNOWN_CATEGORY_LABEL;
  return found.archived ? `${found.name} (archived)` : found.name;
}

export interface OverviewOptions {
  readonly historyMonths?: number;
  readonly recentLimit?: number;
  /**
   * The as-of month of the plan snapshot. `/plan` always projects from the
   * current month, so the app passes that here: the dashboard card then shows
   * the same projection `/plan` opens with, whichever month the dashboard is
   * on. Defaults to the selected month.
   */
  readonly planMonth?: string | Month;
  /** Today's date, for the bills due this month. Defaults to the device's local date. */
  readonly today?: string;
}

/**
 * ONE authoritative fact snapshot for the whole Overview page.
 *
 * It reads the six required repositories in a single `Promise.all`, folds the
 * ledger and budget **once** each, and derives every displayed value from those
 * in-memory facts — it never re-reads the Store and no two sections can drift
 * because they share the same fold. The net-worth history and monthly-flow
 * series both sample the fixed month sequence ending at the selected month,
 * independent of whether a month has transactions (empty months are honest
 * zero/unchanged samples, never dropped).
 */
export async function loadOverview(
  store: Store,
  selectedMonth: string | Month,
  options?: OverviewOptions,
): Promise<OverviewModel> {
  const asOfMonth = typeof selectedMonth === 'string' ? month(selectedMonth) : selectedMonth;
  const historyMonths = Math.max(1, Math.floor(options?.historyMonths ?? DEFAULT_HISTORY_MONTHS));
  const recentLimit = Math.max(1, Math.floor(options?.recentLimit ?? DEFAULT_RECENT_LIMIT));

  const [accounts, transactions, assignments, goals, contributions, categories, holdings, prices, scenarios, recurringItems] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
    store.budgetAssignments.list(),
    store.goals.list(),
    store.goalContributions.list(),
    store.categories.list(),
    store.holdings.list(),
    store.holdingPrices.list(),
    store.planScenarios.list(),
    store.recurringItems.list(),
  ]);

  const ledger = Ledger.from(accounts, transactions);
  const budget = Budget.from(assignments, ledger);
  // The ledger above already validated exactly these facts, so the historical
  // fold reuses it instead of folding the transaction set a second time.
  const historical = HistoricalBalances.fromValidated(ledger, accounts, transactions);
  const currency = ledger.currency;
  const today = options?.today === undefined ? localDate(Date.now()) : calendarDate(options.today);

  const sequence = monthSequence(asOfMonth, historyMonths);
  const netWorthPoints: MoneyTimeSeriesPoint[] = [];
  const flowPeriods: MonthlyFlowPeriod[] = [];
  for (const m of sequence) {
    const from = monthStartDate(m);
    const to = monthEndDate(m);
    const flow = historical.flow(from, to);
    const value = historical.asOf(to).netWorth;
    netWorthPoints.push({
      id: `nw-${m}`,
      date: to,
      label: monthLabel(m),
      value,
      // The exact movement *within* this month: the point's own period is the
      // source, so the value is authoritative rather than a renderer's
      // difference between two neighbouring points.
      change: value.minus(historical.netWorthBefore(from)),
      sourcePeriod: { from, to },
      tone: toneOf(value),
    });
    const net = flow.income.plus(flow.expense);
    flowPeriods.push({
      id: `flow-${m}`,
      month: m,
      label: monthLabel(m),
      income: flow.income,
      spending: magnitude(flow.expense),
      net,
      sourcePeriod: { from, to },
      netTone: toneOf(net),
    });
  }

  const budgetRows = budget.monthResults(asOfMonth);
  const zero = Money.zero(currency);
  const monthFlow = flowPeriods[flowPeriods.length - 1]!;
  const pulseTotals = budgetRows.reduce(
    (acc, row) => ({
      assigned: acc.assigned.plus(row.assigned),
      available: acc.available.plus(row.available),
      spent: acc.spent.plus(row.spent),
      remaining: acc.remaining.plus(row.remaining),
      overspentCount: acc.overspentCount + (row.isOverspent ? 1 : 0),
      categoryCount: acc.categoryCount + 1,
    }),
    { assigned: zero, available: zero, spent: zero, remaining: zero, overspentCount: 0, categoryCount: 0 },
  );
  const budgetPulse: OverviewBudgetPulse = {
    ...pulseTotals,
    usedBp: usedShare(pulseTotals.spent, pulseTotals.available),
  };

  const goalPulse = availabilityPulse({ accounts, ledger, budgetRows, goals, contributions, month: asOfMonth });

  const orderedAccounts = [...accounts].sort(compareAccounts);
  const accountRows = orderedAccounts.map((account) => ({
    account,
    currentBalance: ledger.accountBalance(account.id),
    clearedBalance: ledger.clearedBalance(account.id),
    archived: account.archived ?? false,
  }));

  const recentTransactions = queryTransactions(transactions, accounts, {
    ...DEFAULT_QUERY,
    pageSize: recentLimit,
  });

  // ── Roadmap Stage 17 dashboard sections (same facts, same folds) ──────────
  const market = marketNetWorth(ledger, accounts, transactions, holdings, prices);
  const performance = market.performance;
  const investmentAccounts = accounts.filter((a) => a.type === 'investment');
  const categoryNames = new Map(categories.map((c) => [c.id, c.name] as const));
  const labelOf = (id: string): string => categoryLabel(id, categories);

  const spendingByCategory: OverviewCategorySpend[] = [];
  for (const [categoryId, value] of ledger.categoryNetSpendingForMonth(asOfMonth)) {
    if (value.isZero()) continue;
    spendingByCategory.push({ categoryId, label: labelOf(categoryId), value });
  }
  const uncategorized = ledger.uncategorizedNetSpendingForMonth(asOfMonth);
  if (!uncategorized.isZero()) spendingByCategory.push({ categoryId: UNCATEGORIZED_SPEND_ID, label: 'Uncategorized', value: uncategorized });
  spendingByCategory.sort((a, b) => {
    const diff = b.value.minorUnits - a.value.minorUnits;
    if (diff !== 0n) return diff > 0n ? 1 : -1;
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  });

  const budgetRowsOut: OverviewBudgetRow[] = budgetRows
    .filter((row) => !row.available.isZero() || !row.spent.isZero())
    .map((row) => ({
      categoryId: row.categoryId,
      name: labelOf(row.categoryId),
      available: row.available,
      spent: row.spent,
      remaining: row.remaining,
      isOverspent: row.isOverspent,
      usedBp: usedShare(row.spent, row.available),
    }))
    .sort((a, b) => {
      if (a.isOverspent !== b.isOverspent) return a.isOverspent ? -1 : 1;
      const diff = b.spent.minorUnits - a.spent.minorUnits;
      if (diff !== 0n) return diff > 0n ? 1 : -1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });

  const goalResults = calculateGoals(goals, contributions, asOfMonth);
  const goalRows: OverviewGoalRow[] = goals.map((goal, index) => {
    const { progress, planning } = goalResults[index]!;
    return {
      id: goal.id,
      name: goal.name,
      saved: progress.saved,
      target: progress.target,
      remaining: progress.remaining,
      completionBps: progress.completionBps,
      isComplete: progress.isComplete,
      isOverdue: planning.isOverdue,
      ...(goal.targetMonth !== undefined ? { targetMonth: goal.targetMonth } : {}),
      ...(planning.requiredMonthlyContribution !== undefined ? { requiredMonthly: planning.requiredMonthlyContribution } : {}),
    };
  });

  let plan: OverviewPlanSnapshot | null = null;
  const firstScenario = scenarios[0];
  if (firstScenario !== undefined && firstScenario.currency === currency) {
    const baseline = buildBaseline(
      { accounts, transactions, assignments, goals, contributions, holdings, prices },
      options?.planMonth === undefined ? asOfMonth : month(String(options.planMonth)),
      { ledger, historical, budget, market },
    );
    const run = projectScenario(baseline, firstScenario).result.base;
    plan = {
      scenarioId: firstScenario.id,
      name: firstScenario.name,
      horizonYears: firstScenario.horizonYears,
      finalMonth: run.final.month,
      finalNetWorth: run.final.netWorth,
      finalRealNetWorth: run.final.realNetWorth,
      fiMonth: run.milestones.find((m) => m.kind === 'financial-independence')?.month ?? null,
      scenarioCount: scenarios.length,
    };
  }

  const historyWindow = sequence.slice(-DASHBOARD_FLOW_MONTHS);
  const historyRows = new Map<string, Money[]>();
  historyWindow.forEach((m, index) => {
    const add = (categoryId: string, value: Money): void => {
      let row = historyRows.get(categoryId);
      if (row === undefined) {
        row = historyWindow.map(() => zero);
        historyRows.set(categoryId, row);
      }
      row[index] = value;
    };
    for (const [categoryId, value] of ledger.categoryNetSpendingForMonth(m)) add(categoryId, value);
    const none = ledger.uncategorizedNetSpendingForMonth(m);
    if (!none.isZero()) add(UNCATEGORIZED_SPEND_ID, none);
  });
  const categoryHistory: OverviewCategoryHistory = {
    months: historyWindow,
    rows: [...historyRows.entries()]
      .map(([categoryId, values]) => ({
        categoryId,
        label: categoryId === UNCATEGORIZED_SPEND_ID ? 'Uncategorized' : labelOf(categoryId),
        values,
      }))
      .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0)),
  };

  const monthlyFlow: MonthlyFlowSeries = {
    id: 'monthly-flow',
    label: 'Monthly flow',
    unit: 'money',
    currency,
    periods: flowPeriods,
  };

  return {
    month: asOfMonth,
    asOfDate: monthEndDate(asOfMonth),
    currency,
    netWorth: ledger.netWorth(),
    monthEndNetWorth: historical.asOf(monthEndDate(asOfMonth)).netWorth,
    accounts: accountRows,
    monthFlow: {
      income: monthFlow.income,
      spending: monthFlow.spending,
      ordinaryNet: monthFlow.net,
    },
    budgetPulse,
    goalPulse,
    recentTransactions,
    categoryNames,
    netWorthHistory: {
      id: 'net-worth-history',
      label: 'Net worth',
      unit: 'money',
      currency,
      points: netWorthPoints,
    },
    monthlyFlow,
    history: {
      months: historyMonths,
      from: sequence[0]!,
      to: sequence[sequence.length - 1]!,
      earliestFactDate: historical.earliestDate(),
      hasAnyTransaction: transactions.length > 0,
    },
    market: {
      ledgerNetWorth: market.ledgerNetWorth,
      marketAdjustment: market.marketAdjustment,
      marketNetWorth: market.marketNetWorth,
      marketAccountCount: performance.marketAccountCount,
      partialAccountCount: performance.partialAccountCount,
    },
    investments: investmentAccounts.length === 0 ? null : {
      accountCount: investmentAccounts.length,
      marketValue: performance.marketValue,
      netContributions: performance.netContributions,
      gain: performance.gain,
      gainBp: performance.gainBp,
      allocation: performance.allocation,
    },
    recentFlow: { ...monthlyFlow, id: 'recent-flow', periods: flowPeriods.slice(-DASHBOARD_FLOW_MONTHS) },
    savingsRateBp: monthFlow.income.isPositive() ? ratioBasisPoints(monthFlow.net, monthFlow.income) : null,
    spendingByCategory,
    budgetRows: budgetRowsOut,
    goalRows,
    plan,
    categoryHistory,
    upcomingBills: today.startsWith(asOfMonth) ? upcomingBills(recurringItems, today, currency) : null,
    categories,
  };
}