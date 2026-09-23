import { Money } from './money';
import { CurrencyMismatchError, InvalidMoneyError } from './errors';

/**
 * Exact ratio and average helpers for derived analytics (roadmap Stage 14).
 *
 * Reports need a few non-additive figures — a savings rate, a share of a
 * total, an average per month. They are computed here in BigInt with one
 * documented rounding step (half away from zero), never with floating point,
 * so the same facts always produce the same figure. They are **derived
 * presentation values**: nothing computed here is ever written to the ledger.
 */

/** Integer division rounded half away from zero. `denominator` must be non-zero. */
export function divideRoundHalfAway(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new InvalidMoneyError('division by zero');
  const negative = (numerator < 0n) !== (denominator < 0n);
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const quotient = (n * 2n + d) / (d * 2n);
  return negative ? -quotient : quotient;
}

/**
 * `part / whole` in basis points (1 bp = 0.01 %), rounded half away from zero.
 * `null` when `whole` is zero — a ratio of nothing is undefined, not 0 %.
 */
export function ratioBasisPoints(part: Money, whole: Money): bigint | null {
  if (part.currency !== whole.currency) throw new CurrencyMismatchError(part.currency, whole.currency);
  if (whole.isZero()) return null;
  return divideRoundHalfAway(part.minorUnits * 10_000n, whole.minorUnits);
}

/** `total / count` rounded half away from zero to the minor unit. */
export function averageOf(total: Money, count: number): Money {
  if (!Number.isSafeInteger(count) || count < 1) throw new InvalidMoneyError('an average needs a positive whole count');
  return Money.fromMinorUnits(divideRoundHalfAway(total.minorUnits, BigInt(count)), total.currency);
}

/**
 * Apply an annual rate in basis points to `amount` for `months` twelfths of a
 * year (simple, nominal): `amount × bp × months / 120 000`, rounded half away
 * from zero. Used by projections; never by ledger or budget math.
 */
export function applyBasisPoints(amount: Money, basisPoints: bigint, months = 12n): Money {
  return Money.fromMinorUnits(divideRoundHalfAway(amount.minorUnits * basisPoints * months, 120_000n), amount.currency);
}

/** `amount × basisPoints / 10 000`, rounded half away from zero (a share of an amount). */
export function shareOf(amount: Money, basisPoints: bigint): Money {
  return Money.fromMinorUnits(divideRoundHalfAway(amount.minorUnits * basisPoints, 10_000n), amount.currency);
}
