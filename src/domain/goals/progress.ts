import { Money } from '../money/money';
import { nextMonth, type Month } from '../budget/month';
import type { Goal, GoalContribution } from './goal';
import { groupContributionsByGoal } from './goal';

/**
 * Goal progress & target-date planning — the derived query layer of the goals
 * module.
 *
 * Everything here is a **pure function of (goal, contributions, asOfMonth)**.
 * No wall clock, no randomness, no mutable state: recalculating after an
 * edit/delete of a contribution is just recomputing with a new input set —
 * there is no stored progress to repair (derived-state philosophy).
 *
 * ## Months-remaining rule (deterministic, documented)
 *
 * `monthsRemaining(goal, asOfMonth)` counts the **full contribution periods
 * after the current month, up to and including the target month**:
 *
 *   `2026-08` (asOf) → `2026-12` (target) = 4 periods (Sep, Oct, Nov, Dec).
 *
 * The current month is *excluded*: it is already underway, so its saving is not
 * plannable as a full period (align with the budget UX where the current month
 * is being spent now, and planning starts next month). If `asOfMonth` >=
 * `targetMonth` (or there is no target month), there is **no valid remaining
 * planning period**.
 *
 * ## Required monthly contribution (exact, ceiling)
 *
 * `requiredMonthly = ceil(remaining.minorUnits / monthsRemaining)` in integer
 * minor units — **ceiling guarantees the target is reached** (never
 * underfunded by rounding). All arithmetic is BigInt; no minor unit is lost.
 * A complete goal (`saved >= target`) requires **zero**; an overdue or
 * period-less goal has no meaningful required amount.
 */

/**
 * The number of full contribution periods from `asOfMonth` (exclusive) through
 * `targetMonth` (inclusive). Returns `0` when `asOfMonth >= targetMonth` or
 * either argument is invalid — there are no plannable periods then.
 */
export function monthsRemaining(asOfMonth: Month, targetMonth: Month): number {
  if (asOfMonth >= targetMonth) return 0;
  const [ay, am] = [Number(asOfMonth.slice(0, 4)), Number(asOfMonth.slice(5, 7))];
  const [ty, tm] = [Number(targetMonth.slice(0, 4)), Number(targetMonth.slice(5, 7))];
  return (ty - ay) * 12 + (tm - am);
}

/**
 * The month `n` full periods after `asOfMonth` (`n >= 1`). Pure arithmetic via
 * the budget module's timezone-free month model.
 */
export function monthAfter(asOfMonth: Month, n: number): Month {
  let result: Month = asOfMonth;
  for (let i = 0; i < n; i++) result = nextMonth(result);
  return result;
}

/** The derived progress toward one goal. Money values are exact; see below. */
export interface GoalProgress {
  readonly goalId: string;
  /** The exact target. */
  readonly target: Money;
  /** Exact sum of this goal's signed contributions (may exceed target). */
  readonly saved: Money;
  /** `max(target − saved, 0)` — the amount still required (never negative). */
  readonly remaining: Money;
  /** `max(saved − target, 0)` — the overfunded amount (never negative). */
  readonly overfunded: Money;
  /**
   * Completion percentage in **integer basis points** (10,000 = 100%), rounded
   * down. A zero target defines 10,000 (complete — nothing remains) rather
   * than NaN/Infinity. May exceed 10,000 when overfunded. This is a
   * presentation/query value only; authoritative state is the Money fields.
   */
  readonly completionBps: number;
  /** `saved >= target` (zero target with zero saved is complete). */
  readonly isComplete: boolean;
}

/** The target-date planning state of one goal, relative to `asOfMonth`. */
export interface GoalPlanning {
  /** The target month, when the goal has one. */
  readonly targetMonth?: Month;
  /**
   * Full plannable periods remaining (current month excluded; target month
   * included). `0` when there is no target month, when the deadline is the
   * current or a past month, or when the goal is complete.
   */
  readonly monthsRemaining: number;
  /** True when a target month exists and `asOfMonth >= targetMonth` while the goal is incomplete. */
  readonly isOverdue: boolean;
  /**
   * Exact `ceil(remaining / monthsRemaining)` per full remaining period.
   * `undefined` when no valid planning period exists (no target month, or
   * overdue). Zero for a complete goal. Never negative.
   */
  readonly requiredMonthlyContribution?: Money;
}

