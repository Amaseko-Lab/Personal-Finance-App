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
  /** Today's book net worth over every cleared date (`Ledger.netWorth()`); label it as today's (F-M2b). */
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
export interface NetWorthOptions extends OverviewOptions {
  /**
   * Start the history at the month of the first cleared record instead of a fixed count
   * (the phone's "All" range). Falls back to `historyMonths` with no records, and never
   * reaches further back than {@link MAX_HISTORY_MONTHS}.
   */
  readonly sinceFirstRecord?: boolean;
}

/** The longest history the page ever folds: fifty years of month-ends. */
export const MAX_HISTORY_MONTHS = 600;

function monthsBetween(from: Month, to: Month): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
}

export async function loadNetWorth(
  store: Store,
  selectedMonth: string | Month,
  options?: NetWorthOptions,
): Promise<NetWorthModel> {
  const asOfMonth = typeof selectedMonth === 'string' ? month(selectedMonth) : selectedMonth;

  const [accounts, transactions] = await Promise.all([store.accounts.list(), store.transactions.list()]);

  const ledger = Ledger.from(accounts, transactions);
  // The ledger above already validated exactly these facts, so the historical
  // fold reuses it instead of folding the transaction set a second time.
  const historical = HistoricalBalances.fromValidated(ledger, accounts, transactions);
  const currency = ledger.currency;
  const earliest = historical.earliestDate();
  const sinceFirst = options?.sinceFirstRecord === true && earliest !== undefined
    ? monthsBetween(month(earliest.slice(0, 7)), asOfMonth) : undefined;
  const historyMonths = Math.min(MAX_HISTORY_MONTHS, Math.max(1, Math.floor(
    sinceFirst !== undefined && sinceFirst > 0 ? sinceFirst : options?.historyMonths ?? DEFAULT_HISTORY_MONTHS)));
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
    const snapshot = historical.asOf(to);
    const value = snapshot.netWorth;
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
    const closing = snapshot.balances;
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
/** The phone's chart ranges (Meridian phone redesign, Net worth screen). */
export type NetWorthRange = '1M' | '6M' | '1Y' | 'All';
export const NET_WORTH_RANGES: readonly NetWorthRange[] = ['1M', '6M', '1Y', 'All'];

export interface NetWorthRangeSummary {
  /** The month-end points in the range, oldest first: one more than the months it spans, so 1M compares two month-ends. */
  readonly series: MoneyTimeSeries;
  /** Last value minus the first value of the range: exact. Zero with fewer than two points. */
  readonly change: Money;
  /** Change as basis points of the first value's size; null when the first value is zero. */
  readonly changeBp: bigint | null;
  readonly highest: MoneyTimeSeriesPoint | undefined;
  readonly lowest: MoneyTimeSeriesPoint | undefined;
}

/**
 * The part of the history a range shows, with its exact change and its highest and lowest
 * month-ends. "All" is every loaded point (load with `sinceFirstRecord` to start at the first record).
 */
export function netWorthRange(history: MoneyTimeSeries, range: NetWorthRange): NetWorthRangeSummary {
  const count = range === '1M' ? 2 : range === '6M' ? 7 : range === '1Y' ? 13 : history.points.length;
  const points = history.points.slice(-count);
  const first = points[0];
  const last = points[points.length - 1];
  const change = first !== undefined && last !== undefined && points.length > 1 ? last.value.minus(first.value) : Money.zero(history.currency);
  const base = first === undefined ? 0n : magnitude(first.value).minorUnits;
  let highest: MoneyTimeSeriesPoint | undefined;
  let lowest: MoneyTimeSeriesPoint | undefined;
  for (const point of points) {
    if (highest === undefined || point.value.minorUnits > highest.value.minorUnits) highest = point;
    if (lowest === undefined || point.value.minorUnits < lowest.value.minorUnits) lowest = point;
  }
  return {
    series: { ...history, points },
    change,
    changeBp: base === 0n || points.length < 2 ? null : (change.minorUnits * 10_000n) / base,
    highest,
    lowest,
  };
}

export type CompositionGroupId = 'portfolio' | 'bank' | 'other' | 'credit';

export interface CompositionGroup {
  readonly id: CompositionGroupId;
  readonly label: string;
  readonly total: Money;
  readonly count: number;
}

/**
 * "What it's made of": the closing balances of a month-end grouped the way the redesign shows
 * them: portfolio (investment accounts), bank accounts (checking, savings, cash), other assets
 * (any other account with a positive balance) and credit cards (credit and other debts, as a
 * negative total). Groups with no account are left out. Sums are exact.
 */
export function netWorthComposition(point: NetWorthPoint, currency: string): CompositionGroup[] {
  const groups = new Map<CompositionGroupId, { total: Money; count: number }>();
  const add = (id: CompositionGroupId, value: Money): void => {
    const current = groups.get(id) ?? { total: Money.zero(currency), count: 0 };
    groups.set(id, { total: current.total.plus(value), count: current.count + 1 });
  };
  for (const { account, closing } of point.accountDeltas) {
    if (account.archived && closing.isZero()) continue;
    const type = account.type;
    if (type === 'investment') add('portfolio', closing);
    else if (type === 'checking' || type === 'savings' || type === 'cash') add('bank', closing);
    else if (type === 'credit' || type === 'liability') add('credit', closing);
    else add('other', closing);
  }
  const labels: Record<CompositionGroupId, string> = { portfolio: 'Portfolio', bank: 'Bank accounts', other: 'Other assets', credit: 'Credit cards and debts' };
  return (['portfolio', 'bank', 'other', 'credit'] as const)
    .filter((id) => groups.has(id))
    .map((id) => ({ id, label: labels[id], total: groups.get(id)!.total, count: groups.get(id)!.count }));
}
