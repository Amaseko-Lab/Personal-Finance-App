/**
 * Domain errors for the money module.
 *
 * All money operations that reject invalid input or incompatible operands throw
 * one of these typed errors so callers can branch on the failure cause rather
 * than parsing messages.
 */

/** Base class for every money-module error. */
export class MoneyError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/**
 * Thrown when an amount cannot be constructed or parsed because the input is
 * not a valid integer-minor-units / canonical-decimal representation, or the
 * currency code is invalid.
 */
export class InvalidMoneyError extends MoneyError {
  constructor(message: string) {
    super(message, 'invalid_money');
  }
}

/**
 * Thrown by arithmetic/comparison when two Money values carry different
 * currency codes and the operation is therefore undefined. Equality is the
 * only operation that returns `false` instead of throwing on a mismatch.
 */
export class CurrencyMismatchError extends MoneyError {
  constructor(leftCurrency: string, rightCurrency: string) {
    super(`currency mismatch ('${leftCurrency}' vs '${rightCurrency}')`, 'currency_mismatch');
  }
}

/** Thrown by allocation when the weight specification is impossible. */
export class AllocationError extends MoneyError {
  constructor(message: string) {
    super(message, 'allocation');
  }
}