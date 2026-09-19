import { createGoal, createGoalContribution, type CreateGoalContributionInput, type CreateGoalInput, type Goal, type GoalContribution } from '../../domain/goals';
import type { Store } from '../../store';
import { GoalContributionCurrencyMismatchError } from './errors';

export async function saveGoal(store: Store, input: CreateGoalInput | Goal): Promise<Goal> {
  const goal = createGoal(input);
  const existing = await store.goals.get(goal.id);
  if (existing === undefined) await store.goals.create(goal);
  else {
    const contributions = await store.goalContributions.list(goal.id);
    const mismatch = contributions.find((contribution) => contribution.amount.currency !== goal.target.currency);
    if (mismatch !== undefined) {
      throw new GoalContributionCurrencyMismatchError(
        goal.id,
        goal.target.currency,
        mismatch.amount.currency,
      );
    }
    await store.goals.update(goal);
  }
  return goal;
}

export async function deleteGoal(store: Store, id: string): Promise<void> {
  await store.goals.delete(id);
}

export async function saveContribution(
  store: Store,
  input: CreateGoalContributionInput | GoalContribution,
): Promise<GoalContribution> {
  const contribution = createGoalContribution(input);
  const goal = await store.goals.get(contribution.goalId);
  if (goal === undefined) {
    throw new Error(`cannot save contribution '${contribution.id}': goal '${contribution.goalId}' does not exist`);
  }
  if (goal.target.currency !== contribution.amount.currency) {
    throw new GoalContributionCurrencyMismatchError(
      contribution.goalId,
      goal.target.currency,
      contribution.amount.currency,
    );
  }
  const existing = await store.goalContributions.get(contribution.id);
  if (existing === undefined) await store.goalContributions.create(contribution);
  else await store.goalContributions.update(contribution);
  return contribution;
}

export async function deleteContribution(store: Store, id: string): Promise<void> {
  await store.goalContributions.delete(id);
}
