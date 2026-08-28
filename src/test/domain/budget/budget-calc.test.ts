import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { Ledger } from '../../../domain/ledger/ledger';
import { createAccount } from '../../../domain/ledger/account';
import { createTransaction } from '../../../domain/ledger/transaction';
import { Budget } from '../../../domain/budget/budget';
import { createBudgetAssignment } from '../../../domain/budget/assignment';
import { month } from '../../../domain/budget/month';

const money = (s: string) => Money.fromDecimalString(s);

const checking = createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' });

function expense(id: string, date: string, amount: string, categoryId: string) {
  return createTransaction({
    id,
    accountId: 'acc-checking',
    date,
    amount: money(amount),
    kind: 'expense',
    categoryId,
  });
}

function ledgerOf(...txs: ReturnType<typeof expense>[]): Ledger {
  return Ledger.from([checking], txs);
}

function asg(
  categoryId: string,
  m: string,
  assigned: string,
  rollover: 'none' | 'surplus_only' | 'full',
) {
  return createBudgetAssignment({ categoryId, month: m, assigned: money(assigned), rollover });
}

/**
 * Core equations (§6 / §24): available = assigned + carryIn; remaining = available − spent.
 */
describe('Budget — core calculation equations', () => {
  it('computes assigned, carryIn, available, spent, remaining with no rollover', () => {
    const ledger = ledgerOf(expense('t1', '2026-01-15', '-400.00', 'groceries'));
    const budget = Budget.from([asg('groceries', '2026-01', '500.00', 'none')], ledger);

    const r = budget.categoryForMonth('groceries', month('2026-01'));
    expect(r.assigned.minorUnits).toBe(50000n); // $500
    expect(r.carryIn.isZero()).toBe(true);
    expect(r.available.minorUnits).toBe(50000n); // assigned + carryIn
    expect(r.spent.minorUnits).toBe(40000n); // $400 (magnitude of a −$400 ledger expense)
    expect(r.remaining.minorUnits).toBe(10000n); // $100
    expect(r.isOverspent).toBe(false);
    expect(r.overspent.isZero()).toBe(true);
  });

  it('overspending is an exact negative remaining, never clamped (§12)', () => {
    const ledger = ledgerOf(expense('t1', '2026-01-20', '-350.00', 'groceries'));
    const b = Budget.from([asg('groceries', '2026-01', '300.00', 'none')], ledger);
    const r = b.categoryForMonth('groceries', month('2026-01'));
    expect(r.available.minorUnits).toBe(30000n);
    expect(r.spent.minorUnits).toBe(35000n);
    expect(r.remaining.minorUnits).toBe(-5000n); // –$50, kept exact
    expect(r.isOverspent).toBe(true);
    expect(r.overspent.minorUnits).toBe(-5000n);
  });

  it('invariants #7 and #8 hold exactly', () => {
    const ledger = ledgerOf(expense('t1', '2026-03-10', '-40.00', 'fun'));
    const b = Budget.from([asg('fun', '2026-03', '70.00', 'full')], ledger);
    const r = b.categoryForMonth('fun', month('2026-03'));
    expect(r.available.equals(r.assigned.plus(r.carryIn))).toBe(true);
    expect(r.remaining.equals(r.available.minus(r.spent))).toBe(true);
  });
});

/**
 * Rollover across multiple months (§16). January spends less than assigned
 * (+100 remaining); February overspends (–50 remaining); March is assigned only.
 */
