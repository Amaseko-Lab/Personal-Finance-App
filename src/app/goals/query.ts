import { Budget } from '../../domain/budget/budget';
import { month, type Month } from '../../domain/budget/month';
import { calculateGoals, type Goal, type GoalContribution, type GoalResult } from '../../domain/goals';
import type { Account } from '../../domain/ledger/account';
import { Ledger } from '../../domain/ledger/ledger';
import type { Category } from '../../domain/categorization/category';
import type { Money } from '../../domain/money/money';
import type { Store } from '../../store';
import { availabilityPulse } from './availability';
import { GoalDeadlineImpossible } from './errors';

export interface GoalRow {
  readonly goal: Goal;
  readonly result: GoalResult;
  readonly contributions: readonly GoalContribution[];
  readonly account: Account | undefined;
  readonly category: Category | undefined;
  readonly suggestedMonthlyContribution: Money | undefined;
  readonly deadlineWarning: GoalDeadlineImpossible | undefined;
}

export interface GoalsModel {
  readonly month: Month;
  readonly currency: string;
  readonly goals: readonly GoalRow[];
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly liquidCleared: Money;
  readonly budgetRemaining: Money;
  readonly allocatedToGoals: Money;
  readonly availableToBudget: Money;
  readonly availableCapacity: Money;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareContributions(left: GoalContribution, right: GoalContribution): number {
  return compareText(left.date, right.date) || compareText(left.id, right.id);
}

/**
 * Compose the authoritative ledger, budget, and goal facts for the goals view.
 *
 * The equation is intentionally kept at this application seam because neither
 * the ledger nor the budget domain owns the other module's allocation metadata:
 * `availableToBudget = liquidCleared - budgetRemaining - allocatedToGoals`.
 */
export async function loadGoals(store: Store, selectedMonth: string): Promise<GoalsModel> {
  const asOfMonth = month(selectedMonth);
  const [accounts, transactions, assignments, goals, contributions, categories] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
    store.budgetAssignments.list(),
    store.goals.list(),
    store.goalContributions.list(),
    store.categories.list(),
  ]);
  const ledger = Ledger.from(accounts, transactions);
  const budget = Budget.from(assignments, ledger);
  const budgetRows = budget.monthResults(asOfMonth);
  const currency = ledger.currency;

  const orderedGoals = [...goals].sort((left, right) => compareText(left.id, right.id));
  const orderedContributions = [...contributions].sort(compareContributions);
  const results = calculateGoals(orderedGoals, orderedContributions, asOfMonth);
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const categoriesById = new Map(categories.map((category) => [category.id, category]));

  // The Stage 9 liquid/allocation equation lives in one pure helper shared with
  // the Overview read model, so the two views can never disagree on it.
  const pulse = availabilityPulse({
    accounts,
    ledger,
    budgetRows,
    goals: orderedGoals,
    contributions: orderedContributions,
    month: asOfMonth,
  });
  const { liquidCleared, budgetRemaining, allocatedToGoals, availableToBudget, availableCapacity } = pulse;

  const rows = orderedGoals.map((goal, index) => {
    const result = results[index]!;
    const goalContributions = orderedContributions.filter((contribution) => contribution.goalId === goal.id);
    const required = result.planning.requiredMonthlyContribution;
    const suggestedMonthlyContribution =
      required === undefined
        ? undefined
        : required.isLessThan(availableCapacity)
          ? required
          : availableCapacity;
    const deadlineWarning =
      required !== undefined && required.isGreaterThan(availableCapacity)
        ? new GoalDeadlineImpossible(goal.id, required, availableCapacity)
        : undefined;
    return {
      goal,
      result,
      contributions: goalContributions,
      account: goal.accountId === undefined ? undefined : accountsById.get(goal.accountId),
      category: goal.categoryId === undefined ? undefined : categoriesById.get(goal.categoryId),
      suggestedMonthlyContribution,
      deadlineWarning,
    };
  });

  return {
    month: asOfMonth,
    currency,
    goals: rows,
    accounts: [...accounts].sort((left, right) => compareText(left.name, right.name) || compareText(left.id, right.id)),
    categories: [...categories].sort((left, right) => compareText(left.name, right.name) || compareText(left.id, right.id)),
    liquidCleared,
    budgetRemaining,
    allocatedToGoals,
    availableToBudget,
    availableCapacity,
  };
}
