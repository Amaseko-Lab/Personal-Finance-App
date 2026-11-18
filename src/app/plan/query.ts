/**
 * The Plan read model (roadmap Stage 15).
 *
 * ONE Store snapshot per load (accounts, transactions, budget assignments,
 * goals, contributions, holdings, prices, scenarios) builds the **baseline** —
 * where a projection starts — entirely from existing authorities:
 *
 *   - cash, investments and debt are cleared balances by account type, with
 *     investment accounts at market value through the Stage 16
 *     `marketNetWorth` authority (so `cash + investments + debt` equals the
 *     market-value net worth shown everywhere else);
 *   - trailing income and spending are the averages of the last complete
 *     months (up to 12, never before the first cleared fact) from
 *     `HistoricalBalances.flow`, the Overview's flow authority;
 *   - budget spending is `Budget.monthResults(asOf)` assigned total;
 *   - goals are `calculateGoals` remaining amounts and target months.
 *
 * The projection itself is the pure `project()` engine. Scenarios are
 * assumptions; nothing here writes.
 */

import { Budget } from '../../domain/budget/budget';
import { monthEndDate, monthStartDate, shiftMonth, type Month } from '../../domain/budget/month';
import type { BudgetAssignment } from '../../domain/budget/assignment';
import type { Account, AccountType } from '../../domain/ledger/account';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Category } from '../../domain/categorization/category';
import type { Goal, GoalContribution } from '../../domain/goals';
import type { Holding, HoldingPrice } from '../../domain/investments';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { Ledger } from '../../domain/ledger/ledger';
import { Money } from '../../domain/money/money';
import { averageOf } from '../../domain/money/ratio';
import { calculateGoals } from '../../domain/goals';
import {
  adjustedSpending,
  createPlanScenario,
  defaultScenarioInput,
  project,
  type PlanScenario,
  type ProjectionGoal,
  type ProjectionResult,
  type ProjectionStart,
} from '../../domain/planning';
import type { Store } from '../../store';
import { marketNetWorth, type MarketNetWorth } from '../investments/market-value';

export const TRAILING_MONTHS = 12;

/** One category's average monthly spending over the baseline's trailing months. */
export interface CategorySpendingRow {
  readonly categoryId: string;
  readonly name: string;
  readonly archived: boolean;
  /** Signed net spending per month (charges positive, refunds negative), like Reports and Budget. */
  readonly monthly: Money;
}

export interface PlanBaseline {
  readonly asOfMonth: Month;
  readonly currency: string;
  /** Checking, savings and cash accounts (cleared, signed). */
  readonly cash: Money;
  /** Investment accounts at market value where fully priced, else ledger balance. */
  readonly investments: Money;
  /** Credit cards and liabilities (cleared, signed). */
  readonly debt: Money;
  /** cash + investments + debt — the market-value net worth. */
  readonly netWorth: Money;
  readonly ledgerNetWorth: Money;
  /** Average cleared ordinary income per month over `trailingMonths`. */
  readonly trailingIncome: Money;
  /** Average cleared ordinary spending magnitude per month over `trailingMonths`. */
  readonly trailingSpending: Money;
  /**
   * Average monthly net spending per category over the same `trailingMonths`
   * (same months, same divisor, same rounding as `trailingSpending`). Includes
   * every active category, and an archived one only if it has spending or is
   * named in `keepCategoryIds`. Empty when `trailingMonths` is 0.
   */
  readonly categorySpending: readonly CategorySpendingRow[];
  /** Average monthly net spending with no category (read-only; it cannot be changed in a plan). */
  readonly uncategorizedSpending: Money;
  /** Complete months averaged (0 when there is no history yet). */
  readonly trailingMonths: number;
  readonly trailingFrom: Month | null;
  readonly trailingTo: Month | null;
  /** Total assigned in the as-of month's budget, or null without any assignment. */
  readonly budgetSpending: Money | null;
  readonly goals: readonly ProjectionGoal[];
  /** Exact sum of every goal's remaining amount. */
  readonly goalsRemaining: Money;
  readonly hasAnyFacts: boolean;
}

