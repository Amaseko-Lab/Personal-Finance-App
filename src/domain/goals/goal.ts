import { Money } from '../money/money';
import { month as parseMonth, type Month } from '../budget/month';
import {
  DuplicateGoalContributionError,
  GoalCurrencyMismatchError,
  InvalidGoalContributionError,
  InvalidGoalError,
  InvalidGoalMonthError,
} from './errors';

/**
 * An authoritative savings goal.
 *
 * Stores **only** the user-set authoritative inputs — never derived values
 * (saved, remaining, percentage, required monthly contribution). Those are
 * recomputed by the goal engine from the goal + its contribution records
 * (derived-state philosophy, same as balances and budgets).
 *
 * ## Progress model — explicit contributions (Option B)
 *
 * `saved` is the sum of the goal's own {@link GoalContribution} records. It is
 * NOT an account balance. Rationale: multiple goals can share one savings
 * account; deriving every goal's progress from the full account balance would
 * double-count the same money across goals. Explicit signed contributions
 * isolate each goal's funding exactly, support withdrawals/reallocation
 * (negative amounts), and never leak between goals.
 *
 * ## Target date — month precision
 *
 * Savings planning operates at calendar-month granularity (the required
 * contribution is a monthly amount), so `targetMonth` is a `YYYY-MM`
 * {@link Month}, not a `CalendarDate` — the same timezone-free month model the
 * budget engine uses. No `Date` object anywhere.
 */
export interface Goal {
  readonly id: string;
  readonly name: string;
  /** The exact savings target. Non-negative Money (zero target is valid). */
  readonly target: Money;
  /** Target calendar month `YYYY-MM`, when the goal has a deadline. */
  readonly targetMonth?: Month;
  /**
   * Optional planning metadata only — never authoritative progress:
   * an optional linked savings account (where contributions are expected to
   * come from) and an optional budget category. The engine never infers
   * progress from either.
   */
  readonly accountId?: string;
  readonly categoryId?: string;
}

export interface CreateGoalInput {
  readonly id: string;
  readonly name: string;
  readonly target: Money;
  readonly targetMonth?: string | Month;
  readonly accountId?: string;
  readonly categoryId?: string;
}

/**
 * An authoritative goal contribution (allocation) record: a signed amount
 * assigned to a goal on a calendar date.
 *
 * - **Signed on purpose.** A negative contribution is a withdrawal /
 *   reallocation / correction — goal allocation semantics, never an "expense".
 *   Moving $500 from Goal A to Goal B is a `−500` on A and `+500` on B.
 * - Identity is the `id`; duplicates within one calculation input are rejected.
 * - The `date` is a canonical `YYYY-MM-DD` calendar date (the ledger's date
 *   model); contribution ordering never depends on wall-clock time.
 */
export interface GoalContribution {
  readonly id: string;
  readonly goalId: string;
  readonly date: string;
  /** Signed minor-unit Money in the goal's currency. */
  readonly amount: Money;
}

export interface CreateGoalContributionInput {
  readonly id: string;
  readonly goalId: string;
  readonly date: string;
  readonly amount: Money;
}

/** Non-empty string check shared by id-like fields. */
function assertId(value: string, what: string): void {
  if (typeof value !== 'string' || value.length === 0) {
    throw new InvalidGoalError(`a goal requires a non-empty ${what}`);
  }
}

/**
 * Constructs a {@link Goal}, enforcing intra-record invariants:
 * non-empty id/name, exact non-negative target Money, and a valid `YYYY-MM`
 * target month when present. Cross-record invariants (currency consistency
 * with contributions, duplicate contribution ids) are enforced by the engine.
 */
export function createGoal(input: CreateGoalInput): Goal {
  assertId(input.id, 'id');
  assertId(input.name, 'name');
  if (input.target.isNegative()) {
    throw new InvalidGoalError(
      `goal '${input.id}' target cannot be negative (got ${input.target.toDecimalString()})`,
    );
  }
  let targetMonth: Month | undefined;
  if (input.targetMonth !== undefined) {
    try {
      targetMonth = typeof input.targetMonth === 'string' ? parseMonth(input.targetMonth) : input.targetMonth;
    } catch {
      throw new InvalidGoalMonthError(
        `goal '${input.id}' target month '${String(input.targetMonth)}' is not a valid YYYY-MM month`,
      );
    }
  }
  return {
    id: input.id,
    name: input.name,
    target: input.target,
    ...(targetMonth !== undefined ? { targetMonth } : {}),
    ...(input.accountId !== undefined ? { accountId: input.accountId } : {}),
    ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
  };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Constructs a {@link GoalContribution}, enforcing its intra-record
 * invariants: non-empty id/goalId, canonical `YYYY-MM-DD` date, and Money in
 * the goal's expected currency (currency pairing itself is cross-record and
 * checked by the engine). Zero and negative amounts are valid.
 */
export function createGoalContribution(input: CreateGoalContributionInput): GoalContribution {
  assertId(input.id, 'contribution id');
  if (typeof input.goalId !== 'string' || input.goalId.length === 0) {
    throw new InvalidGoalContributionError('a goal contribution requires a non-empty goalId');
  }
  if (typeof input.date !== 'string' || !ISO_DATE_RE.test(input.date)) {
    throw new InvalidGoalContributionError(
      `goal contribution '${input.id}' date must be a canonical YYYY-MM-DD string`,
    );
  }
  return {
    id: input.id,
    goalId: input.goalId,
    date: input.date,
    amount: input.amount,
  };
}

/**
 * Groups and validates contribution records for calculation.
 *
 * Rejects duplicate contribution ids (never double-count a record) and
 * contributions whose currency does not match their goal's target currency.
 * Contributions referencing goal ids outside `goals` are ignored (multi-goal
 * isolation — a caller may pass a shared contribution list).
 */
export function groupContributionsByGoal(
  goals: readonly Goal[],
  contributions: readonly GoalContribution[],
): ReadonlyMap<string, readonly GoalContribution[]> {
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const byGoal = new Map<string, GoalContribution[]>();
  const seenIds = new Set<string>();
  for (const c of contributions) {
    if (seenIds.has(c.id)) {
      throw new DuplicateGoalContributionError(c.id);
    }
    seenIds.add(c.id);
    const goal = goalById.get(c.goalId);
    if (goal === undefined) continue; // not one of ours — ignore, never leak
    if (c.amount.currency !== goal.target.currency) {
      throw new GoalCurrencyMismatchError(goal.id, goal.target.currency, c.amount.currency, c.id);
    }
    const list = byGoal.get(c.goalId) ?? [];
    list.push(c);
    byGoal.set(c.goalId, list);
  }
  return byGoal;
}
