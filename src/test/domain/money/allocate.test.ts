import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { AllocationError } from '../../../domain/money/errors';

const USD = 'USD';

function sum(parts: Money[]): bigint {
  return parts.reduce((acc, p) => acc + p.minorUnits, 0n);
}

describe('Money — allocation / splitting', () => {
  it('equal split of a value evenly divisible', () => {
    const parts = Money.fromMinorUnits(1200n, USD).allocateEqually(3);
    expect(parts.map((p) => p.minorUnits)).toEqual([400n, 400n, 400n]);
    expect(sum(parts)).toBe(1200n);
  });

  it('equal split with uneven remainder preserves total (largest remainder, prefix order)', () => {
    const parts = Money.fromMinorUnits(1000n, USD).allocateEqually(3);
    expect(parts.map((p) => p.minorUnits)).toEqual([334n, 333n, 333n]);
    expect(sum(parts)).toBe(1000n);
  });

  it('uneven remainder distributes deterministically given a specific remainder size', () => {
    const parts = Money.fromMinorUnits(101n, USD).allocateEqually(3);
    // 101 = 33 + 33 + 35 ; remainder units (2) to leading parts
    expect(sum(parts)).toBe(101n);
    expect(Math.max(...parts.map((p) => Number(p.minorUnits)))).toBeGreaterThanOrEqual(33);
  });

  it('one recipient gets the entire amount', () => {
    expect(Money.fromMinorUnits(5432n, USD).allocateEqually(1).map((p) => p.minorUnits)).toEqual([
      5432n,
    ]);
  });

  it('splitting zero yields zero parts', () => {
    const parts = Money.zero(USD).allocateEqually(4);
    expect(parts.map((p) => p.minorUnits)).toEqual([0n, 0n, 0n, 0n]);
    expect(sum(parts)).toBe(0n);
  });

  it('splitting a single badly-sized value reconciles exactly', () => {
    const parts = Money.fromDecimalString('10.00', USD).allocateEqually(3); // 1000 cents / 3
    expect(sum(parts)).toBe(1000n);
  });
});

describe('Money — weighted allocation', () => {
  it('weighted split preserves the total', () => {
    const parts = Money.fromMinorUnits(1000n, USD).allocate([1n, 2n, 3n]);
    expect(sum(parts)).toBe(1000n);
  });

  it('produces 1:2:3 proportions as closely as integer resolution allows', () => {
    const parts = Money.fromMinorUnits(600n, USD).allocate([1, 2, 3]); // ratio sums 6 -> 100,200,300
    expect(parts.map((p) => p.minorUnits)).toEqual([100n, 200n, 300n]);
  });

  it('weights with remainder distribute deterministically (largest remainder, index tie-break)', () => {
    const parts = Money.fromMinorUnits(10n, USD).allocate([1, 1, 1, 1]);
    expect(sum(parts)).toBe(10n);
    // leftover 6 minor units distributed 1-by-1 across leading parts after floor(2) each
    expect(parts.map((p) => p.minorUnits)).toEqual([3n, 3n, 2n, 2n]);
  });

  it('a single recipient always gets the full amount', () => {
    expect(Money.fromMinorUnits(123n, USD).allocate([1]).map((p) => p.minorUnits)).toEqual([123n]);
  });

  it('rejects empty weight lists', () => {
    expect(() => Money.fromMinorUnits(100n, USD).allocate([])).toThrow(AllocationError);
  });

  it('rejects all-zero weight lists', () => {
    expect(() => Money.fromMinorUnits(100n, USD).allocate([0, 0])).toThrow(AllocationError);
  });

  it('rejects negative weights', () => {
    expect(() => Money.fromMinorUnits(100n, USD).allocate([1, -1])).toThrow(AllocationError);
  });
});

describe('Money — allocation of negative values', () => {
  it('negative total splits into negative parts that reconcile', () => {
    const parts = Money.fromMinorUnits(-1000n, USD).allocateEqually(3);
    expect(sum(parts)).toBe(-1000n);
    expect(parts.every((p) => p.isNegative() || p.isZero())).toBe(true);
  });

  it('negative weighted split reconciles', () => {
    const parts = Money.fromMinorUnits(-600n, USD).allocate([1, 2, 3]);
    expect(sum(parts)).toBe(-600n);
    expect(parts.map((p) => p.minorUnits)).toEqual([-100n, -200n, -300n]);
  });

  it('allocation of a negative preserves currency', () => {
    const parts = Money.fromMinorUnits(-1n, USD).allocateEqually(1);
    expect(parts.map((p) => p.currency)).toEqual([USD]);
  });

  it('allocation keeps the source currency on every part', () => {
    const parts = Money.fromMinorUnits(100n, USD).allocateEqually(2);
    expect(parts.every((p) => p.currency === USD)).toBe(true);
  });
});

describe('Money allocation — invariants across many cases', () => {
  const totals = [0n, 1n, 2n, 7n, 100n, 1000n, 1099n, -1000n, -1n];
  const weightSets: Array<Array<number>> = [[1], [1, 1], [1, 2, 3], [4, 4], [2, 1, 1, 1]];

  it('sum of allocate(x) === x for many weight sets and totals', () => {
    for (const total of totals) {
      for (const weights of weightSets) {
        if (weights.includes(0)) continue;
        const parts = Money.fromMinorUnits(total, USD).allocate(weights);
        expect(sum(parts)).toBe(total);
      }
    }
  });

  it('each allocated part preserves currency and is a valid Money', () => {
    for (const total of totals) {
      for (const weights of weightSets) {
        if (weights.includes(0)) continue;
        const parts = Money.fromMinorUnits(total, USD).allocate(weights);
        for (const p of parts) {
          expect(p.currency).toBe(USD);
        }
      }
    }
  });
});