export type SpendingSource = 'trailing' | 'budget' | 'manual' | 'trailing-fallback';

export interface PlanProjection {
  readonly scenario: PlanScenario;
  readonly start: ProjectionStart;
  readonly incomeSource: 'trailing' | 'manual';
  readonly spendingSource: SpendingSource;
  /** Monthly spending from the scenario's basis, before category changes. */
  readonly basisSpending: Money;
  /** Exact sum of the scenario's category changes. */
  readonly categoryChangeTotal: Money;
  /** True when the changes would have taken spending below zero, so it was held at zero. */
  readonly spendingClamped: boolean;
  readonly result: ProjectionResult;
}

export interface PlanComparisonRow {
  readonly scenario: PlanScenario;
  readonly finalNetWorth: Money;
  readonly finalRealNetWorth: Money;
  readonly fiMonth: Month | null;
}

export interface PlanModel {
  readonly baseline: PlanBaseline;
  readonly scenarios: readonly PlanScenario[];
  /** The selected saved scenario, or an unsaved default draft when none exist. */
  readonly active: PlanProjection;
  readonly isDraft: boolean;
  readonly comparisons: readonly PlanComparisonRow[];
}

const CASH_TYPES: ReadonlySet<AccountType> = new Set(['checking', 'savings', 'cash']);
const DEBT_TYPES: ReadonlySet<AccountType> = new Set(['credit', 'liability']);

/** The facts a baseline is built from (one Store snapshot). */
export interface PlanFacts {
  readonly accounts: readonly Account[];
  readonly transactions: readonly Transaction[];
  readonly assignments: readonly BudgetAssignment[];
  readonly goals: readonly Goal[];
  readonly contributions: readonly GoalContribution[];
  readonly holdings: readonly Holding[];
  readonly prices: readonly HoldingPrice[];
  /** Categories for the per-category baseline; omitted means no category rows. */
  readonly categories?: readonly Category[];
}

/** Folds a caller already holds over exactly these facts, so they are not repeated. */
export interface PlanFolds {
  readonly ledger: Ledger;
  readonly historical: HistoricalBalances;
  readonly budget: Budget;
  readonly market: MarketNetWorth;
}

/** Build the baseline from one fact snapshot. */
export async function loadBaseline(store: Store, asOfMonth: Month): Promise<{ baseline: PlanBaseline; scenarios: PlanScenario[] }> {
  const [accounts, transactions, assignments, goals, contributions, holdings, prices, scenarios, categories] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
    store.budgetAssignments.list(),
    store.goals.list(),
    store.goalContributions.list(),
    store.holdings.list(),
    store.holdingPrices.list(),
    store.planScenarios.list(),
    store.categories.list(),
  ]);
  // An archived category stays listed while any scenario still changes it.
  const keepCategoryIds = new Set(scenarios.flatMap((scenario) => scenario.categoryChanges.map((entry) => entry.categoryId)));
  return {
    baseline: buildBaseline({ accounts, transactions, assignments, goals, contributions, holdings, prices, categories }, asOfMonth, undefined, keepCategoryIds),
    scenarios,
  };
}

