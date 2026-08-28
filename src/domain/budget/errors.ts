/**
 * Budget module — typed domain errors.
 *
 * The budget engine rejects invalid or ambiguous budget state with a typed error
 * so callers can branch on the failure cause rather than parsing messages.
 * Following the product principle "no silent coercing of invalid financial
 * state", these are thrown wherever an invariant is violated, and they carry a
 * machine `code` so an application layer can map them to user-facing copy.
 */

/** Base class for every budget-module error. */
export class BudgetError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** Thrown when a budget month string is not a real ISO `YYYY-MM` month. */
export class InvalidMonthError extends BudgetError {
  constructor(message: string) {
    super(message, 'invalid_month');
  }
}

/** Thrown when a rollover policy value is not one of `none | surplus_only | full`. */
export class InvalidRolloverPolicyError extends BudgetError {
  constructor(message: string) {
    super(message, 'invalid_rollover_policy');
  }
}

/** Thrown when a budget assignment violates its intra-record invariants. */
export class InvalidBudgetAssignmentError extends BudgetError {
  constructor(message: string) {
    super(message, 'invalid_budget_assignment');
  }
}

/**
 * Thrown when two authoritative budget assignments share the same
 * `(categoryId, month)` key — a category must have exactly one assignment per
 * month; duplicates are rejected, never summed or silently resolved.
 */
export class DuplicateBudgetAssignmentError extends BudgetError {
  constructor(categoryId: string, month: string) {
    super(
      `duplicate budget assignment for category '${categoryId}' in month '${month}'`,
      'duplicate_budget_assignment',
    );
  }
}