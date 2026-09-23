import { assertValidCurrency, type CurrencyCode } from '../money/currency';
import { Money } from '../money/money';
import { calendarDate, type CalendarDate } from '../ledger/calendar-date';
import { InvalidHoldingError, InvalidHoldingPriceError } from './errors';
import { Quantity } from './quantity';
import { UnitPrice } from './unit-price';

/**
 * A manually authored investment position (Stage 15).
 *
 * A holding is an **authoritative user-entered fact**: how many units of one
 * asset an investment account holds. It is not derived from ledger
 * transactions — there is no trade engine, cost basis, lot or gain model.
 *
 * - Identity is `id` alone. `symbol` is optional free text and is **not**
 *   unique or an identity (the same ticker may appear in several accounts, or
 *   twice in one account); `name` is the required human label.
 * - `currency` is the owning investment account's currency (Stage 15 is
 *   single-currency; nothing is ever converted).
 * - The holding belongs to one account for its lifetime.
 * - Derived values (current price, value) are never stored here.
 */
/**
 * Broad asset classes for allocation views (roadmap Stage 16). Optional and
 * user-chosen; an unclassified holding is shown as "Unclassified".
 */
export type AssetClass = 'stocks' | 'bonds' | 'cash' | 'real-estate' | 'crypto' | 'other';
export const ASSET_CLASSES: readonly AssetClass[] = ['stocks', 'bonds', 'cash', 'real-estate', 'crypto', 'other'];

export function isAssetClass(value: unknown): value is AssetClass {
  return typeof value === 'string' && (ASSET_CLASSES as readonly string[]).includes(value);
}

export interface Holding {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly symbol?: string;
  readonly quantity: Quantity;
  readonly currency: CurrencyCode;
  /**
   * Roadmap Stage 16: the total amount paid for the current position, as the
   * user records it (non-negative, same currency). Optional — without it no
   * unrealized gain is shown for the holding. Never derived, never adjusted.
   */
  readonly costBasis?: Money;
  /** Roadmap Stage 16: optional broad asset class for allocation views. */
  readonly assetClass?: AssetClass;
}

export interface CreateHoldingInput {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly symbol?: string | undefined;
  readonly quantity: Quantity;
  readonly currency: CurrencyCode;
  readonly costBasis?: Money | undefined;
  readonly assetClass?: AssetClass | undefined;
}

/** Validates and constructs a {@link Holding}; throws {@link InvalidHoldingError}. */
export function createHolding(input: CreateHoldingInput): Holding {
  if (typeof input.id !== 'string' || input.id.length === 0) {
    throw new InvalidHoldingError('a holding requires a non-empty id');
  }
  if (typeof input.accountId !== 'string' || input.accountId.length === 0) {
    throw new InvalidHoldingError(`holding '${input.id}' requires an account`);
  }
  if (typeof input.name !== 'string' || input.name.length === 0) {
    throw new InvalidHoldingError(`holding '${input.id}' requires a non-empty name`);
  }
  if (input.symbol !== undefined && (typeof input.symbol !== 'string' || input.symbol.length === 0)) {
    throw new InvalidHoldingError(`holding '${input.id}' symbol must be omitted or non-empty`);
  }
  if (!(input.quantity instanceof Quantity)) {
    throw new InvalidHoldingError(`holding '${input.id}' quantity must be an exact Quantity`);
  }
  const currency = assertValidCurrency(input.currency);
  if (input.costBasis !== undefined) {
    if (!(input.costBasis instanceof Money)) {
      throw new InvalidHoldingError(`holding '${input.id}' cost basis must be exact Money`);
    }
    if (input.costBasis.currency !== currency) {
      throw new InvalidHoldingError(`holding '${input.id}' cost basis currency ${input.costBasis.currency} differs from ${currency}`);
    }
    if (input.costBasis.isNegative()) {
      throw new InvalidHoldingError(`holding '${input.id}' cost basis must not be negative`);
    }
  }
  if (input.assetClass !== undefined && !isAssetClass(input.assetClass)) {
    throw new InvalidHoldingError(`holding '${input.id}' has an unknown asset class '${String(input.assetClass)}'`);
  }
  return {
    id: input.id,
    accountId: input.accountId,
    name: input.name,
    ...(input.symbol !== undefined ? { symbol: input.symbol } : {}),
    quantity: input.quantity,
    currency,
    ...(input.costBasis !== undefined ? { costBasis: input.costBasis } : {}),
    ...(input.assetClass !== undefined ? { assetClass: input.assetClass } : {}),
  };
}

/**
 * One dated manual price observation for a holding. The natural key is
 * `(holdingId, date)`: at most one observation per holding per date. The
 * current price is the observation with the latest date (see valuation).
 */
export interface HoldingPrice {
  readonly holdingId: string;
  readonly date: CalendarDate;
  readonly price: UnitPrice;
}

export interface CreateHoldingPriceInput {
  readonly holdingId: string;
  readonly date: string | CalendarDate;
  readonly price: UnitPrice;
}

/** Validates and constructs a {@link HoldingPrice}; throws on an invalid record or date. */
export function createHoldingPrice(input: CreateHoldingPriceInput): HoldingPrice {
  if (typeof input.holdingId !== 'string' || input.holdingId.length === 0) {
    throw new InvalidHoldingPriceError('a price observation requires a holding id');
  }
  if (!(input.price instanceof UnitPrice)) {
    throw new InvalidHoldingPriceError(`price for holding '${input.holdingId}' must be an exact UnitPrice`);
  }
  return { holdingId: input.holdingId, date: calendarDate(input.date), price: input.price };
}
