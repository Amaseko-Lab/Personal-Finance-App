import { createBudgetAssignment, type BudgetAssignment } from '../../domain/budget/assignment';
import { month, type Month } from '../../domain/budget/month';
import { assertRolloverPolicy, type RolloverPolicy } from '../../domain/budget/rollover-policy';
import { Money } from '../../domain/money/money';
import type { Store } from '../../store';

export interface SaveAssignmentInput {
  readonly categoryId: string;
  readonly month: string | Month;
  readonly assigned: Money;
  readonly rollover: RolloverPolicy;
}

/** Validates and persists the monthly assignment (INSERT-OR-UPDATE on category+month). */
export async function saveAssignment(store: Store, input: SaveAssignmentInput): Promise<BudgetAssignment> {
  const assignment = createBudgetAssignment({
    categoryId: input.categoryId,
    month: input.month,
    assigned: input.assigned,
    rollover: assertRolloverPolicy(input.rollover),
  });
  await store.budgetAssignments.upsert(assignment);
  return assignment;
}

/** Removes the monthly assignment, reverting this month's rollover to the nearest prior assignment. */
export async function resetAssignment(store: Store, categoryId: string, monthValue: string | Month): Promise<void> {
  await store.budgetAssignments.delete(categoryId, month(monthValue));
}