/** The full derived query result for one goal. */
export interface GoalResult {
  readonly progress: GoalProgress;
  readonly planning: GoalPlanning;
}

/**
 * Calculate one goal's progress + planning.
 *
 * Contributions for other goal ids are excluded (never leak in); duplicate
 * contribution ids are rejected. `asOfMonth` is the current planning month —
 * the engine never reads a clock itself.
 */
export function calculateGoal(
  goal: Goal,
  contributions: readonly GoalContribution[],
  asOfMonth: Month,
): GoalResult {
  const grouped = groupContributionsByGoal([goal], contributions);
  const mine = grouped.get(goal.id) ?? [];
  return progressFor(goal, mine, asOfMonth);
}

/** Calculate many goals independently from one shared contribution list. */
export function calculateGoals(
  goals: readonly Goal[],
  contributions: readonly GoalContribution[],
  asOfMonth: Month,
): readonly GoalResult[] {
  const grouped = groupContributionsByGoal(goals, contributions);
  return goals.map((goal) => progressFor(goal, grouped.get(goal.id) ?? [], asOfMonth));
}

// --- internals -------------------------------------------------------------

function progressFor(
  goal: Goal,
  mine: readonly GoalContribution[],
  asOfMonth: Month,
): GoalResult {
  const zero = Money.zero(goal.target.currency);
  let saved = zero;
  for (const c of mine) saved = saved.plus(c.amount);
  const over = saved.isGreaterThan(goal.target) ? saved.minus(goal.target) : zero;
  const remaining = saved.isLessThan(goal.target) ? goal.target.minus(saved) : zero;
  const isComplete = saved.isGreaterThanOrEqualTo(goal.target);

  const progress: GoalProgress = {
    goalId: goal.id,
    target: goal.target,
    saved,
    remaining,
    overfunded: over,
    completionBps: completionBps(goal.target, saved),
    isComplete,
  };

  return { progress, planning: planningFor(goal, remaining, isComplete, asOfMonth) };
}

/**
 * Completion in integer basis points, floored: `saved * 10000 / target`.
 * A zero target is **complete by definition** (nothing remains to save), so it
 * yields 10,000 regardless of saved — never NaN or Infinity. Overfunded goals
 * report their true (>100%) ratio.
 */
function completionBps(target: Money, saved: Money): number {
  if (target.isZero()) return 10000;
  const scaled = saved.minorUnits * 10000n;
  const q = scaled / target.minorUnits;
  // BigInt division truncates toward zero; saved is signed (withdrawals can
  // take it below zero), so step down when a negative quotient had a remainder.
  // The target is non-negative, so the divisor's sign never flips this.
  return Number(scaled < 0n && q * target.minorUnits !== scaled ? q - 1n : q);
}

function planningFor(
  goal: Goal,
  remaining: Money,
  isComplete: boolean,
  asOfMonth: Month,
): GoalPlanning {
  const zero = Money.zero(goal.target.currency);
  const targetMonth = goal.targetMonth;
  const base: GoalPlanning = {
    ...(targetMonth !== undefined ? { targetMonth } : {}),
    monthsRemaining: 0,
    isOverdue: false,
  };
  if (targetMonth === undefined) return base;

  if (isComplete) {
    // A completed goal needs no further contribution — periods are moot.
    return { targetMonth, monthsRemaining: 0, isOverdue: false, requiredMonthlyContribution: zero };
  }

  const periods = monthsRemaining(asOfMonth, targetMonth);
  if (periods <= 0) {
    // Deadline is the current or a past month while incomplete: overdue.
    return { targetMonth, monthsRemaining: 0, isOverdue: true };
  }
  // Ceiling division in exact BigInt: guarantees the target is reached, never
  // underfunded by rounding. E.g. remaining 80000, periods 3 → 26667.
  const required = (remaining.minorUnits + BigInt(periods) - 1n) / BigInt(periods);
  return {
    targetMonth,
    monthsRemaining: periods,
    isOverdue: false,
    requiredMonthlyContribution: Money.fromMinorUnits(required, remaining.currency),
  };
}
