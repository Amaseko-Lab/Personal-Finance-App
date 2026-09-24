import { month, monthEndDate, monthStartDate, shiftMonth, type Month } from '../../domain/budget/month';
import type { Account } from '../../domain/ledger/account';
import { Ledger } from '../../domain/ledger/ledger';
import { HistoricalBalances } from '../../domain/ledger/historical';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import { Money } from '../../domain/money/money';
import type { Store } from '../../store';
import type { OverviewOptions } from '../overview/query';
import { DEFAULT_HISTORY_MONTHS } from '../overview/query';
import {
  toneOf,
  type MoneyTimeSeries,
  type MoneyTimeSeriesPoint,
  type MonthlyFlowPeriod,
  type MonthlyFlowSeries,
} from '../../viz/models';

const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export interface AccountPeriodDelta {
  readonly account: Account;
  readonly opening: Money; // asOfBefore(period.from)
  readonly closing: Money; // asOf(period.to)
  readonly delta: Money; // closing - opening
}

export interface NetWorthPoint {
  readonly point: MoneyTimeSeriesPoint; // the same point as in `history`
  readonly month: Month;
  readonly delta: Money;
  readonly accountDeltas: readonly AccountPeriodDelta[];
}

export interface NetWorthModel {
  readonly month: Month;
  readonly currency: string;
  /** CURRENT book net worth over every cleared date (`Ledger.netWorth()`); label it as today's (RC1 M2). */
  readonly netWorth: Money;
  /** Book net worth through `asOfDate` (the selected month-end), from the historical fold. */
  readonly monthEndNetWorth: Money;
  readonly asOfDate: CalendarDate;
  readonly history: MoneyTimeSeries;
  readonly monthlyFlow: MonthlyFlowSeries;
  readonly points: readonly NetWorthPoint[];
  readonly range: { readonly from: Month; readonly to: Month; readonly months: number };
  readonly earliestFactDate: CalendarDate | undefined;
  readonly hasAnyTransaction: boolean;
}

/** Deterministic account order — must match `OverviewModel.accounts`. */
function compareAccounts(left: Account, right: Account): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

function monthLabel(m: Month): string {
  const year = m.slice(0, 4);
  const monthIndex = Number(m.slice(5, 7));
  return `${MONTH_LABELS[monthIndex - 1]} ${year}`;
}

function monthSequence(selected: Month, count: number): Month[] {
  const out: Month[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(shiftMonth(selected, -i));
  }
  return out;
}

function magnitude(value: Money): Money {
  return value.minorUnits < 0n ? value.negated() : value;
}

/**
 * ONE authoritative fact snapshot for the Net Worth page, composed with the
 * same rules as `loadOverview`: accounts + transactions are read in a single
 * `Promise.all`, the ledger and history fold **once**, and the month series is
 * sampled independently of whether a month has transactions. `points` carries
 * the same `MoneyTimeSeriesPoint` objects as `history.points`, so a renderer
 * can show the value and the period deltas beside each other and they always
 * agree.
 */
export async function loadNetWorth(
  store: Store,
  selectedMonth: string | Month,
  options?: OverviewOptions,
): Promise<NetWorthModel> {
  const asOfMonth = typeof selectedMonth === 'string' ? month(selectedMonth) : selectedMonth;
  const historyMonths = Math.max(1, Math.floor(options?.historyMonths ?? DEFAULT_HISTORY_MONTHS));

  const [accounts, transactions] = await Promise.all([store.accounts.list(), store.transactions.list()]);

  const ledger = Ledger.from(accounts, transactions);
  // The ledger above already validated exactly these facts, so the historical
  // fold reuses it instead of folding the transaction set a second time.
  const historical = HistoricalBalances.fromValidated(ledger, accounts, transactions);
  const currency = ledger.currency;
  const sequence = monthSequence(asOfMonth, historyMonths);
  const orderedAccounts = [...accounts].sort(compareAccounts);

  const historyPoints: MoneyTimeSeriesPoint[] = [];
  const flowPeriods: MonthlyFlowPeriod[] = [];
  const points: NetWorthPoint[] = [];

  for (let i = 0; i < sequence.length; i++) {
    const m = sequence[i]!;
    const from = monthStartDate(m);
    const to = monthEndDate(m);
    const flow = historical.flow(from, to);
    const value = historical.asOf(to).netWorth;
    const point: MoneyTimeSeriesPoint = {
      id: `nw-${m}`,
      date: to,
      label: monthLabel(m),
      value,
      change: value.minus(historical.netWorthBefore(from)),
      sourcePeriod: { from, to },
      tone: toneOf(value),
    };
    historyPoints.push(point);

    // The point's period movement IS its own `change` — one rule, one exact
    // value, so the chart's table and this page's delta row can never disagree.
    const delta = point.change;

    const openingBalances = historical.asOfBefore(from);
    const closing = historical.asOf(to).balances;
    const accountDeltas = orderedAccounts.map((account) => {
      const open = openingBalances.get(account.id) ?? Money.zero(currency);
      const close = closing.get(account.id) ?? Money.zero(currency);
      return { account, opening: open, closing: close, delta: close.minus(open) };
    });

    points.push({ point, month: m, delta, accountDeltas });

    const net = flow.income.plus(flow.expense);
    flowPeriods.push({
      id: `flow-${m}`,
      month: m,
      label: monthLabel(m),
      income: flow.income,
      spending: magnitude(flow.expense),
      net,
      sourcePeriod: { from, to },
      netTone: toneOf(net),
    });
  }

  return {
    month: asOfMonth,
    currency,
    netWorth: ledger.netWorth(),
    monthEndNetWorth: historical.asOf(monthEndDate(asOfMonth)).netWorth,
    asOfDate: monthEndDate(asOfMonth),
    history: {
      id: 'net-worth-history',
      label: 'Net worth',
      unit: 'money',
      currency,
      points: historyPoints,
    },
    monthlyFlow: {
      id: 'monthly-flow',
      label: 'Monthly flow',
      unit: 'money',
      currency,
      periods: flowPeriods,
    },
    points,
    range: {
      from: sequence[0]!,
      to: sequence[sequence.length - 1]!,
      months: historyMonths,
    },
    earliestFactDate: historical.earliestDate(),
    hasAnyTransaction: transactions.length > 0,
  };
}