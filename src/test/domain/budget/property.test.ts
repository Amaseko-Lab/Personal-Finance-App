import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Budget } from '../../../domain/budget/budget';
import { createBudgetAssignment } from '../../../domain/budget/assignment';
import { month, nextMonth, type Month } from '../../../domain/budget/month';

const money = (s: string) => Money.fromDecimalString(s);
const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });

const CHAIN_LEN = 6; // Jan–Jun

const asg = (
  categoryId: string,
  m: string,
  assigned: string,
  rollover: 'none' | 'surplus_only' | 'full',
) => createBudgetAssignment({ categoryId, month: m, assigned: money(assigned), rollover });

/** The i-th month starting from Jan 2026 (i=0 → 2026-01). */
function at(i: number): Month {
  let m = month('2026-01');
  for (let k = 0; k < i; k++) m = nextMonth(m);
  return m;
}

/** A full calendar date (`YYYY-MM-15`) for the i-th month, for ledger transactions. */
function atDate(i: number): string {
  return `${at(i)}-15`;
}

/** Builds a budget for category `cat` across 6 months with the given spends. */
function build(policy: 'none' | 'surplus_only' | 'full', spends: readonly number[]): Budget {
  const txs = spends.map((amount, i) =>
    createTransaction({
      id: `t${i}`,
      accountId: 'acc-checking',
      date: atDate(i),
      amount: money(`-${amount}`),
      kind: 'expense',
      categoryId: 'cat',
    }),
  );
  const ledger = Ledger.from([checking], txs);
  const assignments = spends.map((_, i) => asg('cat', at(i), '500.00', policy));
  return Budget.from(assignments, ledger);
}

/**
 * §25 property-style tests, using representative loops (no property-testing
 * library — none was justified). Each holds over every month of a chain.
 */
describe('budget property-style invariants (§25)', () => {
  it('none: carry into every month is exactly zero', () => {
    const b = build('none', [400, 650, 300, 500, 200, 900]);
    for (let i = 0; i < CHAIN_LEN; i++) {
      expect(b.categoryForMonth('cat', at(i)).carryIn.isZero()).toBe(true);
    }
  });

  it('surplus_only: carry into every month is never negative', () => {
    const b = build('surplus_only', [400, 650, 300, 500, 200, 900]);
    for (let i = 0; i < CHAIN_LEN; i++) {
      expect(b.categoryForMonth('cat', at(i)).carryIn.isNegative()).toBe(false);
    }
  });

  it('full: carry into a month equals the exact previous remaining', () => {
    const b = build('full', [400, 650, 300, 500, 200, 900]);
    const results = b.categoryForMonths('cat', at(0), at(CHAIN_LEN - 1));
    for (let i = 1; i < results.length; i++) {
      expect(results[i]!.carryIn.equals(results[i - 1]!.remaining)).toBe(true);
    }
  });

  it('available = assigned + carryIn and remaining = available − spent hold for every result', () => {
    for (const policy of ['none', 'surplus_only', 'full'] as const) {
      const b = build(policy, [120, 340, 560, 780, 990, 10]);
      const results = b.categoryForMonths('cat', at(0), at(CHAIN_LEN - 1));
      expect(results).toHaveLength(CHAIN_LEN);
      for (const r of results) {
        expect(r.available.equals(r.assigned.plus(r.carryIn))).toBe(true);
        expect(r.remaining.equals(r.available.minus(r.spent))).toBe(true);
      }
    }
  });

  it('recalculating identical inputs yields byte-identical outputs for every policy', () => {
    const spends = [250, 100, 900, 0, 430, 60];
    for (const policy of ['none', 'surplus_only', 'full'] as const) {
      const a = build(policy, spends);
      const b = build(policy, spends);
      const snap = (b: Budget) =>
        b.categoryForMonths('cat', at(0), at(CHAIN_LEN - 1)).map((r) => [
          r.assigned.minorUnits,
          r.carryIn.minorUnits,
          r.spent.minorUnits,
          r.remaining.minorUnits,
        ]);
      expect(snap(a)).toEqual(snap(b));
    }
  });
});