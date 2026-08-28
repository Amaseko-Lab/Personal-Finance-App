import { Money } from '../money/money';
import { InvalidRolloverPolicyError } from './errors';

/**
 * Rollover policies — how a month's ending `remaining` balance becomes the next
 * month's carry-in. This is the single, deterministic place rollover is decided.
 *
 * For a category whose month ends with `remaining = available − spent`:
 *
 * | Policy          | Carry into next month                        |
 * |-----------------|---------------------------------------------|
 * | `none`          | always `$0` — each month starts fresh       |
 * | `surplus_only`  | `max(remaining, 0)` — surplus rolls, overspend does not |
 * | `full`          | the exact `remaining` — surplus and overspend both roll |
 *
 * The policy on **this** month determines what leaves it and enters the next.
 */
export type RolloverPolicy = 'none' | 'surplus_only' | 'full';

export const ROLLOVER_POLICIES: readonly RolloverPolicy[] = [
  'none',
  'surplus_only',
  'full',
];

/** Returns the policy if it is one of the three, else throws {@link InvalidRolloverPolicyError}. */
export function assertRolloverPolicy(policy: string): RolloverPolicy {
  if (!ROLLOVER_POLICIES.includes(policy as RolloverPolicy)) {
    throw new InvalidRolloverPolicyError(`invalid rollover policy '${policy}'`);
  }
  return policy as RolloverPolicy;
}

/**
 * The carry that a previous month's ending `remaining` balance produces under
 * `policy`. Deterministic and exact — never clamps except where the policy
 * requires it (`none` always, `surplus_only` only for a negative remaining).
 *
 * The result always carries the same currency as `remaining`.
 */
export function rolloverCarry(policy: RolloverPolicy, remaining: Money): Money {
  switch (policy) {
    case 'none':
      return Money.zero(remaining.currency);
    case 'surplus_only':
      return remaining.isNegative() ? Money.zero(remaining.currency) : remaining;
    case 'full':
      // exact remaining — surplus and overspend both carry
      return remaining;
  }
}

/**
 * True when an overspent ending balance may carry into the next month under
 * `policy` (`full` only). Used to lock the overspend-infects-next-month rule.
 */
export function policyCarriesDeficit(policy: RolloverPolicy): boolean {
  return policy === 'full';
}