/**
 * Goals module — the savings-goals domain (Stage 3).
 *
 * Pure, framework-independent TypeScript with **no React**, **no DOM**, **no
 * database**, and **no floating point** for authoritative money. It builds on
 * the `Money` primitive (`src/domain/money`) and reuses the budget module's
 * timezone-free `Month` model for target months.
 *
 * Architecture boundary: `ledger → budget / goals → application/query layer`.
 * Goals do not import the ledger (progress derives from explicit contribution
 * records, never from account balances — see `goal.ts`) and do not import the
 * budget engine (a budget category is never implicitly a goal). Persistence
 * lives behind the Store/repository seam and never leaks into these models.
 */
export type { Goal, GoalContribution, CreateGoalInput, CreateGoalContributionInput } from './goal';
export { createGoal, createGoalContribution, groupContributionsByGoal } from './goal';

export type { GoalProgress, GoalPlanning, GoalResult } from './progress';
export {
  calculateGoal,
  calculateGoals,
  monthsRemaining,
  monthAfter,
} from './progress';

export {
  GoalError,
  InvalidGoalError,
  InvalidGoalContributionError,
  InvalidGoalMonthError,
  DuplicateGoalContributionError,
  GoalCurrencyMismatchError,
} from './errors';
