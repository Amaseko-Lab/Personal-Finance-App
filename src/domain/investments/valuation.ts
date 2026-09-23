import { Money } from '../money/money';
import type { Account } from '../ledger/account';
import { compareCalendarDates } from '../ledger/calendar-date';
import {
  HoldingValueOutOfRangeError,
  InvalidHoldingError,
  InvalidHoldingPriceError,
  InvestmentCurrencyMismatchError,
} from './errors';
import type { Holding, HoldingPrice } from './holding';
import { QUANTITY_SCALE, type Quantity } from './quantity';
import { MAX_SCALED } from './scaled-decimal';
import { PRICE_SCALE, type UnitPrice } from './unit-price';

/**
 * The single Stage 15 valuation authority.
 *
 * ## Equation
 *
 *     product    = quantity.scaled × price.scaled          (10^-(8+6) units)
 *     minorUnits = floor((product + ½·10^12) / 10^12)       (round half-up to cents)
 *     value      = Money(minorUnits, price.currency)
 *
 * Both operands are non-negative, so half-up is also "half away from zero".
 * Everything is BigInt; no binary floating point is involved.
 *
 * ## Aggregation
 *
 * Each holding is rounded **once**; an account's holdings value is the exact sum
 * of its priced holdings' rounded values and the total is the exact sum of the
 * account values, so every displayed row reconciles to its total. A holding
 * with no price observation is **not valued**: it is excluded from totals and
 * counted so the total can be labelled partial.
 *
 * ## Boundary
 *
 * Holdings value is a separate read model. It never enters net worth (the
 * approved Stage 15 decision); an account's ledger balance is not touched here.
 * Only the current (latest-dated) price is used — older observations are never
 * applied to past dates.
 */

/** 10^(QUANTITY_SCALE + PRICE_SCALE − 2): scaled product → minor units (cents). */
const PRODUCT_TO_MINOR = 10n ** BigInt(QUANTITY_SCALE + PRICE_SCALE - 2);
const HALF = PRODUCT_TO_MINOR / 2n;

/** Largest holding value in minor units (the signed 64-bit money boundary). */
export const MAX_HOLDING_VALUE_MINOR_UNITS = MAX_SCALED;

/** Exact current value of `quantity` units at `price`, rounded half-up to minor units. */
export function valueHolding(quantity: Quantity, price: UnitPrice): Money {
  const product = quantity.scaled * price.scaled;
  const minorUnits = (product + HALF) / PRODUCT_TO_MINOR;
  if (minorUnits > MAX_HOLDING_VALUE_MINOR_UNITS) {
    throw new HoldingValueOutOfRangeError(
      `quantity ${quantity.toDisplayString()} × price ${price.toDisplayString()} exceeds the maximum ` +
        `supported holding value`,
    );
  }
  return Money.fromMinorUnits(minorUnits, price.currency);
}

/** Throws {@link HoldingValueOutOfRangeError} if any `prices` would overflow the value of `quantity`. */
export function assertHoldingValuable(quantity: Quantity, prices: readonly UnitPrice[]): void {
  for (const price of prices) valueHolding(quantity, price);
}

/** The latest-dated observation (the current price), or `undefined` when there is none. */
export function selectCurrentPrice(prices: readonly HoldingPrice[]): HoldingPrice | undefined {
  let current: HoldingPrice | undefined;
  for (const price of prices) {
    if (current === undefined || compareCalendarDates(price.date, current.date) > 0) current = price;
  }
  return current;
}

export interface HoldingValuation {
  readonly holding: Holding;
  /** The selected (latest-dated) price, or `undefined` when the holding has no price. */
  readonly currentPrice: HoldingPrice | undefined;
  /** quantity × current price, rounded; `undefined` when not valued (missing price). */
  readonly value: Money | undefined;
  /** Every observation for this holding, newest first. */
  readonly prices: readonly HoldingPrice[];
}

export interface AccountHoldingsValuation {
  readonly account: Account;
  readonly archived: boolean;
  readonly holdings: readonly HoldingValuation[];
  /** Exact sum of this account's priced holding values. */
  readonly holdingsValue: Money;
  readonly pricedCount: number;
  readonly unpricedCount: number;
}

export interface InvestmentsValuation {
  readonly currency: string;
  /** Every investment-type account (archived included), ordered by (name, id). */
  readonly accounts: readonly AccountHoldingsValuation[];
  /** Exact sum of every account's holdings value. */
  readonly total: Money;
  readonly holdingCount: number;
  readonly pricedCount: number;
  readonly unpricedCount: number;
}

