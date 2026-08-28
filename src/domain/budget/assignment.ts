import { Money } from '../money/money';
import { month, type Month } from './month';
import { assertRolloverPolicy, type RolloverPolicy } from './rollover-policy';
import { InvalidBudgetAssignmentError } from './errors';

/**
 * An authoritative monthly budget assignment: how much is allocated to a category
 * for a calendar month, and that month's rollover policy.
 *
 * It intentionally stores **only** the authoritative, user-set inputs — never
 * derived values (spending, remaining, overspend, carry-in). Those are always
 * recomputed by the `Budget` engine (derived-state philosophy): editing an
 * assignment simply changes the input set and every calculated result follows.
 *
 * `assigned` is required to be non-negative: a budget allocates an amount to be
 * spent. Overspending is *represented* by `remaining` going negative (spent >
 * available), never by a negative allocation.
 */
export interface BudgetAssignment {
  readonly categoryId: string;
  readonly month: Month;
  /** The amount allocated to this category for this month. Non-negative money. */
  readonly assigned: Money;
  /** The rollover policy governing how this month's ending balance is carried forward. */
  readonly rollover: RolloverPolicy;
}

export interface CreateBudgetAssignmentInput {
  readonly categoryId: string;
  /** Accepts a raw `YYYY-MM` string for call-site convenience; validated here. */
  readonly month: string | Month;
  readonly assigned: Money;
  readonly rollover: RolloverPolicy;
}

/**
 * Constructs a {@link BudgetAssignment}, enforcing the intra-record invariants
 * that do not depend on the rest of the budget:
 *   - non-empty `categoryId` and a valid `YYYY-MM` month;
 *   - a valid rollover policy;
 *   - `assigned` is exact, single-currency Money and **non-negative**.
 *
 * Cross-record invariants (duplicate `(categoryId, month)`, currency vs ledger)
 * are enforced by {@link BudgetEngine}.
 */
export function createBudgetAssignment(input: CreateBudgetAssignmentInput): BudgetAssignment {
  if (!input.categoryId) {
    throw new InvalidBudgetAssignmentError('a budget assignment requires a non-empty categoryId');
  }
  const budgetMonth = typeof input.month === 'string' ? month(input.month) : input.month;
  assertRolloverPolicy(input.rollover);
  if (input.assigned.isNegative()) {
    throw new InvalidBudgetAssignmentError(
      `budget assignment for '${input.categoryId}' in '${budgetMonth}' cannot be negative (got ${input.assigned.toDecimalString()})`,
    );
  }
  return {
    categoryId: input.categoryId,
    month: budgetMonth,
    assigned: input.assigned,
    rollover: input.rollover,
  };
}