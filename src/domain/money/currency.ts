import { InvalidMoneyError } from './errors';

/**
 * ISO 4217 currency code and the MVP default currency.
 *
 * The schema and Money carry a currency per value so multi-currency support can
 * be added later without redesigning every call site; the MVP operates on a
 * single configured currency (USD default).
 */
export type CurrencyCode = string;

export const DEFAULT_CURRENCY: CurrencyCode = 'USD';

/** A currency is an ISO 4217 three-letter uppercase code. */
const ISO_CURRENCY_RE = /^[A-Z]{3}$/;

/** Returns the currency if it is a valid code, else throws {@link InvalidMoneyError}. */
export function assertValidCurrency(currency: string): CurrencyCode {
  if (!ISO_CURRENCY_RE.test(currency)) {
    throw new InvalidMoneyError(`invalid ISO 4217 currency code: '${currency}'`);
  }
  return currency;
}