function compareByNameThenId(
  left: { readonly name: string; readonly id: string },
  right: { readonly name: string; readonly id: string },
): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

/**
 * Value every holding of every investment account from authoritative facts.
 * Rejects (rather than guesses about) an inconsistent fact set: unknown or
 * non-investment accounts, duplicate holdings or observations, prices for
 * unknown holdings and any currency disagreement.
 */
export function valueInvestments(
  accounts: readonly Account[],
  holdings: readonly Holding[],
  prices: readonly HoldingPrice[],
): InvestmentsValuation {
  const investmentAccounts = accounts.filter((account) => account.type === 'investment');
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const currency = accounts[0]?.currency ?? holdings[0]?.currency ?? 'USD';

  const holdingsById = new Map<string, Holding>();
  const holdingsByAccount = new Map<string, Holding[]>();
  for (const holding of holdings) {
    if (holdingsById.has(holding.id)) {
      throw new InvalidHoldingError(`duplicate holding id '${holding.id}'`);
    }
    const account = accountsById.get(holding.accountId);
    if (account === undefined) {
      throw new InvalidHoldingError(`holding '${holding.id}' references unknown account '${holding.accountId}'`);
    }
    if (account.type !== 'investment') {
      throw new InvalidHoldingError(`holding '${holding.id}' belongs to non-investment account '${account.id}'`);
    }
    if (holding.currency !== account.currency) {
      throw new InvestmentCurrencyMismatchError(
        `holding '${holding.id}' currency ${holding.currency} differs from account '${account.id}' currency ${account.currency}`,
      );
    }
    holdingsById.set(holding.id, holding);
    const list = holdingsByAccount.get(holding.accountId) ?? [];
    list.push(holding);
    holdingsByAccount.set(holding.accountId, list);
  }

  const pricesByHolding = new Map<string, HoldingPrice[]>();
  const observationKeys = new Set<string>();
  for (const price of prices) {
    const holding = holdingsById.get(price.holdingId);
    if (holding === undefined) {
      throw new InvalidHoldingPriceError(`price observation references unknown holding '${price.holdingId}'`);
    }
    const key = `${price.holdingId}\u0000${price.date}`;
    if (observationKeys.has(key)) {
      throw new InvalidHoldingPriceError(`duplicate price for holding '${price.holdingId}' on ${price.date}`);
    }
    observationKeys.add(key);
    if (price.price.currency !== holding.currency) {
      throw new InvestmentCurrencyMismatchError(
        `price for holding '${holding.id}' on ${price.date} is in ${price.price.currency}, holding is in ${holding.currency}`,
      );
    }
    const list = pricesByHolding.get(price.holdingId) ?? [];
    list.push(price);
    pricesByHolding.set(price.holdingId, list);
  }

  let total = Money.zero(currency);
  let pricedCount = 0;
  let unpricedCount = 0;
  const accountValuations = [...investmentAccounts].sort(compareByNameThenId).map((account) => {
    const accountHoldings = [...(holdingsByAccount.get(account.id) ?? [])].sort(compareByNameThenId);
    let holdingsValue = Money.zero(account.currency);
    let accountPriced = 0;
    let accountUnpriced = 0;
    const valuations = accountHoldings.map((holding): HoldingValuation => {
      const observations = [...(pricesByHolding.get(holding.id) ?? [])].sort((a, b) =>
        compareCalendarDates(b.date, a.date),
      );
      const currentPrice = selectCurrentPrice(observations);
      const value = currentPrice === undefined ? undefined : valueHolding(holding.quantity, currentPrice.price);
      if (value === undefined) accountUnpriced += 1;
      else {
        accountPriced += 1;
        holdingsValue = holdingsValue.plus(value);
      }
      return { holding, currentPrice, value, prices: observations };
    });
    total = total.plus(holdingsValue);
    pricedCount += accountPriced;
    unpricedCount += accountUnpriced;
    return {
      account,
      archived: account.archived ?? false,
      holdings: valuations,
      holdingsValue,
      pricedCount: accountPriced,
      unpricedCount: accountUnpriced,
    };
  });

  return {
    currency,
    accounts: accountValuations,
    total,
    holdingCount: holdings.length,
    pricedCount,
    unpricedCount,
  };
}
