/**
 * Investment performance (roadmap Stage 16).
 *
 * Builds on the Stage 15 valuation (quantity × latest manual price) and the
 * ledger, and never changes either:
 *
 *   - **Flows** come from the investment account's cleared ledger rows: money
 *     transferred in and opening balances are contributions, transfers out are
 *     withdrawals, `income` rows are dividends/interest and `expense` rows are
 *     fees. The account's cleared ledger balance is exactly
 *     `contributions − withdrawals + income + fees`.
 *   - **Market value** of an account is its holdings value when it has at least
 *     one holding and every holding is priced (`market` mode). With no holdings
 *     the ledger balance is the value (`book`); with some holdings unpriced the
 *     ledger balance is kept and the account is flagged `partial` rather than
 *     mixing a partial holdings value with book money.
 *   - **Gain** is market value minus net contributions (contributions −
 *     withdrawals): it includes income and fees and every price change. A
 *     holding's **unrealized gain** is its value minus the cost basis the user
 *     recorded, when both exist.
 *   - **Market adjustment** is Σ(market value − ledger balance) over `market`
 *     accounts. `Ledger.netWorth() + marketAdjustment` is net worth with
 *     investments at market value; the ledger's own net worth is unchanged and
 *     stays the authoritative book figure.
 *
 * Percentages are basis points from the exact BigInt ratio helper; nothing is
 * floating point and nothing here is persisted.
 */

import type { Account } from '../ledger/account';
import { compareCalendarDates } from '../ledger/calendar-date';
import type { Transaction } from '../ledger/transaction';
import { Money } from '../money/money';
import { divideRoundHalfAway, ratioBasisPoints } from '../money/ratio';
import type { AssetClass, HoldingPrice } from './holding';
import type { HoldingValuation, InvestmentsValuation } from './valuation';

export interface InvestmentFlows {
  /** Transfers in plus opening balances (signed sum). */
  readonly contributions: Money;
  /** Transfers out, as a non-negative magnitude. */
  readonly withdrawals: Money;
  /** Cleared income rows on the account (dividends, interest), signed. */
  readonly income: Money;
  /** Cleared expense rows on the account (fees), signed — normally ≤ 0. */
  readonly fees: Money;
}

/** Cleared ledger flows of one account, classified by kind. */
export function investmentFlows(transactions: readonly Transaction[], accountId: string, currency: string): InvestmentFlows {
  let contributions = 0n;
  let withdrawals = 0n;
  let income = 0n;
  let fees = 0n;
  for (const tx of transactions) {
    if (tx.accountId !== accountId || tx.status !== 'cleared') continue;
    const amount = tx.amount.minorUnits;
    switch (tx.kind) {
      case 'openingBalance':
        contributions += amount;
        break;
      case 'transfer':
        if (amount > 0n) contributions += amount;
        else withdrawals += -amount;
        break;
      case 'income':
        income += amount;
        break;
      case 'expense':
        fees += amount;
        break;
    }
  }
  const m = (v: bigint): Money => Money.fromMinorUnits(v, currency);
  return { contributions: m(contributions), withdrawals: m(withdrawals), income: m(income), fees: m(fees) };
}

export interface HoldingPerformance {
  readonly valuation: HoldingValuation;
  /** `value − costBasis` when both exist. */
  readonly unrealizedGain: Money | undefined;
  /** `unrealizedGain / costBasis` in bp; `null` when the cost basis is zero. */
  readonly unrealizedGainBp: bigint | null | undefined;
  /** Change of the latest price against the earliest recorded price, in bp. */
  readonly priceChangeBp: bigint | null | undefined;
  readonly firstPrice: HoldingPrice | undefined;
}

export type AccountValueMode = 'market' | 'partial' | 'book';

export interface AccountPerformance {
  readonly account: Account;
  readonly mode: AccountValueMode;
  /** Cleared ledger balance (the value net worth counts). */
  readonly ledgerBalance: Money;
  readonly holdingsValue: Money;
  /** Holdings value in `market` mode, else the ledger balance. */
  readonly marketValue: Money;
  readonly flows: InvestmentFlows;
  /** contributions − withdrawals. */
  readonly netContributions: Money;
  /** marketValue − netContributions. */
  readonly gain: Money;
  /** gain / netContributions in bp; `null` when net contributions are not positive. */
  readonly gainBp: bigint | null;
  /** Σ cost basis of holdings that have one. */
  readonly costBasis: Money;
  /** Σ unrealized gain of holdings with both a cost basis and a price. */
  readonly unrealizedGain: Money;
  readonly holdings: readonly HoldingPerformance[];
}

export interface AllocationSlice {
  readonly assetClass: AssetClass | 'unclassified';
  readonly value: Money;
}

