import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { CurrencyMismatchError, InvalidMoneyError } from '../../../domain/money/errors';

const USD = 'USD';
const EUR = 'EUR';

describe('Money — construction', () => {
  it('zero origin', () => {
    expect(Money.zero(USD).minorUnits).toBe(0n);
  });

  it('from integer minor units — positive', () => {
    expect(Money.fromMinorUnits(1099n, USD).minorUnits).toBe(1099n);
  });

  it('from integer minor units — negative', () => {
    expect(Money.fromMinorUnits(-50n, USD).minorUnits).toBe(-50n);
  });

  it('from an exact safe-integer number of minor units', () => {
    expect(Money.fromMinorUnits(1099, USD).minorUnits).toBe(1099n);
  });

  it('rejects a fractional number of minor units', () => {
    expect(() => Money.fromMinorUnits(10.99, USD)).toThrow(InvalidMoneyError);
  });

  it('from decimal string', () => {
    expect(Money.fromDecimalString('10.99', USD).minorUnits).toBe(1099n);
    expect(Money.fromDecimalString('-10.50', USD).minorUnits).toBe(-1050n);
  });

  it('from decimal string does not silently round extra precision', () => {
    expect(() => Money.fromDecimalString('10.999', USD)).toThrow(InvalidMoneyError);
  });

  it('rejects an invalid currency code', () => {
    expect(() => Money.fromMinorUnits(1n, 'usd')).toThrow(InvalidMoneyError);
    expect(() => Money.fromMinorUnits(1n, 'US')).toThrow(InvalidMoneyError);
    expect(() => Money.fromMinorUnits(1n, 'USD1')).toThrow(InvalidMoneyError);
    expect(() => Money.fromMinorUnits(1n, '')).toThrow(InvalidMoneyError);
  });

  it('retains the currency code', () => {
    expect(Money.fromMinorUnits(1n, 'USD').currency).toBe('USD');
  });

  it('does not accept non-integer bigint representation (impossible) — same value round-trips', () => {
    // bigint is inherently integral; a large >2^53 value is preserved exactly.
    const huge = Money.fromMinorUnits(900719925474099300n, USD);
    expect(huge.minorUnits).toBe(900719925474099300n);
  });
});

describe('Money — sign checks', () => {
  it('isZero only for zero', () => {
    expect(Money.zero(USD).isZero()).toBe(true);
    expect(Money.fromMinorUnits(1n, USD).isZero()).toBe(false);
    expect(Money.fromMinorUnits(-1n, USD).isZero()).toBe(false);
  });

  it('isPositive / isNegative', () => {
    expect(Money.fromMinorUnits(5n, USD).isPositive()).toBe(true);
    expect(Money.fromMinorUnits(5n, USD).isNegative()).toBe(false);
    expect(Money.fromMinorUnits(-5n, USD).isPositive()).toBe(false);
    expect(Money.fromMinorUnits(-5n, USD).isNegative()).toBe(true);
    expect(Money.zero(USD).isPositive()).toBe(false);
    expect(Money.zero(USD).isNegative()).toBe(false);
  });

  it('sign returns -1 | 0 | 1', () => {
    expect(Money.fromMinorUnits(5n, USD).sign()).toBe(1);
    expect(Money.fromMinorUnits(-5n, USD).sign()).toBe(-1);
    expect(Money.zero(USD).sign()).toBe(0);
  });
});

describe('Money — equality and comparison', () => {
  it('equal values are equal', () => {
    expect(Money.fromMinorUnits(100n, USD).equals(Money.fromDecimalString('1.00', USD))).toBe(true);
  });

  it('different magnitudes are not equal', () => {
    expect(Money.fromMinorUnits(100n, USD).equals(Money.fromMinorUnits(101n, USD))).toBe(false);
  });

  it('different currencies are not equal (even at same magnitude)', () => {
    expect(Money.fromMinorUnits(100n, USD).equals(Money.fromMinorUnits(100n, EUR))).toBe(false);
  });

  it('compareTo orders magnitudes', () => {
    expect(Money.fromMinorUnits(5n, USD).compareTo(Money.fromMinorUnits(3n, USD))).toBe(1);
    expect(Money.fromMinorUnits(3n, USD).compareTo(Money.fromMinorUnits(5n, USD))).toBe(-1);
    expect(Money.fromMinorUnits(5n, USD).compareTo(Money.fromMinorUnits(5n, USD))).toBe(0);
  });

  it('negative values order below zero and below positive', () => {
    expect(Money.fromMinorUnits(-1n, USD).compareTo(Money.zero(USD))).toBe(-1);
    expect(Money.fromMinorUnits(-10n, USD).compareTo(Money.fromMinorUnits(-1n, USD))).toBe(-1);
    expect(Money.fromMinorUnits(-1n, USD).compareTo(Money.zero(USD))).toBe(-1);
    expect(Money.zero(USD).compareTo(Money.fromMinorUnits(-1n, USD))).toBe(1);
    expect(Money.fromMinorUnits(1n, USD).compareTo(Money.fromMinorUnits(-1n, USD))).toBe(1);
  });

  it('comparison across currencies throws', () => {
    expect(() =>
      Money.fromMinorUnits(1n, USD).compareTo(Money.fromMinorUnits(1n, EUR)),
    ).toThrow(CurrencyMismatchError);
  });

  it('relational helpers are consistent', () => {
    const a = Money.fromMinorUnits(5n, USD);
    const b = Money.fromMinorUnits(3n, USD);
    expect(a.isGreaterThan(b)).toBe(true);
    expect(b.isLessThan(a)).toBe(true);
    expect(a.isGreaterThanOrEqualTo(a)).toBe(true);
    expect(b.isLessThanOrEqualTo(b)).toBe(true);
  });
});