describe('multi-month rollover (§16)', () => {
  const ledger = ledgerOf(
    expense('c', '2026-01-10', '-400.00', 'groceries'),
    expense('d', '2026-02-20', '-650.00', 'groceries'),
  );

  it('full: carries +100 into Feb then –50 into March', () => {
    const b = Budget.from(
      [
        asg('groceries', '2026-01', '500.00', 'full'),
        asg('groceries', '2026-02', '500.00', 'full'),
        asg('groceries', '2026-03', '500.00', 'full'),
      ],
      ledger,
    );
    expect(b.carryInto('groceries', month('2026-01')).isZero()).toBe(true);
    expect(b.carryInto('groceries', month('2026-02')).minorUnits).toBe(10000n); // +100
    expect(b.carryInto('groceries', month('2026-03')).minorUnits).toBe(-5000n); // –50
  });

  it('surplus_only: +100 into Feb, then clamped to 0 for March', () => {
    const b = Budget.from(
      [
        asg('groceries', '2026-01', '500.00', 'surplus_only'),
        asg('groceries', '2026-02', '500.00', 'surplus_only'),
        asg('groceries', '2026-03', '500.00', 'surplus_only'),
      ],
      ledger,
    );
    expect(b.carryInto('groceries', month('2026-01')).isZero()).toBe(true);
    expect(b.carryInto('groceries', month('2026-02')).minorUnits).toBe(10000n);
    expect(b.carryInto('groceries', month('2026-03')).isZero()).toBe(true); // 0, not –50
  });

  it('none: neither January surplus nor February deficit propagates', () => {
    const b = Budget.from(
      [
        asg('groceries', '2026-01', '500.00', 'none'),
        asg('groceries', '2026-02', '500.00', 'none'),
        asg('groceries', '2026-03', '500.00', 'none'),
      ],
      ledger,
    );
    expect(b.carryInto('groceries', month('2026-01')).isZero()).toBe(true);
    expect(b.carryInto('groceries', month('2026-02')).isZero()).toBe(true);
    expect(b.carryInto('groceries', month('2026-03')).isZero()).toBe(true);
  });

  it('categoryForMonths returns the full deterministic chain', () => {
    const b = Budget.from(
      [
        asg('groceries', '2026-01', '500.00', 'full'),
        asg('groceries', '2026-02', '500.00', 'full'),
        asg('groceries', '2026-03', '500.00', 'full'),
      ],
      ledger,
    );
    const seq = b.categoryForMonths('groceries', month('2026-01'), month('2026-03'));
    expect(seq.map((r) => r.month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(seq[0]!.remaining.minorUnits).toBe(10000n);
    expect(seq[1]!.carryIn.minorUnits).toBe(10000n);
    expect(seq[1]!.remaining.minorUnits).toBe(-5000n);
    expect(seq[2]!.carryIn.minorUnits).toBe(-5000n);
  });

  it('determinism (§25): same inputs produce identical outputs', () => {
    const build = () =>
      Budget.from(
        [
          asg('groceries', '2026-01', '500.00', 'full'),
          asg('groceries', '2026-02', '500.00', 'full'),
          asg('groceries', '2026-03', '500.00', 'full'),
        ],
        ledger,
      );
    const remaining1 = build().categoryForMonths('groceries', month('2026-01'), month('2026-03')).map((r) => r.remaining.minorUnits);
    const remaining2 = build().categoryForMonths('groceries', month('2026-01'), month('2026-03')).map((r) => r.remaining.minorUnits);
    expect(remaining1).toEqual(remaining2);
  });
});

/**
 * Missing monthly assignments (§10, §11).
 */
describe('missing assignments (§10, §11)', () => {
  it('rollover does not terminate when the next month has no assignment', () => {
    const ledger = ledgerOf(expense('t1', '2026-01-10', '-400.00', 'groceries'));
    // January full $500; February has NO assignment.
    const b = Budget.from([asg('groceries', '2026-01', '500.00', 'full')], ledger);
    const feb = b.categoryForMonth('groceries', month('2026-02'));
    expect(feb.assigned.isZero()).toBe(true); // assigned $0
    expect(feb.carryIn.minorUnits).toBe(10000n); // +$100 rolls in
    expect(feb.available.minorUnits).toBe(10000n); // $100 available
    expect(feb.remaining.minorUnits).toBe(10000n); // nothing spent in Feb
  });

  it('a month before the first known assignment starts with carry zero (no invented history)', () => {
    const b = Budget.from([asg('groceries', '2026-03', '500.00', 'full')], ledgerOf());
    const jan = b.categoryForMonth('groceries', month('2026-01'));
    expect(jan.carryIn.isZero()).toBe(true);
    expect(jan.assigned.isZero()).toBe(true);
    expect(jan.available.isZero()).toBe(true);
    const mar = b.categoryForMonth('groceries', month('2026-03'));
    expect(mar.carryIn.isZero()).toBe(true);
    expect(mar.assigned.minorUnits).toBe(50000n);
  });

  it('a category with zero assignments reports available=spent and an overspend', () => {
    const ledger = ledgerOf(expense('t1', '2026-04-05', '-80.00', 'groceries'));
    const b = Budget.from([], ledger);
    const r = b.categoryForMonth('groceries', month('2026-04'));
    expect(r.available.isZero()).toBe(true);
    expect(r.spent.minorUnits).toBe(8000n);
    expect(r.remaining.minorUnits).toBe(-8000n);
    expect(r.isOverspent).toBe(true);
    expect(b.categories()).toEqual([]);
  });
});

/**
 * Policy changes between months (§9): the policy attached to the PREVIOUS
 * month's assignment determines what leaves that month and enters the next.
 */
describe('policy changes (§9)', () => {
  it('a later policy change does not rewrite the earlier month (January full → February none)', () => {
    const b = Budget.from(
      [
        asg('groceries', '2026-01', '500.00', 'full'),
        asg('groceries', '2026-02', '50.00', 'none'),
      ],
      ledgerOf(expense('t1', '2026-01-25', '-600.00', 'groceries')),
    );

    // January (full) ends –$100; that exact –$100 leaves January and enters
    // February regardless of February's policy.
    expect(b.categoryForMonth('groceries', month('2026-01')).remaining.minorUnits).toBe(-10000n);
    expect(b.carryInto('groceries', month('2026-02')).minorUnits).toBe(-10000n);
    // February's *none* policy governs what leaves February for March → zero.
    expect(b.carryInto('groceries', month('2026-03')).isZero()).toBe(true);
  });
});

/**
 * The per-month rollup query: budgets for "all active categories" in a month
 * (§14 "calculate category budgets for a month").
 */
describe('monthResults — budgets for a whole month', () => {
  it('includes only categories active in the requested month', () => {
    const ledger = ledgerOf(expense('t1', '2026-01-10', '-100.00', 'groceries'));
    const b = Budget.from(
      [
        asg('groceries', '2026-01', '500.00', 'none'),
        asg('dining', '2026-02', '300.00', 'none'), // not active in January
      ],
      ledger,
    );
    const jan = b.monthResults(month('2026-01'));
    const ids = jan.map((r) => r.categoryId).sort();
    // groceries is active (assigned + spending); dining is budgeted only in
    // February, so it must not appear in January.
    expect(jan).toHaveLength(1);
    expect(ids).toEqual(['groceries']);
    expect(jan[0]!.spent.minorUnits).toBe(10000n);
  });

  it('surfaces a category that has spending but no assignment in that month', () => {
    const ledger = ledgerOf(expense('t1', '2026-03-01', '-25.00', 'coffee'));
    const b = Budget.from([], ledger);
    const mar = b.monthResults(month('2026-03'));
    const ids = mar.map((r) => r.categoryId);
    expect(ids).toContain('coffee');
    const coffee = mar.find((r) => r.categoryId === 'coffee')!;
    expect(coffee.spent.minorUnits).toBe(2500n);
    expect(coffee.available.isZero()).toBe(true);
    expect(coffee.isOverspent).toBe(true);
  });

  it('is deterministic (same inputs → same ordered results)', () => {
    const a1 = monthResultsBuilder();
    const a2 = monthResultsBuilder();
    const norm = (r: CategoryResult[]) => r.map((x) => `${x.categoryId}:${x.remaining.minorUnits}`);
    expect(norm(a1)).toEqual(norm(a2));
  });
});

// --- thin local aliases so the test above reads cleanly -------------------------

type CategoryResult = ReturnType<Budget['categoryForMonth']>;

function monthResultsBuilder() {
  const ledger = ledgerOf(
    expense('t1', '2026-01-02', '-20.00', 'b'),
    expense('t2', '2026-01-03', '-30.00', 'a'),
  );
  const b = Budget.from(
    [asg('a', '2026-01', '100.00', 'none'), asg('b', '2026-01', '100.00', 'none')],
    ledger,
  );
  return b.monthResults(month('2026-01'));
}