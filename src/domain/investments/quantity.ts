import { InvalidQuantityError } from './errors';
import { assertScaledRange, formatScaled, parseScaledDecimal, trimScaled } from './scaled-decimal';

/** A holding quantity carries up to 8 decimal places (fractional shares/units). */
export const QUANTITY_SCALE = 8;

const fail = (message: string): Error => new InvalidQuantityError(message);

/**
 * An exact, immutable, non-negative holding quantity: `scaled` counts
 * 10^-8 units as a BigInt. Zero is valid (a position retained at zero units);
 * negative quantities are rejected.
 */
export class Quantity {
  readonly scaled: bigint;

  private constructor(scaled: bigint) {
    this.scaled = scaled;
  }

  /** Strictly parse a decimal quantity such as `"1.5"` or `"0.00000001"`. */
  static fromDecimalString(input: string): Quantity {
    return new Quantity(parseScaledDecimal(input, QUANTITY_SCALE, 'quantity', fail));
  }

  /** Rebuild from an exact scaled count (persistence boundary). */
  static fromScaled(scaled: bigint): Quantity {
    return new Quantity(assertScaledRange(scaled, QUANTITY_SCALE, 'quantity', fail));
  }

  isZero(): boolean {
    return this.scaled === 0n;
  }

  equals(other: Quantity): boolean {
    return this.scaled === other.scaled;
  }

  /** Canonical fixed-scale form, e.g. `"1.50000000"` (used by backups). */
  toDecimalString(): string {
    return formatScaled(this.scaled, QUANTITY_SCALE);
  }

  /** Presentation form with trailing zeros trimmed, e.g. `"1.5"`, `"10"`. */
  toDisplayString(): string {
    return trimScaled(this.scaled, QUANTITY_SCALE, 0);
  }
}