export interface PortfolioPerformance {
  readonly currency: string;
  readonly accounts: readonly AccountPerformance[];
  readonly marketValue: Money;
  readonly netContributions: Money;
  readonly gain: Money;
  readonly gainBp: bigint | null;
  readonly costBasis: Money;
  readonly unrealizedGain: Money;
  readonly income: Money;
  readonly fees: Money;
  /** Priced holdings value by asset class, largest first (exact; sums to the priced holdings total). */
  readonly allocation: readonly AllocationSlice[];
  /** Σ (market value − ledger balance) over accounts valued at market. */
  readonly marketAdjustment: Money;
  readonly marketAccountCount: number;
  readonly partialAccountCount: number;
}

const ALLOCATION_ORDER: readonly (AssetClass | 'unclassified')[] = ['stocks', 'bonds', 'cash', 'real-estate', 'crypto', 'other', 'unclassified'];

function holdingPerformance(valuation: HoldingValuation): HoldingPerformance {
  const cost = valuation.holding.costBasis;
  const unrealizedGain = cost !== undefined && valuation.value !== undefined ? valuation.value.minus(cost) : undefined;
  const firstPrice = valuation.prices.length === 0
    ? undefined
    : [...valuation.prices].sort((a, b) => compareCalendarDates(a.date, b.date))[0];
  let priceChangeBp: bigint | null | undefined;
  if (firstPrice !== undefined && valuation.currentPrice !== undefined && firstPrice.date !== valuation.currentPrice.date) {
    const first = firstPrice.price.scaled;
    priceChangeBp = first === 0n ? null : divideRoundHalfAway((valuation.currentPrice.price.scaled - first) * 10_000n, first);
  }
  return {
    valuation,
    unrealizedGain,
    unrealizedGainBp: unrealizedGain === undefined ? undefined : ratioBasisPoints(unrealizedGain, cost!),
    priceChangeBp,
    firstPrice,
  };
}

/** Performance of every investment account from the valuation plus the ledger facts. */
export function investmentPerformance(
  valuation: InvestmentsValuation,
  transactions: readonly Transaction[],
  clearedBalance: (accountId: string) => Money,
): PortfolioPerformance {
  const currency = valuation.currency;
  const zero = Money.zero(currency);
  let marketValue = zero;
  let netContributions = zero;
  let costBasis = zero;
  let unrealizedGain = zero;
  let income = zero;
  let fees = zero;
  let marketAdjustment = zero;
  let marketAccountCount = 0;
  let partialAccountCount = 0;
  const allocation = new Map<AssetClass | 'unclassified', Money>();

  const accounts = valuation.accounts.map((section): AccountPerformance => {
    const ledgerBalance = clearedBalance(section.account.id);
    const mode: AccountValueMode = section.holdings.length === 0
      ? 'book'
      : section.unpricedCount === 0 ? 'market' : 'partial';
    const accountMarket = mode === 'market' ? section.holdingsValue : ledgerBalance;
    const flows = investmentFlows(transactions, section.account.id, currency);
    const net = flows.contributions.minus(flows.withdrawals);
    const gain = accountMarket.minus(net);
    const holdings = section.holdings.map(holdingPerformance);
    let accountCost = zero;
    let accountUnrealized = zero;
    for (const h of holdings) {
      if (h.valuation.holding.costBasis !== undefined) accountCost = accountCost.plus(h.valuation.holding.costBasis);
      if (h.unrealizedGain !== undefined) accountUnrealized = accountUnrealized.plus(h.unrealizedGain);
      if (h.valuation.value !== undefined) {
        const key = h.valuation.holding.assetClass ?? 'unclassified';
        allocation.set(key, (allocation.get(key) ?? zero).plus(h.valuation.value));
      }
    }
    marketValue = marketValue.plus(accountMarket);
    netContributions = netContributions.plus(net);
    costBasis = costBasis.plus(accountCost);
    unrealizedGain = unrealizedGain.plus(accountUnrealized);
    income = income.plus(flows.income);
    fees = fees.plus(flows.fees);
    if (mode === 'market') {
      marketAdjustment = marketAdjustment.plus(section.holdingsValue.minus(ledgerBalance));
      marketAccountCount += 1;
    } else if (mode === 'partial') {
      partialAccountCount += 1;
    }
    return {
      account: section.account,
      mode,
      ledgerBalance,
      holdingsValue: section.holdingsValue,
      marketValue: accountMarket,
      flows,
      netContributions: net,
      gain,
      gainBp: net.isPositive() ? ratioBasisPoints(gain, net) : null,
      costBasis: accountCost,
      unrealizedGain: accountUnrealized,
      holdings,
    };
  });

  const gain = marketValue.minus(netContributions);
  return {
    currency,
    accounts,
    marketValue,
    netContributions,
    gain,
    gainBp: netContributions.isPositive() ? ratioBasisPoints(gain, netContributions) : null,
    costBasis,
    unrealizedGain,
    income,
    fees,
    allocation: ALLOCATION_ORDER.filter((key) => allocation.has(key))
      .map((assetClass) => ({ assetClass, value: allocation.get(assetClass)! }))
      .sort((a, b) => (a.value.minorUnits === b.value.minorUnits ? 0 : a.value.minorUnits > b.value.minorUnits ? -1 : 1)),
    marketAdjustment,
    marketAccountCount,
    partialAccountCount,
  };
}
