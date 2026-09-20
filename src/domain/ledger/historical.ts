import type { Account } from './account';
import type { Transaction } from './transaction';
import { Ledger } from './ledger';
import type { CalendarDate } from './calendar-date';
import { Money } from '../money/money';

/**
 * Authoritative, derived historical account balances and ordinary flow.
 *
 * The `Ledger` answers *current* and *all-time* questions with a single fold,
 * but history — "what was my net worth at the close of 2026-02-28?" — needs a
 * value at every calendar boundary. This module builds exactly that with **one
 * bounded fold**: cleared transactions are sorted deterministically by
 * (date asc, id asc) and folded once into per-account ascending (date,
 * cumulative) point arrays plus ascending cumulative income/expense prefix
 * arrays. Every query is then a binary search — constant time, never a rescan.
 *
 * The classification rules are the Ledger's, reused verbatim so history can
 * never drift from the authority:
 *   - cleared-only (pending moves the current balance, never history);
 *   - the parent amount moves an account's balance exactly once (a split
 *     transaction's children only classify reporting);
 *   - `income` / `expense` kind totals are signed; opening balances and
 *     transfers never enter income/spending;
 *   - a cross-date transfer's legs are each respected at their own recorded
 *     date, so net worth is transfer-neutral only over a range containing both
 *     legs (never forced onto one logical date).
 *
 * Construction runs `Ledger.from` once, so identity, currency and transfer
 * integrity are validated exactly as for the live ledger.
 */

/** A cleared balance as of the inclusive close of a calendar day. */
export interface ClearedSnapshot {
  readonly date: CalendarDate;
  /** accountId -> cleared balance as of the inclusive end of `date`. Missing accounts are zero. */
  readonly balances: ReadonlyMap<string, Money>;
  readonly netWorth: Money;
}

/** Signed cleared ordinary flow over a closed [from, to] interval. */
export interface OrdinaryFlowPeriod {
  /** Signed sum of cleared ordinary income in the interval. */
  readonly income: Money;
  /** Signed sum of cleared ordinary expense in the interval (negative for net spending). */
  readonly expense: Money;
}

/** One cumulative per-account cleared balance point (internal fold node). */
interface AccountPoint {
  readonly date: CalendarDate;
  readonly balance: bigint;
}

export class HistoricalBalances {
  readonly currency: string;

  private readonly _accounts: readonly Account[];
  private readonly _accountPoints: ReadonlyMap<string, readonly AccountPoint[]>;
  private readonly _events: readonly Transaction[];
  private readonly _incomePrefix: readonly bigint[];
  private readonly _expensePrefix: readonly bigint[];

  private constructor(
    currency: string,
    accounts: readonly Account[],
    accountPoints: ReadonlyMap<string, readonly AccountPoint[]>,
    events: readonly Transaction[],
    incomePrefix: readonly bigint[],
    expensePrefix: readonly bigint[],
  ) {
    this.currency = currency;
    this._accounts = accounts;
    this._accountPoints = accountPoints;
    this._events = events;
    this._incomePrefix = incomePrefix;
    this._expensePrefix = expensePrefix;
  }

  /**
   * Validates the record set (via {@link Ledger.from}) and folds the cleared
   * facts once. Throws the same typed ledger errors as `Ledger.from`.
   *
   * Prefer this entry point when no ledger exists yet. A caller that already
   * holds the validated ledger for exactly these facts must use
   * {@link HistoricalBalances.fromValidated} instead, so the transaction set is
   * folded once rather than twice.
   */
  static from(accounts: readonly Account[], transactions: readonly Transaction[]): HistoricalBalances {
    return HistoricalBalances.fromValidated(Ledger.from(accounts, transactions), accounts, transactions);
  }

  /**
   * Folds facts whose ledger has **already** been validated.
   *
   * `ledger` must be `Ledger.from(accounts, transactions)` for exactly the
   * `accounts` / `transactions` passed here; its currency is adopted and its
   * validation is relied upon rather than repeated. This exists because a load
   * path that needs both a ledger and a history over the same facts (the
   * Overview and Net Worth read models) otherwise folds the transaction set
   * twice for no benefit. It does not weaken validation — the only way to reach
   * it is through a ledger built by `Ledger.from`, which is the validation
   * boundary.
   */
  static fromValidated(
    ledger: Ledger,
    accounts: readonly Account[],
    transactions: readonly Transaction[],
  ): HistoricalBalances {
    // Deterministic total order: date asc, ties break on id asc. Same ordering
    // rule the app's transaction query uses, so identically-dated rows fold in
    // a stable, reproducible order.
    const events = transactions
      .filter((tx) => tx.status === 'cleared')
      .sort((a, b) =>
        a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.id === b.id ? 0 : a.id < b.id ? -1 : 1);

    const accountPoints = new Map<string, AccountPoint[]>();
    const incomePrefix: bigint[] = [0n]; // prefix[i] = sum over events[0..i)
    const expensePrefix: bigint[] = [0n];
    let income = 0n;
    let expense = 0n;

    for (const tx of events) {
      const list = accountPoints.get(tx.accountId) ?? [];
      const previous = list.length > 0 ? list[list.length - 1]!.balance : 0n;
      // The parent amount moves the balance exactly once (children classify).
      list.push({ date: tx.date, balance: previous + tx.amount.minorUnits });
      accountPoints.set(tx.accountId, list);

      switch (tx.kind) {
        case 'income':
          income += tx.amount.minorUnits;
          break;
        case 'expense':
          expense += tx.amount.minorUnits;
          break;
        case 'transfer':
        case 'openingBalance':
          break; // never ordinary flow
      }
      incomePrefix.push(income);
      expensePrefix.push(expense);
    }

    const frozenAccounts = new Map<string, readonly AccountPoint[]>();
    for (const [id, list] of accountPoints) frozenAccounts.set(id, Object.freeze(list));

    return new HistoricalBalances(
      ledger.currency,
      accounts,
      frozenAccounts,
      Object.freeze(events),
      Object.freeze(incomePrefix),
      Object.freeze(expensePrefix),
    );
  }

