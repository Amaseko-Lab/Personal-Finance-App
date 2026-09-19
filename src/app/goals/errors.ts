import type { Money } from '../../domain/money/money';

/**
 * Query-layer warning: the exact monthly amount needed for a deadline exceeds
 * the currently uncontracted planning capacity. This is never used to mutate or
 * clamp authoritative goal contributions.
 */
export class GoalDeadlineImpossible extends Error {
  readonly code = 'goal_deadline_impossible' as const;
  readonly goalId: string;
  readonly required: Money;
  readonly capacity: Money;

  constructor(goalId: string, required: Money, capacity: Money) {
    super(
      `goal '${goalId}' requires ${required.toDecimalString()} per month, ` +
        `but only ${capacity.toDecimalString()} is available to budget`,
    );
    this.name = 'GoalDeadlineImpossible';
    this.goalId = goalId;
    this.required = required;
    this.capacity = capacity;
  }
}

/** Cross-record validation for a contribution mutation. */
export class GoalContributionCurrencyMismatchError extends Error {
  readonly code = 'goal_contribution_currency_mismatch' as const;

  constructor(goalId: string, goalCurrency: string, contributionCurrency: string) {
    super(
      `contribution for goal '${goalId}' uses currency ${contributionCurrency}, ` +
        `but the goal target uses currency ${goalCurrency}`,
    );
    this.name = 'GoalContributionCurrencyMismatchError';
  }
}