describe('Money — arithmetic', () => {
  it('addition preserves exact minor units', () => {
    const sum = Money.fromMinorUnits(10n, USD).plus(Money.fromMinorUnits(7n, USD));
    expect(sum.minorUnits).toBe(17n);
  });

  it('addition across positive and negative', () => {
    expect(Money.fromMinorUnits(10n, USD).plus(Money.fromMinorUnits(-7n, USD)).minorUnits).toBe(3n);
    expect(Money.fromMinorUnits(-10n, USD).plus(Money.fromMinorUnits(7n, USD)).minorUnits).toBe(-3n);
  });

  it('subtraction preserves exact minor units', () => {
    expect(Money.fromMinorUnits(10n, USD).minus(Money.fromMinorUnits(7n, USD)).minorUnits).toBe(3n);
    expect(Money.fromMinorUnits(-4n, USD).minus(Money.fromMinorUnits(-6n, USD)).minorUnits).toBe(2n);
  });

  it('zero identity for addition and subtraction', () => {
    const a = Money.fromMinorUnits(42n, USD);
    expect(a.plus(Money.zero(USD)).minorUnits).toBe(42n);
    expect(a.minus(Money.zero(USD)).minorUnits).toBe(42n);
  });

  it('negation flips the sign', () => {
    expect(Money.fromMinorUnits(5n, USD).negated().minorUnits).toBe(-5n);
    expect(Money.fromMinorUnits(-5n, USD).negated().minorUnits).toBe(5n);
    expect(Money.zero(USD).negated().minorUnits).toBe(0n);
  });

  it('absolute value drops the sign', () => {
    expect(Money.fromMinorUnits(5n, USD).abs().minorUnits).toBe(5n);
    expect(Money.fromMinorUnits(-5n, USD).abs().minorUnits).toBe(5n);
    expect(Money.zero(USD).abs().minorUnits).toBe(0n);
  });

  it('arithmetic across currencies throws', () => {
    expect(() =>
      Money.fromMinorUnits(1n, USD).plus(Money.fromMinorUnits(1n, EUR)),
    ).toThrow(CurrencyMismatchError);
    expect(() =>
      Money.fromMinorUnits(1n, USD).minus(Money.fromMinorUnits(1n, EUR)),
    ).toThrow(CurrencyMismatchError);
  });

  it('operations do not mutate their operands (immutability)', () => {
    const a = Money.fromMinorUnits(10n, USD);
    const b = Money.fromMinorUnits(7n, USD);
    a.plus(b);
    a.minus(b);
    a.negated();
    expect(a.minorUnits).toBe(10n);
    expect(b.minorUnits).toBe(7n);
  });
});

describe('Money — arithmetic identities (property-style)', () => {
  const SAMPLES = [-1000n, -3n, -1n, 0n, 1n, 3n, 7n, 42n, 1099n, 2500n];

  it('add then subtract returns the original (a + b - b === a)', () => {
    for (const a of SAMPLES) {
      for (const b of SAMPLES) {
        const result = Money.fromMinorUnits(a, USD)
          .plus(Money.fromMinorUnits(b, USD))
          .minus(Money.fromMinorUnits(b, USD));
        expect(result.minorUnits).toBe(a);
      }
    }
  });

  it('negation is an involution (neg(neg(a)) === a)', () => {
    for (const a of SAMPLES) {
      expect(Money.fromMinorUnits(a, USD).negated().negated().minorUnits).toBe(a);
    }
  });

  it('abs(a) >= 0 and abs(a) === a or -a', () => {
    for (const a of SAMPLES) {
      const abs = Money.fromMinorUnits(a, USD).abs();
      expect(abs.minorUnits).toBe(a < 0n ? -a : a);
    }
  });

  it('compareTo is antisymmetric', () => {
    for (const a of SAMPLES) {
      for (const b of SAMPLES) {
        const ma = Money.fromMinorUnits(a, USD);
        const mb = Money.fromMinorUnits(b, USD);
        // compareTo(mb) + compareTo(ma) === 0 for every pair (sum avoids the -0 trap).
        expect(ma.compareTo(mb) + mb.compareTo(ma)).toBe(0);
      }
    }
  });
});