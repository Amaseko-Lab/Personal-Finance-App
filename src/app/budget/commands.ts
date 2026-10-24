import { createBudgetAssignment, type BudgetAssignment } from '../../domain/budget/assignment';
import { month, type Month } from '../../domain/budget/month';
import { assertRolloverPolicy, type RolloverPolicy } from '../../domain/budget/rollover-policy';
import { Money } from '../../domain/money/money';
import { Ledger } from '../../domain/ledger/ledger';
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
  const ledger = Ledger.from(await store.accounts.list(), []);
  if (assignment.assigned.currency !== ledger.currency) {
    throw new Error(`Assignment currency ${assignment.assigned.currency} does not match ledger currency ${ledger.currency}.`);
  }
  await store.budgetAssignments.upsert(assignment);
  return assignment;
}

/** Removes the monthly assignment, reverting this month's rollover to the nearest prior assignment. */
export async function resetAssignment(store: Store, categoryId: string, monthValue: string | Month): Promise<void> {
  await store.budgetAssignments.delete(categoryId, month(monthValue));
}

/**
 * How much of an overspend Ready to assign can cover: the whole overspend, or
 * all of Ready to assign when that is smaller; zero when nothing is ready.
 */
export function coverAmount(overspent: Money, readyToAssign: Money): Money {
  const over = overspent.abs();
  if (!readyToAssign.isPositive()) return Money.zero(over.currency);
  return readyToAssign.isLessThan(over) ? readyToAssign : over;
}

export interface CoverInput {
  readonly categoryId: string;
  readonly month: Month;
  /** This month's assigned amount (`$0` when there is no assignment). */
  readonly assigned: Money;
  /** The effective rollover, kept on the raised assignment. */
  readonly rollover: RolloverPolicy;
  readonly amount: Money;
  /** The assignment to put back on Undo; `undefined` deletes instead. */
  readonly previous: BudgetAssignment | undefined;
}

/** Raises the assignment by `amount`; returns the Undo that restores the old one. */
export async function coverFromReady(store: Store, input: CoverInput): Promise<{ readonly saved: BudgetAssignment; readonly undo: () => Promise<void> }> {
  const saved = await saveAssignment(store, {
    categoryId: input.categoryId,
    month: input.month,
    assigned: input.assigned.plus(input.amount),
    rollover: input.rollover,
  });
  const previous = input.previous;
  return {
    saved,
    undo: async () => {
      if (previous === undefined) await resetAssignment(store, input.categoryId, input.month);
      else await store.budgetAssignments.upsert(previous);
    },
  };
}

/** Copies `assignments` (amount and rollover) into `target`; returns the Undo that removes them. */
export async function copyAssignments(store: Store, assignments: readonly BudgetAssignment[], target: Month): Promise<() => Promise<void>> {
  const copied: string[] = [];
  const undo = async (): Promise<void> => {
    for (const categoryId of copied) await resetAssignment(store, categoryId, target);
  };
  try {
    for (const source of assignments) {
      await saveAssignment(store, { categoryId: source.categoryId, month: target, assigned: source.assigned, rollover: source.rollover });
      copied.push(source.categoryId);
    }
  } catch (error) {
    // All or nothing: a half-copied month is harder to read than none.
    await undo();
    throw error;
  }
  return undo;
}
