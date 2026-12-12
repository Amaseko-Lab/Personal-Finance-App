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
 * Holdings value is a separate, labelled figure and is **not** part of the
 * ledger's net worth (Stage 15 decision B, unchanged). Roadmap Stage 16 adds a
 * separately named **market-value net worth** — the ledger net worth plus the
 * explicit market adjustment of fully priced investment accounts — through the
 * one `investmentPerformance` authority, shown beside the book figure.
 */

import type { Account } from '../../domain/ledger/account';
import { Ledger } from '../../domain/ledger/ledger';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import type { Money } from '../../domain/money/money';
import { valueInvestments, investmentPerformance, type Holding, type HoldingPrice, type PortfolioPerformance } from '../../domain/investments';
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
  /** Roadmap Stage 16: flows, market value, gains and allocation (derived, never stored). */
  readonly performance: PortfolioPerformance;
  /** `Ledger.netWorth()` — unchanged book figure. */
  readonly ledgerNetWorth: Money;
  /** Ledger net worth with market-valued investment accounts at market value. */
  readonly marketNetWorth: Money;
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
  const performance = investmentPerformance(valuation, transactions, (id) => ledger.clearedBalance(id));

  return {
    currency: valuation.currency,
    performance,
    ledgerNetWorth: ledger.netWorth(),
    marketNetWorth: ledger.netWorth().plus(performance.marketAdjustment),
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

/**
 * How much of net worth (at market value) the portfolio is, in basis points, for the phone's
 * "N% of your net worth is invested" line. Null when net worth is zero or negative, or nothing is invested.
 */
export function investedShareBp(model: Pick<InvestmentsModel, 'performance' | 'marketNetWorth'>): bigint | null {
  const invested = model.performance.marketValue.minorUnits;
  const worth = model.marketNetWorth.minorUnits;
  if (worth <= 0n || invested <= 0n) return null;
  return (invested * 10_000n) / worth;
}
