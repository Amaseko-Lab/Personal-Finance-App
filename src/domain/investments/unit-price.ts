import { assertValidCurrency, type CurrencyCode } from '../money/currency';
import { InvalidUnitPriceError } from './errors';
import { assertScaledRange, formatScaled, parseScaledDecimal, trimScaled } from './scaled-decimal';

/** A manual unit price carries up to 6 decimal places. */
export const PRICE_SCALE = 6;

const fail = (message: string): Error => new InvalidUnitPriceError(message);

/**
 * An exact, immutable, non-negative manual price of **one unit** of a holding,
 * in one currency: `scaled` counts 10^-6 currency units as a BigInt. Zero is a
 * valid price (a worthless position); negative prices are rejected.
 */
export class UnitPrice {
  readonly scaled: bigint;
  readonly currency: CurrencyCode;

  private constructor(scaled: bigint, currency: CurrencyCode) {
    this.scaled = scaled;
    this.currency = assertValidCurrency(currency);
  }

  /** Strictly parse a decimal price such as `"412.30"` or `"0.123456"`. */
  static fromDecimalString(input: string, currency: CurrencyCode): UnitPrice {
    return new UnitPrice(parseScaledDecimal(input, PRICE_SCALE, 'price', fail), currency);
  }

  /** Rebuild from an exact scaled count (persistence boundary). */
  static fromScaled(scaled: bigint, currency: CurrencyCode): UnitPrice {
    return new UnitPrice(assertScaledRange(scaled, PRICE_SCALE, 'price', fail), currency);
  }

  isZero(): boolean {
    return this.scaled === 0n;
  }

  equals(other: UnitPrice): boolean {
    return this.scaled === other.scaled && this.currency === other.currency;
  }

  /** Canonical fixed-scale form, e.g. `"412.300000"` (used by backups). */
  toDecimalString(): string {
    return formatScaled(this.scaled, PRICE_SCALE);
  }

  /** Presentation form keeping 2–6 decimals, e.g. `"412.30"`, `"0.123456"`. */
  toDisplayString(): string {
    return trimScaled(this.scaled, PRICE_SCALE, 2);
  }
}
