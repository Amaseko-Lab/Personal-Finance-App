import { MoneyOutOfRangeError } from './errors';

/**
 * The Money ↔ SQLite money-storage boundary (Option A).
 *
 * Domain `Money` uses an unbounded JS `bigint`. SQLite `INTEGER` is signed
 * 64-bit. The MVP strategy — chosen for the spike because it is exact, indexes
 * and aggregates natively, and matches `DATABASE.md`'s `amount_cents INTEGER` —
 * is to store minor units as an SQLite `INTEGER` and **reject** any value that
 * falls outside the signed 64-bit range at the adapter boundary. We never
 * silently truncate, never coerce `bigint` to `number`, and never allow
 * precision loss.
 *
 * The driver round-trips `INTEGER` columns exactly as JS `bigint` across the
 * whole signed 64-bit range (verified in the spike probe), so after this
 * boundary check the binding is lossless.
 */
export const INT64_MIN = -(2n ** 63n);
export const INT64_MAX = 2n ** 63n - 1n;

/**
 * Asserts that `minorUnits` is representable as a SQLite signed 64-bit
 * `INTEGER`. Throws {@link MoneyOutOfRangeError} (a typed, caller-visible
 * failure) rather than truncating or coercing. Returns the value unchanged for
 * chaining.
 */
export function assertStorableMinorUnits(minorUnits: bigint): bigint {
  if (minorUnits < INT64_MIN || minorUnits > INT64_MAX) {
    throw new MoneyOutOfRangeError(minorUnits);
  }
  return minorUnits;
}

/**
 * Reads a stored `amount_cents` value back into a JS `bigint` minor-unit
 * magnitude. The driver returns `bigint` for `INTEGER` columns; we defensively
 * accept `number` too (plain `number` is exact below 2^53 and reconstructs to
 * a bigint exactly).
 */
export function toBigIntMinorUnits(value: bigint | number): bigint {
  return typeof value === 'bigint' ? value : BigInt(value);
}