/** The baseline over already-read facts (pure). Pass `folds` to reuse a caller's ledger, history, budget and valuation. */
export function buildBaseline(facts: PlanFacts, asOfMonth: Month, folds?: PlanFolds, keepCategoryIds: ReadonlySet<string> = new Set()): PlanBaseline {
  const { accounts, transactions, assignments, goals, contributions, holdings, prices } = facts;
  const ledger = folds?.ledger ?? Ledger.from(accounts, transactions);
  const currency = ledger.currency;
  const zero = Money.zero(currency);
  const market = folds?.market ?? marketNetWorth(ledger, accounts, transactions, holdings, prices);
  const marketByAccount = new Map(market.performance.accounts.map((a) => [a.account.id, a.marketValue] as const));

  let cash = zero;
  let investments = zero;
  let debt = zero;
  for (const account of accounts) {
    const balance = ledger.clearedBalance(account.id);
    if (account.type === 'investment') investments = investments.plus(marketByAccount.get(account.id) ?? balance);
    else if (DEBT_TYPES.has(account.type)) debt = debt.plus(balance);
    else if (CASH_TYPES.has(account.type)) cash = cash.plus(balance);
  }

  // Trailing averages over complete months before the as-of month, never
  // reaching back before the first cleared fact. A partly covered first month
  // (the earliest fact is not on that month's first day) holds only a few days
  // of flow, so dividing it as a whole month biases the averages low: it is
  // left out, unless it is the only month available (then it is all there is).
  const historical = folds?.historical ?? HistoricalBalances.fromValidated(ledger, accounts, transactions);
  const earliest = historical.earliestDate();
  const lastComplete = shiftMonth(asOfMonth, -1);
  let months = 0;
  let incomeTotal = zero;
  let spendingTotal = zero;
  let trailingFrom: Month | null = null;
  const categoryTotals = new Map<string, Money>();
  let uncategorizedTotal = zero;
  if (earliest !== undefined) {
    const firstMonth = earliest.slice(0, 7);
    const firstIsPartial = earliest > monthStartDate(firstMonth as Month);
    for (let i = TRAILING_MONTHS - 1; i >= 0; i -= 1) {
      const m = shiftMonth(lastComplete, -i);
      if (m < firstMonth) continue;
      if (m === firstMonth && firstIsPartial && m !== lastComplete) continue;
      const flow = historical.flow(monthStartDate(m), monthEndDate(m));
      incomeTotal = incomeTotal.plus(flow.income);
      spendingTotal = spendingTotal.plus(flow.expense);
      for (const [categoryId, value] of ledger.categoryNetSpendingForMonth(m)) {
        categoryTotals.set(categoryId, (categoryTotals.get(categoryId) ?? zero).plus(value));
      }
      uncategorizedTotal = uncategorizedTotal.plus(ledger.uncategorizedNetSpendingForMonth(m));
      months += 1;
      trailingFrom ??= m;
    }
  }
  const trailingIncome = months === 0 ? zero : averageOf(incomeTotal, months);
  const trailingSpendingSigned = months === 0 ? zero : averageOf(spendingTotal, months);

  const categorySpending: CategorySpendingRow[] = months === 0 ? [] : (facts.categories ?? [])
    .map((category) => {
      const total = categoryTotals.get(category.id);
      return { categoryId: category.id, name: category.name, archived: category.archived, monthly: total === undefined ? zero : averageOf(total, months) };
    })
    .filter((row) => !row.archived || !row.monthly.isZero() || keepCategoryIds.has(row.categoryId))
    .sort((a, b) => (a.name === b.name ? (a.categoryId < b.categoryId ? -1 : 1) : a.name < b.name ? -1 : 1));

  const budget = folds?.budget ?? Budget.from(assignments, ledger);
  const rows = budget.monthResults(asOfMonth);
  const budgetSpending = rows.some((row) => row.assigned.isPositive())
    ? rows.reduce((sum, row) => sum.plus(row.assigned), zero)
    : null;

  const goalResults = calculateGoals(goals, contributions, asOfMonth);
  const goalRows: ProjectionGoal[] = goals.map((goal, index) => ({
    id: goal.id,
    name: goal.name,
    remaining: goalResults[index]!.progress.remaining,
    ...(goal.targetMonth !== undefined ? { targetMonth: goal.targetMonth } : {}),
  }));

  return {
    asOfMonth,
    currency,
    cash,
    investments,
    debt,
    netWorth: cash.plus(investments).plus(debt),
    ledgerNetWorth: market.ledgerNetWorth,
    trailingIncome: trailingIncome.isNegative() ? zero : trailingIncome,
    trailingSpending: trailingSpendingSigned.abs(),
    categorySpending,
    uncategorizedSpending: months === 0 ? zero : averageOf(uncategorizedTotal, months),
    trailingMonths: months,
    trailingFrom,
    trailingTo: months === 0 ? null : lastComplete,
    budgetSpending,
    goals: goalRows,
    goalsRemaining: goalRows.reduce((sum, goal) => sum.plus(goal.remaining), zero),
    hasAnyFacts: transactions.length > 0,
  };
}