  /**
   * Inclusive end-of-day snapshot: every cleared transaction dated `<= date`.
   * Every account in the ledger is present (zero where it has no cleared
   * activity up to `date`), so the snapshot always reconciles against
   * `Ledger.clearedBalance` / `Ledger.netWorth()`.
   */
  asOf(date: CalendarDate): ClearedSnapshot {
    const balances = new Map<string, Money>();
    let netWorth = Money.zero(this.currency);
    for (const account of this._accounts) {
      const balance = this._accountBalanceAt(account.id, date, false);
      balances.set(account.id, balance);
      netWorth = netWorth.plus(balance);
    }
    return { date, balances, netWorth };
  }

  /** Cleared balances strictly BEFORE `from` (the close of the previous day). */
  asOfBefore(date: CalendarDate): ReadonlyMap<string, Money> {
    const result = new Map<string, Money>();
    for (const account of this._accounts) {
      result.set(account.id, this._accountBalanceAt(account.id, date, true));
    }
    return result;
  }

  /**
   * Total net worth strictly before `date` (the close of the previous day).
   *
   * The movement during a period is `asOf(period.to).netWorth - netWorthBefore(period.from)`,
   * which is how the application read models derive each point's exact change —
   * the visualization layer never performs that subtraction itself.
   */
  netWorthBefore(date: CalendarDate): Money {
    let total = Money.zero(this.currency);
    for (const account of this._accounts) {
      total = total.plus(this._accountBalanceAt(account.id, date, true));
    }
    return total;
  }

  /** Per-account cleared movement over `[from, to]` inclusive: asOf(to) - asOfBefore(from). */
  delta(from: CalendarDate, to: CalendarDate): ReadonlyMap<string, Money> {
    const closing = this.asOf(to).balances;
    const opening = this.asOfBefore(from);
    const result = new Map<string, Money>();
    for (const account of this._accounts) {
      result.set(
        account.id,
        (closing.get(account.id) ?? Money.zero(this.currency)).minus(
          opening.get(account.id) ?? Money.zero(this.currency),
        ),
      );
    }
    return result;
  }

  /** Signed cleared ordinary income/expense over `[from, to]` inclusive. */
  flow(from: CalendarDate, to: CalendarDate): OrdinaryFlowPeriod {
    const lo = this._lowerBound(from); // first event date >= from
    const hi = this._upperBound(to); // first event date > to
    const income = this._incomePrefix[hi]! - this._incomePrefix[lo]!;
    const expense = this._expensePrefix[hi]! - this._expensePrefix[lo]!;
    return {
      income: Money.fromMinorUnits(income, this.currency),
      expense: Money.fromMinorUnits(expense, this.currency),
    };
  }

  /** Distinct cleared transaction dates, ascending. */
  clearedDates(): readonly CalendarDate[] {
    const out: CalendarDate[] = [];
    for (const event of this._events) {
      const last = out[out.length - 1];
      if (last === undefined || last !== event.date) out.push(event.date);
    }
    return out;
  }

  /** Earliest cleared transaction date, or undefined when there are none. */
  earliestDate(): CalendarDate | undefined {
    return this._events[0]?.date;
  }

  /**
   * Binary search for the last per-account point at/before `date` (inclusive,
   * or strictly before when `strictBefore`). `lo` is the last known-good index,
   * `hi` the first too-late index.
   */
  private _accountBalanceAt(accountId: string, date: CalendarDate, strictBefore: boolean): Money {
    const points = this._accountPoints.get(accountId);
    if (points === undefined || points.length === 0) return Money.zero(this.currency);
    let lo = -1;
    let hi = points.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      const pointDate = points[mid]!.date;
      const ok = strictBefore ? pointDate < date : pointDate <= date;
      if (ok) lo = mid;
      else hi = mid;
    }
    if (lo === -1) return Money.zero(this.currency);
    return Money.fromMinorUnits(points[lo]!.balance, this.currency);
  }

  /** First event index with `events[i].date >= from`. */
  private _lowerBound(from: CalendarDate): number {
    let lo = 0;
    let hi = this._events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this._events[mid]!.date < from) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** First event index with `events[i].date > to`. */
  private _upperBound(to: CalendarDate): number {
    let lo = 0;
    let hi = this._events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this._events[mid]!.date <= to) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}