/**
 * Stage 15 investments read model.
 *
 * ONE fact snapshot per load: accounts, transactions, holdings and prices are
 * read in a single `Promise.all`. All money comes from two authorities and the
 * two are never combined:
 *
 *   - `valueInvestments` (the single valuation function) — per-holding value,
 *     per-account holdings value and the total holdings value;
 *   - `Ledger.clearedBalance` — each investment account's cleared **ledger**
 *     balance, the value net worth already counts (Stage 10, unchanged).
 *
 * Holdings value is a separate, labelled figure and is **not** part of net
 * worth (approved Stage 15 decision B). Nothing here adds a holdings value to a
 * ledger balance.
 */

import type { Account } from '../../domain/ledger/account';
import { Ledger } from '../../domain/ledger/ledger';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import type { Money } from '../../domain/money/money';
import { valueInvestments, type Holding, type HoldingPrice } from '../../domain/investments';
import type { Store } from '../../store';
import { formatQuantity, formatUnitPrice } from './format';

export interface InvestmentPriceRow {
  readonly date: CalendarDate;
  readonly price: HoldingPrice['price'];
  /** Exact display text of the unit price, e.g. `$412.30`. */
  readonly priceText: string;
}

export interface InvestmentHoldingRow {
  readonly holding: Holding;
  readonly quantityText: string;
  /** The latest-dated manual price, or `undefined` (missing price → not valued). */
  readonly currentPrice: InvestmentPriceRow | undefined;
  /** quantity × current price rounded half-up to cents; `undefined` when not valued. */
  readonly value: Money | undefined;
  /** Every price observation, newest first. */
  readonly prices: readonly InvestmentPriceRow[];
}

export interface InvestmentAccountSection {
  readonly account: Account;
  readonly archived: boolean;
  /** The account's cleared ledger balance — what net worth counts. Never summed with holdings value. */
  readonly ledgerClearedBalance: Money;
  readonly holdings: readonly InvestmentHoldingRow[];
  /** Exact sum of this account's valued holdings. */
  readonly holdingsValue: Money;
  readonly pricedCount: number;
  readonly unpricedCount: number;
}

export interface InvestmentsModel {
  readonly currency: string;
  readonly accounts: readonly InvestmentAccountSection[];
  /** Exact sum of every account's holdings value (not net worth). */
  readonly total: Money;
  readonly holdingCount: number;
  readonly pricedCount: number;
  readonly unpricedCount: number;
}

function priceRow(price: HoldingPrice): InvestmentPriceRow {
  return { date: price.date, price: price.price, priceText: formatUnitPrice(price.price) };
}

export async function loadInvestments(store: Store): Promise<InvestmentsModel> {
  const [accounts, transactions, holdings, prices] = await Promise.all([
    store.accounts.list(),
    store.transactions.list(),
    store.holdings.list(),
    store.holdingPrices.list(),
  ]);
  const ledger = Ledger.from(accounts, transactions);
  const valuation = valueInvestments(accounts, holdings, prices);

  return {
    currency: valuation.currency,
    total: valuation.total,
    holdingCount: valuation.holdingCount,
    pricedCount: valuation.pricedCount,
    unpricedCount: valuation.unpricedCount,
    accounts: valuation.accounts.map((section) => ({
      account: section.account,
      archived: section.archived,
      ledgerClearedBalance: ledger.clearedBalance(section.account.id),
      holdingsValue: section.holdingsValue,
      pricedCount: section.pricedCount,
      unpricedCount: section.unpricedCount,
      holdings: section.holdings.map((row) => ({
        holding: row.holding,
        quantityText: formatQuantity(row.holding.quantity),
        currentPrice: row.currentPrice === undefined ? undefined : priceRow(row.currentPrice),
        value: row.value,
        prices: row.prices.map(priceRow),
      })),
    })),
  };
}
