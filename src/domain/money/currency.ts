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

/**
 * Curated currencies AccountSetup can offer with two decimal places.
 * Source: SIX, the ISO 4217 Maintenance Agency's current List One
 * (https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html).
 * Rule: the ISO minor unit is 2 and everyday prices use two decimal places;
 * HUF and IDR are omitted because their everyday denominations do not use
 * fractional units despite the ISO minor-unit value.
 */
export const TWO_DECIMAL_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'SGD', 'AUD', 'CAD', 'NZD', 'CHF', 'HKD', 'CNY', 'INR', 'MYR',
  'THB', 'PHP', 'ZAR', 'SEK', 'NOK', 'DKK', 'AED', 'BRL', 'MXN', 'PLN',
] as const satisfies readonly CurrencyCode[];

/** A currency is an ISO 4217 three-letter uppercase code. */
const ISO_CURRENCY_RE = /^[A-Z]{3}$/;

/** Returns the currency if it is a valid code, else throws {@link InvalidMoneyError}. */
export function assertValidCurrency(currency: string): CurrencyCode {
  if (!ISO_CURRENCY_RE.test(currency)) {
    throw new InvalidMoneyError(`invalid ISO 4217 currency code: '${currency}'`);
  }
  return currency;
}
