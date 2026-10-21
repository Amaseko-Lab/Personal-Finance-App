import { Money } from '../money/money';
import { CurrencyMismatchError } from '../money/errors';
import type { Ledger } from '../ledger/ledger';
import type { BudgetAssignment } from './assignment';
import { compareMonths, nextMonth, previousMonth, type Month } from './month';
import { rolloverCarry, type RolloverPolicy } from './rollover-policy';
import { DuplicateBudgetAssignmentError } from './errors';

/**
 * A derived budget result for a single category and calendar month.
 *
 * This is **calculated query output**, never an authoritative financial record
 * (mirrors the ledger's derived-state rule). Editing an assignment or the ledger
 * simply re-derives different results — there is no stored balance to repair.
 *
 * Equations (exact Money arithmetic):
 *   `available = assigned + carryIn`
 *   `remaining = available − spent`
 *   `overspent = remaining` when `remaining < 0`, else `$0`
 */
export interface CategoryMonthResult {
  readonly categoryId: string;
  readonly month: Month;
  /** The user-assigned allocation for this month ($0 when no assignment exists). */
  readonly assigned: Money;
  /** Rollover carrying into this month from the previous month's remaining. */
  readonly carryIn: Money;
  /** `assigned + carryIn` — what this month had to spend before spending. */
  readonly available: Money;
  /** Ledger-derived signed net spending (charge positive, net refund negative). */
  readonly spent: Money;
  /** Exact `available − spent`; negative means overspent. */
  readonly remaining: Money;
  /** True when `remaining < 0`. */
  readonly isOverspent: boolean;
  /** The exact overspend: `remaining` when overspent, else `$0`. */
  readonly overspent: Money;
  /** The effective rollover policy governing this month (nearest assignment ≤ this month). */
  readonly rollover: RolloverPolicy;
}

/**
 * The pure monthly budgeting engine on top of the Stage 1B ledger.
 *
 * Like `Ledger`, `Budget.from` is the validation boundary (duplicate
 * `(categoryId, month)` and currency integrity are rejected up front), and every
 * query re-derives its result from the immutable assignment set + immutable
 * ledger — no hidden mutable state, no stored balances.
 *
 * ## Rollover / carry semantics
 *
 * For each category, months fold forward in calendar order (deterministic, no
 * timezone). A month's carry-in is derived from the **previous** month's ending
 * `remaining` — never from its own spending (spending never influences starting
 * carry):
 *
 * `carryIn(N) = rolloverCarry(policyOf(N−1), remaining(N−1))`
 *
 * where `policyOf(N−1)` is the rollover policy of the **nearest assignment at or
 * before month N−1** (a month with no assignment inherits the most recent prior
 * policy, per the missing-assignment rule). When no assignment exists at or
 * before N−1, `carryIn(N) = 0` — the earliest known month starts with a carry of
 * zero; historical rollover is never invented.
 */
export class Budget {
  private readonly _byCategory: ReadonlyMap<string, readonly BudgetAssignment[]>;
  private readonly _ledger: Ledger;
  private readonly _currency: string;

  private constructor(assignments: readonly BudgetAssignment[], ledger: Ledger) {
    this._ledger = ledger;
    this._currency = ledger.currency;
    this._byCategory = indexByCategory(assignments);
  }

  /**
   * Validates the assignment set and returns a {@link Budget}.
   *
   * Throws on:
   *   - duplicate `(categoryId, month)` — exactly one authoritative assignment
   *     per category and month (never silently summed or one-of-picked);
   *   - an assignment currency that does not match the ledger currency — the
   *     single-currency MVP never mixes currencies within one calculation.
   */
  static from(assignments: readonly BudgetAssignment[], ledger: Ledger): Budget {
    validateAssignments(assignments, ledger.currency);
    return new Budget(assignments, ledger);
  }

  /** The category ids that have at least one budget assignment. */
  categories(): readonly string[] {
    return [...this._byCategory.keys()];
  }

  /** Derived result for one category and month (full carry chain up to `month`). */
  categoryForMonth(categoryId: string, month: Month): CategoryMonthResult {
    const results = this.computeRange(categoryId, month, month);
    return results[0]!;
  }

  /**
   * Derived results for one category across every month in `[from, to]`
   * (inclusive), earliest first. Requires `from <= to`.
   */
  categoryForMonths(categoryId: string, from: Month, to: Month): CategoryMonthResult[] {
    return this.computeRange(categoryId, from, to);
  }

  /** The carry (rollover) entering `categoryId` in month `month`. */
  carryInto(categoryId: string, month: Month): Money {
    return this.categoryForMonth(categoryId, month).carryIn;
  }

