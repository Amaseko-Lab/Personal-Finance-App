/**
 * Net worth with investments at market value (roadmap Stage 16).
 *
 * The one place the application combines the ledger's net worth with manual
 * holdings valuation, so every surface (Overview, Investments, Plan, the
 * assistant) reports the same figure:
 *
 *     marketNetWorth = Ledger.netWorth() + Σ(holdings value − ledger balance)
 *                      over investment accounts valued at market
 *
 * An investment account is valued at market only when it has at least one
 * holding and every holding has a price; otherwise its ledger balance stands.
 * `Ledger.netWorth()` itself is never changed — it remains the authoritative
 * book figure, shown alongside.
 */

import type { Account } from '../../domain/ledger/account';
import type { Ledger } from '../../domain/ledger/ledger';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Money } from '../../domain/money/money';
import {
  investmentPerformance,
  valueInvestments,
  type Holding,
  type HoldingPrice,
  type PortfolioPerformance,
} from '../../domain/investments';

export interface MarketNetWorth {
  /** `Ledger.netWorth()` — cleared balances at book value (authoritative). */
  readonly ledgerNetWorth: Money;
  /** Σ(holdings value − ledger balance) over accounts valued at market. */
  readonly marketAdjustment: Money;
  /** ledgerNetWorth + marketAdjustment. */
  readonly marketNetWorth: Money;
  readonly performance: PortfolioPerformance;
}

export function marketNetWorth(
  ledger: Ledger,
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  holdings: readonly Holding[],
  prices: readonly HoldingPrice[],
): MarketNetWorth {
  const valuation = valueInvestments(accounts, holdings, prices);
  const performance = investmentPerformance(valuation, transactions, (id) => ledger.clearedBalance(id));
  const ledgerNetWorth = ledger.netWorth();
  return {
    ledgerNetWorth,
    marketAdjustment: performance.marketAdjustment,
    marketNetWorth: ledgerNetWorth.plus(performance.marketAdjustment),
    performance,
  };
}
