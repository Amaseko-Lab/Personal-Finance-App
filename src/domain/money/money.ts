import { allocateMagnitude } from './allocate';
import { assertValidCurrency, type CurrencyCode, DEFAULT_CURRENCY } from './currency';
import type { MoneySerialized } from './serialization';
import { parseDecimalToMinorUnits } from './parse';
import { CurrencyMismatchError, InvalidMoneyError } from './errors';

/**
 * The authoritative financial value of Meridian.
 *
 * ## Representation — BigInt minor units (why)
 *
 * All money is stored and computed as integer minor units. We use **BigInt**
 * rather than an ordinary `number`:
 *
 *   - **No overflow / no safe-integer ceiling.** `number` minor units are only
 *     exact up to `2^53`. Summing decades of transactions and long-horizon
 *     projections can approach that boundary; a silent loss of a cent is
 *     unacceptable in a finance product.
 *   - **Exact integer arithmetic, always.** BigInt `+ - * / %` never round.
 *     There is never any implicit float behavior.
 *   - **Explicit serialization.** `toJSON()` emits the exact minor-unit string
 *     plus the currency code; `fromJSON` round-trips losslessly. BigInt is not
 *     JSON-native, so an explicit boundary is both required and clearer.
 *   - **Database interop.** The repository stores minor units in a 64-bit
 *     INTEGER column; a BigInt maps cleanly (string form in transport, integer
 *     in SQLite).
 *   - **Browser support.** `BigInt` is universal in every supported browser and
 *     Node ≥ 10.4 (we target modern evergreen + Vercel).
 *
 * It is **immutable** and **framework-independent** (never imports React or any
 * peer). Every instance carries a validated currency code; operations validate
 * operand currency and reject a mismatch rather than silently converting.
 *
 * The MVP is single-currency (USD default), but a currency code is carried per
 * value so multi-currency support can be added later without redesigning call
 * sites.
 *
 * **Invariants** (mirrored in FINANCIAL_ENGINE.md #1/#13):
 *  1. Represented as integer minor units (BigInt).
 *  2. Immutable.
 *  3. Addition/subtraction preserve exact minor units.
 *  4. Comparisons are deterministic.
 *  5. Splits (allocate*) always reconcile exactly to the total.
 *  6. Negative values are valid.
 *  7. Zero has a single representation.
 *  8. Domain calculations never depend on locale formatting.
 *  9. Formatting (`format`) never mutates the value.
 * 10. Serialization preserves the exact value.
 */
export class Money {
  /** The integer minor-unit magnitude. Always integral (never a float, never NaN). */
  readonly minorUnits: bigint;

  /** ISO 4217 currency code. */
  readonly currency: CurrencyCode;

  private constructor(minorUnits: bigint, currency: CurrencyCode) {
    this.minorUnits = minorUnits;
    this.currency = assertValidCurrency(currency); // throws InvalidMoneyError on a bad code
  }

  // --- Construction ---------------------------------------------------------

  /** Zero in the given (or default) currency. */
  static zero(currency: CurrencyCode = DEFAULT_CURRENCY): Money {
    return new Money(0n, currency);
  }