/** The projection start for a scenario over a baseline (income and spending per the scenario's basis). */
export function startFor(baseline: PlanBaseline, scenario: PlanScenario): {
  start: ProjectionStart;
  incomeSource: 'trailing' | 'manual';
  spendingSource: SpendingSource;
  basisSpending: Money;
  categoryChangeTotal: Money;
  spendingClamped: boolean;
} {
  const incomeSource = scenario.monthlyIncome !== undefined ? 'manual' : 'trailing';
  let spendingSource: SpendingSource;
  let monthlySpending: Money;
  if (scenario.spendingBasis === 'manual' && scenario.monthlySpending !== undefined) {
    spendingSource = 'manual';
    monthlySpending = scenario.monthlySpending;
  } else if (scenario.spendingBasis === 'budget' && baseline.budgetSpending !== null) {
    spendingSource = 'budget';
    monthlySpending = baseline.budgetSpending;
  } else {
    spendingSource = scenario.spendingBasis === 'budget' ? 'trailing-fallback' : 'trailing';
    monthlySpending = baseline.trailingSpending;
  }
  // Category changes sit on top of whichever basis was used, never below zero.
  const adjusted = adjustedSpending(monthlySpending, scenario.categoryChanges);
  return {
    incomeSource,
    spendingSource,
    basisSpending: monthlySpending,
    categoryChangeTotal: adjusted.changeTotal,
    spendingClamped: adjusted.clamped,
    start: {
      asOfMonth: baseline.asOfMonth,
      cash: baseline.cash,
      investments: baseline.investments,
      debt: baseline.debt,
      monthlyIncome: scenario.monthlyIncome ?? baseline.trailingIncome,
      monthlySpending: adjusted.spending,
      goals: baseline.goals,
    },
  };
}

/** Project a scenario over a baseline. Pure — safe for live previews while editing. */
export function projectScenario(baseline: PlanBaseline, scenario: PlanScenario): PlanProjection {
  const { start, incomeSource, spendingSource, basisSpending, categoryChangeTotal, spendingClamped } = startFor(baseline, scenario);
  return { scenario, start, incomeSource, spendingSource, basisSpending, categoryChangeTotal, spendingClamped, result: project(scenario, start) };
}

/** An unsaved scenario with the default assumptions, for a first visit. */
export function draftScenario(currency: string): PlanScenario {
  return createPlanScenario(defaultScenarioInput('draft', currency));
}

export async function loadPlan(store: Store, asOfMonth: Month, selectedId: string | null): Promise<PlanModel> {
  const { baseline, scenarios } = await loadBaseline(store, asOfMonth);
  const selected = scenarios.find((s) => s.id === selectedId) ?? scenarios[0];
  const isDraft = selected === undefined;
  const active = projectScenario(baseline, selected ?? draftScenario(baseline.currency));
  const comparisons = scenarios.map((scenario) => {
    const projection = scenario.id === active.scenario.id ? active : projectScenario(baseline, scenario);
    const fi = projection.result.base.milestones.find((m) => m.kind === 'financial-independence');
    return {
      scenario,
      finalNetWorth: projection.result.base.final.netWorth,
      finalRealNetWorth: projection.result.base.final.realNetWorth,
      fiMonth: fi?.month ?? null,
    };
  });
  return { baseline, scenarios, active, isDraft, comparisons };
}
