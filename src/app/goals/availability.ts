import type { Account } from '../../domain/ledger/account';
import type { Ledger } from '../../domain/ledger/ledger';
import type { CategoryMonthResult } from '../../domain/budget/budget';
import { calculateGoals, type Goal, type GoalContribution } from '../../domain/goals';
import { Money } from '../../domain/money/money';
import type { Month } from '../../domain/budget/month';

/**
 * The Stage 9 "liquid availability" allocation, kept as one pure helper so the
 * goals view and the Overview read model compose from the **same** equation and
 * can never disagree.
 *
 * Note the liquid universe here deliberately differs from the net-worth
 * universe: availability considers only non-archived checking/savings/cash
 * cleared balances, while net worth spans every account type including
 * liabilities, investments and archived accounts. The two rules are separate
 * by design and kept as two named concepts.
 */

/** The account types that count as "liquid" for availability planning. */
export const LIQUID_ACCOUNT_TYPES: ReadonlySet<Account['type']> = new Set(['checking', 'savings', 'cash']);

/** Cleared balances of non-archived checking + savings + cash accounts. */
export function liquidClearedBalances(accounts: readonly Account[], ledger: Ledger): Money {
  let total = Money.zero(ledger.currency);
  for (const account of accounts) {
    if (!account.archived && LIQUID_ACCOUNT_TYPES.has(account.type)) {
      total = total.plus(ledger.clearedBalance(account.id));
    }
  }
  return total;
}

/** The Stage 9 availability pulse as one pure value. */
export interface AvailabilityPulse {
  readonly liquidCleared: Money;
  readonly budgetRemaining: Money;
  readonly allocatedToGoals: Money;
  readonly availableToBudget: Money;
  readonly availableCapacity: Money;
}

/** Compose the availability inputs of an availability pulse call. */
export interface AvailabilityInput {
  readonly accounts: readonly Account[];
  readonly ledger: Ledger;
  readonly budgetRows: readonly CategoryMonthResult[];
  readonly goals: readonly Goal[];
  readonly contributions: readonly GoalContribution[];
  readonly month: Month;
}

/**
 * The unchanged Stage 9 equation, as one pure helper:
 *
 *   `availableToBudget = liquidCleared - budgetRemaining - allocatedToGoals`
 *
 * `budgetRemaining` is the signed sum of the month's category remainders (an
 * overspend is a negative remainder and *reduces* availability). `allocatedToGoals`
 * is the signed sum of every goal's saved contributions (withdrawals reduce it).
 * `availableCapacity` is the availability clamped at zero — guidance for
 * planning only; the signed `availableToBudget` is preserved for reporting.
 */
export function availabilityPulse(input: AvailabilityInput): AvailabilityPulse {
  const zero = Money.zero(input.ledger.currency);
  const liquidCleared = liquidClearedBalances(input.accounts, input.ledger);
  const budgetRemaining = input.budgetRows.reduce((sum, row) => sum.plus(row.remaining), zero);
  const results = calculateGoals(input.goals, input.contributions, input.month);
  const allocatedToGoals = results.reduce((sum, result) => sum.plus(result.progress.saved), zero);
  const availableToBudget = liquidCleared.minus(budgetRemaining).minus(allocatedToGoals);
  const availableCapacity = availableToBudget.isNegative() ? zero : availableToBudget;
  return { liquidCleared, budgetRemaining, allocatedToGoals, availableToBudget, availableCapacity };
}