  /**
   * Construct from an exact number of integer minor units.
   * A `number` must be a safe integer; any fractional value is rejected (never
   * truncated). A `bigint` is always integral and has no upper bound.
   */
  static fromMinorUnits(value: number | bigint, currency: CurrencyCode = DEFAULT_CURRENCY): Money {
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value)) {
        throw new InvalidMoneyError(
          `minor units must be an integer within the safe range (got ${value})`,
        );
      }
      return new Money(BigInt(value), currency);
    }
    return new Money(value, currency);
  }

  /**
   * Construct from a canonical decimal string (`"10.99"` → 1099n) via a strict
   * parser that rejects more than two decimals, surrounding whitespace, symbols,
   * grouping or scientific notation rather than silently rounding or guessing.
   */
  static fromDecimalString(input: string, currency: CurrencyCode = DEFAULT_CURRENCY): Money {
    return new Money(parseDecimalToMinorUnits(input), currency);
  }

  /**
   * Rebuild from the serialized form produced by {@link toJSON}.
   * Validates the shape strictly and throws {@link InvalidMoneyError} on any
   * malformed value.
   */
  static fromJSON(value: unknown): Money {
    const minorUnits = readStringField(value, 'minorUnits');
    if (minorUnits === null || !/^-?\d+$/.test(minorUnits)) {
      throw new InvalidMoneyError('serialized money must carry an integer minor-units string');
    }
    const currency = readStringField(value, 'currency');
    if (currency === null) {
      throw new InvalidMoneyError('serialized money must carry a currency code');
    }
    return new Money(BigInt(minorUnits), currency);
  }

  // --- Sign checks ------------------------------------------------------------

  isZero(): boolean {
    return this.minorUnits === 0n;
  }
  isNonZero(): boolean {
    return this.minorUnits !== 0n;
  }
  isPositive(): boolean {
    return this.minorUnits > 0n;
  }
  isNegative(): boolean {
    return this.minorUnits < 0n;
  }
  /** Sign as `-1 | 0 | 1`. */
  sign(): -1 | 0 | 1 {
    return this.minorUnits > 0n ? 1 : this.minorUnits < 0n ? -1 : 0;
  }

  // --- Arithmetic ---------------------------------------------------------------

  plus(other: Money): Money {
    assertSameCurrency(this, other);
    return new Money(this.minorUnits + other.minorUnits, this.currency);
  }

  minus(other: Money): Money {
    assertSameCurrency(this, other);
    return new Money(this.minorUnits - other.minorUnits, this.currency);
  }

  negated(): Money {
    return new Money(-this.minorUnits, this.currency);
  }

  abs(): Money {
    return this.minorUnits < 0n ? new Money(-this.minorUnits, this.currency) : this;
  }

  // --- Comparison --------------------------------------------------------------

  /** Equal only if magnitudes and currency codes both match. */
  equals(other: Money): boolean {
    return this.minorUnits === other.minorUnits && this.currency === other.currency;
  }

  /** `-1 | 0 | 1`. Throws on currency mismatch (comparison is undefined then). */
  compareTo(other: Money): -1 | 0 | 1 {
    assertSameCurrency(this, other);
    const diff = this.minorUnits - other.minorUnits;
    return diff > 0n ? 1 : diff < 0n ? -1 : 0;
  }

  isGreaterThan(other: Money): boolean {
    return this.compareTo(other) > 0;
  }
  isLessThan(other: Money): boolean {
    return this.compareTo(other) < 0;
  }
  isGreaterThanOrEqualTo(other: Money): boolean {
    return this.compareTo(other) >= 0;
  }
  isLessThanOrEqualTo(other: Money): boolean {
    return this.compareTo(other) <= 0;
  }

  // --- Allocation / splitting (BigInt-exact, reconciles to the total) ----------

  /**
   * Split into `weights.length` parts in proportion to the non-negative integer
   * `weights`, using deterministic largest-remainder distribution.
   * `sum(parts.minorUnits) === this.minorUnits` always; every part keeps the
   * same currency.
   */
  allocate(weights: ReadonlyArray<number | bigint>): Money[] {
    const negative = this.minorUnits < 0n;
    const magnitude = negative ? -this.minorUnits : this.minorUnits;
    const shares = allocateMagnitude(magnitude, weights);
    return shares.map((s) => new Money(negative ? -s : s, this.currency));
  }

  /** Split into `count` equal parts; the remainder is distributed deterministically. */
  allocateEqually(count: number): Money[] {
    if (!Number.isInteger(count) || count < 1) {
      throw new InvalidMoneyError('allocation count must be a positive integer');
    }
    return this.allocate(Array.from({ length: count }, () => 1));
  }

  // --- Serialization ------------------------------------------------------------

  /** Canonical fixed two-decimal form, e.g. `"10.99"`, `"-10.50"`. */
  toDecimalString(): string {
    const minor = this.minorUnits;
    const negative = minor < 0n;
    const magnitude = negative ? -minor : minor;
    const whole = magnitude / 100n;
    const frac = magnitude % 100n;
    return `${negative ? '-' : ''}${whole.toString()}.${frac.toString().padStart(2, '0')}`;
  }

  /** The exact integer minor-unit string, e.g. `"1099"`, `"-1050"`. */
  toIntegerMinorUnitsString(): string {
    return this.minorUnits.toString();
  }

  /** JSON-safe serialization: exact minor-unit string + currency code. */
  toJSON(): MoneySerialized {
    return { minorUnits: this.minorUnits.toString(), currency: this.currency };
  }

  // --- Presentation boundary -----------------------------------------------------

  /**
   * Locale-aware formatting via Intl.NumberFormat at the presentation boundary.
   * The value is handed to Intl as the exact decimal **string**, so no
   * intermediate floating-point is ever produced; formatting never mutates the
   * value and the domain never depends on a formatted string (invariant #8/#9).
   */
  format(locales: string | readonly string[] = 'en-US'): string {
    return new Intl.NumberFormat(locales, {
      style: 'currency',
      currency: this.currency,
    }).format(this.toDecimalString() as unknown as bigint);
  }
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new CurrencyMismatchError(a.currency, b.currency);
  }
}

/** Read a string field from an unknown serialized object, rejecting non-objects. */
function readStringField(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = (value as Record<string, unknown>)[key];
  return typeof candidate === 'string' ? candidate : null;
}