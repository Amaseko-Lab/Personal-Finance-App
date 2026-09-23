/**
 * Investments module — typed domain errors (Stage 15).
 *
 * Mirrors the goals/budget error style: every rejected invalid or ambiguous
 * investment fact is a typed error carrying a machine `code`, never a silent
 * coercion, rounding or bare message.
 */

/** Base class for every investments-module error. */
export class InvestmentError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** A quantity is not a valid non-negative decimal within the supported precision/range. */
export class InvalidQuantityError extends InvestmentError {
  constructor(message: string) {
    super(message, 'invalid_quantity');
  }
}

/** A unit price is not a valid non-negative decimal within the supported precision/range. */
export class InvalidUnitPriceError extends InvestmentError {
  constructor(message: string) {
    super(message, 'invalid_unit_price');
  }
}

/** A holding record violates its invariants. */
export class InvalidHoldingError extends InvestmentError {
  constructor(message: string) {
    super(message, 'invalid_holding');
  }
}

/** A manual price observation violates its invariants. */
export class InvalidHoldingPriceError extends InvestmentError {
  constructor(message: string) {
    super(message, 'invalid_holding_price');
  }
}

/** quantity × price does not fit the signed 64-bit minor-unit money range. */
export class HoldingValueOutOfRangeError extends InvestmentError {
  constructor(message: string) {
    super(message, 'holding_value_out_of_range');
  }
}

/** Account, holding and price currencies disagree (Stage 15 is single-currency; never converts). */
export class InvestmentCurrencyMismatchError extends InvestmentError {
  constructor(message: string) {
    super(message, 'investment_currency_mismatch');
  }
}
