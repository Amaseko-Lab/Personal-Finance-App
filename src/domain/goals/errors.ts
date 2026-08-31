/**
 * Goals module — typed domain errors.
 *
 * Mirrors the budget module's error style: every rejected invalid or ambiguous
 * goal state is a typed error carrying a machine `code`, never a silent
 * coercion or a bare message.
 */

/** Base class for every goals-module error. */
export class GoalError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** Thrown when a goal record violates its intra-record invariants. */
export class InvalidGoalError extends GoalError {
  constructor(message: string) {
    super(message, 'invalid_goal');
  }
}

/** Thrown when a contribution record violates its invariants. */
export class InvalidGoalContributionError extends GoalError {
  constructor(message: string) {
    super(message, 'invalid_goal_contribution');
  }
}

/**
 * Thrown when two authoritative contribution records share the same id within
 * one calculation input. Duplicate identity must never be silently
 * double-counted into a goal's saved amount.
 */
export class DuplicateGoalContributionError extends GoalError {
  constructor(id: string) {
    super(`duplicate goal contribution id '${id}'`, 'duplicate_goal_contribution');
  }
}

/**
 * Thrown when a contribution set mixes currencies against a goal whose target
 * carries a different currency. The single-currency MVP never mixes currencies
 * within one calculation.
 */
export class GoalCurrencyMismatchError extends GoalError {
  constructor(goalId: string, goalCurrency: string, contributionCurrency: string, contributionId: string) {
    super(
      `contribution '${contributionId}' for goal '${goalId}' has currency '${contributionCurrency}' ` +
        `but the goal target is '${goalCurrency}'`,
      'goal_currency_mismatch',
    );
  }
}

/** Thrown when a month string is not a real ISO `YYYY-MM` month (re-exported shape). */
export class InvalidGoalMonthError extends GoalError {
  constructor(message: string) {
    super(message, 'invalid_goal_month');
  }
}
