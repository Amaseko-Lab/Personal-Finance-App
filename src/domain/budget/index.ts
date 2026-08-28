/**
 * Budget module — the Stage 1C monthly budgeting engine.
 *
 * Pure, framework-independent TypeScript with **no React**, **no DOM**, **no
 * database**, and **no floating point** for money. It builds on the `Money`
 * primitive (`src/domain/money`) and the Stage 1B ledger's spending derivation
 * (`src/domain/ledger`), and implements canonical months, rollover policies,
 * budget assignments, and the deterministic derived budget queries.
 *
 * Architecture boundary: `ledger → budget engine → application/query layer`.
 * The budget engine never re-classifies transactions; it reuses the ledger's
 * authoritative category-spending semantics for its `spent` input.
 */
export type { Month } from './month';
export {
  month,
  compareMonths,
  isMonthBefore,
  nextMonth,
  previousMonth,
  shiftMonth,
} from './month';

export type { RolloverPolicy } from './rollover-policy';
export {
  ROLLOVER_POLICIES,
  assertRolloverPolicy,
  rolloverCarry,
  policyCarriesDeficit,
} from './rollover-policy';

export type { BudgetAssignment, CreateBudgetAssignmentInput } from './assignment';
export { createBudgetAssignment } from './assignment';

export type { CategoryMonthResult } from './budget';
export { Budget } from './budget';

export {
  BudgetError,
  InvalidMonthError,
  InvalidRolloverPolicyError,
  InvalidBudgetAssignmentError,
  DuplicateBudgetAssignmentError,
} from './errors';