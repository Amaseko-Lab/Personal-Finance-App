/**
 * Stage 15 investment commands.
 *
 * Parse user text with the strict domain parsers (never `Number(...)`), build
 * validated domain values and hand them to the Store, which enforces the
 * account rules (investment type, not archived, same currency, value range).
 * No arithmetic happens here. Input problems surface as
 * {@link InvestmentInputError} naming the offending field.
 */

import { Money } from '../../domain/money/money';
import {
  Quantity,
  UnitPrice,
  isAssetClass,
  createHolding,
  createHoldingPrice,
  InvestmentError,
  type Holding,
  type HoldingPrice,
} from '../../domain/investments';
import { calendarDate } from '../../domain/ledger/calendar-date';
import type { Store } from '../../store';

export type InvestmentField = 'name' | 'symbol' | 'quantity' | 'date' | 'price' | 'costBasis' | 'assetClass';

/** A user-correctable input problem tied to one form field. */
export class InvestmentInputError extends Error {
  readonly field: InvestmentField;

  constructor(field: InvestmentField, message: string) {
    super(message);
    this.name = 'InvestmentInputError';
    this.field = field;
  }
}

export interface HoldingInput {
  /** Omit to create a new holding. */
  readonly id?: string;
  readonly accountId: string;
  readonly name: string;
  readonly symbol: string;
  readonly quantity: string;
  /** Roadmap Stage 16: total cost of the position (blank = not recorded). */
  readonly costBasis?: string;
  /** Roadmap Stage 16: asset class id (blank = unclassified). */
  readonly assetClass?: string;
}

export interface PriceInput {
  readonly holdingId: string;
  readonly date: string;
  readonly price: string;
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `holding-${crypto.randomUUID()}`;
  }
  return `holding-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function parseQuantity(text: string): Quantity {
  const value = text.trim();
  if (value === '') throw new InvestmentInputError('quantity', 'Enter a quantity (0 or more).');
  try {
    return Quantity.fromDecimalString(value);
  } catch (err) {
    throw new InvestmentInputError('quantity', err instanceof Error ? err.message : String(err));
  }
}

function parsePrice(text: string, currency: string): UnitPrice {
  const value = text.trim();
  if (value === '') throw new InvestmentInputError('price', 'Enter a price per unit (0 or more).');
  try {
    return UnitPrice.fromDecimalString(value, currency);
  } catch (err) {
    throw new InvestmentInputError('price', err instanceof Error ? err.message : String(err));
  }
}

function parseCostBasis(text: string | undefined, currency: string): Money | undefined {
  const value = (text ?? '').trim();
  if (value === '') return undefined;
  let money: Money;
  try {
    money = Money.fromDecimalString(value, currency);
  } catch {
    throw new InvestmentInputError('costBasis', 'Enter the total cost as a plain amount, e.g. 1250.00 (up to 2 decimals).');
  }
  if (money.isNegative()) throw new InvestmentInputError('costBasis', 'The cost basis cannot be negative.');
  return money;
}

/** Create (no `id`) or update a holding. */
export async function saveHolding(store: Store, input: HoldingInput): Promise<Holding> {
  const name = input.name.trim();
  if (name === '') throw new InvestmentInputError('name', 'Give the holding a name.');
  const symbol = input.symbol.trim();
  const quantity = parseQuantity(input.quantity);
  const account = await store.accounts.get(input.accountId);
  if (account === undefined) throw new Error(`account '${input.accountId}' does not exist`);
  const costBasis = parseCostBasis(input.costBasis, account.currency);
  const assetClassText = (input.assetClass ?? '').trim();
  if (assetClassText !== '' && !isAssetClass(assetClassText)) {
    throw new InvestmentInputError('assetClass', 'Choose an asset class from the list.');
  }

  let holding: Holding;
  try {
    holding = createHolding({
      id: input.id ?? newId(),
      accountId: input.accountId,
      name,
      ...(symbol !== '' ? { symbol } : {}),
      quantity,
      currency: account.currency,
      ...(costBasis !== undefined ? { costBasis } : {}),
      ...(assetClassText !== '' && isAssetClass(assetClassText) ? { assetClass: assetClassText } : {}),
    });
  } catch (err) {
    if (err instanceof InvestmentError) throw new InvestmentInputError('name', err.message);
    throw err;
  }
  if (input.id === undefined) await store.holdings.create(holding);
  else await store.holdings.update(holding);
  return holding;
}

export async function deleteHolding(store: Store, id: string): Promise<void> {
  await store.holdings.delete(id);
}

/** Add a dated manual price, replacing any price already recorded for that date. */
export async function savePrice(store: Store, input: PriceInput): Promise<HoldingPrice> {
  const holding = await store.holdings.get(input.holdingId);
  if (holding === undefined) throw new Error(`holding '${input.holdingId}' does not exist`);
  let date;
  try {
    date = calendarDate(input.date.trim());
  } catch {
    throw new InvestmentInputError('date', 'Enter the price date as YYYY-MM-DD.');
  }
  const price = createHoldingPrice({ holdingId: holding.id, date, price: parsePrice(input.price, holding.currency) });
  await store.holdingPrices.upsert(price);
  return price;
}

export async function deletePrice(store: Store, holdingId: string, date: string): Promise<void> {
  await store.holdingPrices.delete(holdingId, date);
}