  /**
   * One result per category that is "active" in `month` — every category with an
   * assignment **at or before** `month` (its budget/carry reaches the month),
   * **plus** every category with cleared spending that month (so spending
   * without any assignment is never dropped). Sorted by `categoryId` for
   * determinism.
   */
  monthResults(month: Month): CategoryMonthResult[] {
    const ids = new Set<string>();
    for (const [categoryId, list] of this._byCategory) {
      if (list.some((a) => a.month <= month)) ids.add(categoryId);
    }
    for (const id of this._ledger.categoryIdsSpendingInMonth(month)) ids.add(id);
    return [...ids].sort().map((id) => this.categoryForMonth(id, month));
  }

  /** The effective rollover policy governing `categoryId` in `month`. */
  effectivePolicyFor(categoryId: string, month: Month): RolloverPolicy {
    const nearest = this.nearestAssignmentAtOrBefore(categoryId, month);
    return nearest === undefined ? 'none' : nearest.rollover;
  }

  // --- Internals ------------------------------------------------------------

  /**
   * Walks the month chain for a category from the longest applicable anchor to
   * `to`, returning every month in `[from, to]`. The anchor is chosen so carry
   * can enter `from`:
   *   - if the category's earliest assignment is at or before `from`, the chain
   *     starts there (carry propagates into `from` in full);
   *   - otherwise it starts at `from`, where the first month carries zero (no
   *     historical rollover is invented before the earliest known state).
   */
  private computeRange(
    categoryId: string,
    from: Month,
    to: Month,
  ): CategoryMonthResult[] {
    const earliest = this.earliestAssignmentMonth(categoryId);
    const anchor = earliest !== undefined && earliest <= from ? earliest : from;

    const results: CategoryMonthResult[] = [];
    let previousRemaining: Money | null = null;
    let cur = anchor;
    while (cur <= to) {
      const assigned =
        this.assignmentExact(categoryId, cur)?.assigned ?? Money.zero(this._currency);
      let carryIn: Money;
      if (previousRemaining === null) {
        carryIn = Money.zero(this._currency); // anchor month: no prior carry
      } else {
        const prev = previousMonth(cur);
        const policy = this.nearestAssignmentAtOrBefore(categoryId, prev);
        carryIn =
          policy === undefined
            ? Money.zero(this._currency)
            : rolloverCarry(policy.rollover, previousRemaining);
      }
      const available = assigned.plus(carryIn);
      const spent = this._ledger.categoryNetSpendingForMonth(cur).get(categoryId) ?? Money.zero(this._currency);
      const remaining = available.minus(spent);
      const isOverspent = remaining.isNegative();

      if (cur >= from) {
        results.push({
          categoryId,
          month: cur,
          assigned,
          carryIn,
          available,
          spent,
          remaining,
          isOverspent,
          overspent: isOverspent ? remaining : Money.zero(this._currency),
          rollover: this.effectivePolicyFor(categoryId, cur),
        });
      }
      previousRemaining = remaining;
      cur = nextMonth(cur);
    }
    return results;
  }

  private earliestAssignmentMonth(categoryId: string): Month | undefined {
    return this._byCategory.get(categoryId)?.[0]?.month;
  }

  /** The assignment for exactly month `m`, if any. */
  private assignmentExact(categoryId: string, m: Month): BudgetAssignment | undefined {
    const list = this._byCategory.get(categoryId);
    if (list === undefined) return undefined;
    for (const a of list) {
      if (a.month === m) return a;
    }
    return undefined;
  }

  /** The last assignment at or before `m`, if any (list is sorted ascending by month). */
  private nearestAssignmentAtOrBefore(categoryId: string, m: Month): BudgetAssignment | undefined {
    const list = this._byCategory.get(categoryId);
    if (list === undefined) return undefined;
    for (let i = list.length - 1; i >= 0; i--) {
      const a = list[i]!;
      if (a.month <= m) return a;
    }
    return undefined;
  }
}

function indexByCategory(
  assignments: readonly BudgetAssignment[],
): ReadonlyMap<string, readonly BudgetAssignment[]> {
  const byCategory = new Map<string, BudgetAssignment[]>();
  for (const a of assignments) {
    const list = byCategory.get(a.categoryId) ?? [];
    list.push(a);
    byCategory.set(a.categoryId, list);
  }
  for (const list of byCategory.values()) {
    list.sort((x, y) => compareMonths(x.month, y.month));
  }
  return byCategory;
}

function validateAssignments(assignments: readonly BudgetAssignment[], currency: string): void {
  const seen = new Set<string>();
  for (const a of assignments) {
    const key = `${a.categoryId}\u0000${a.month}`;
    if (seen.has(key)) {
      throw new DuplicateBudgetAssignmentError(a.categoryId, a.month);
    }
    seen.add(key);
    if (a.assigned.currency !== currency) {
      throw new CurrencyMismatchError(a.assigned.currency, currency);
    }
  }
}
