import { Money } from '../money/money';
import { DEFAULT_CURRENCY } from '../money/currency';
import type { Account } from './account';
import type { Transaction } from './transaction';
import {
  DuplicateAccountIdError,
  DuplicateTransactionIdError,
  IncompatibleCurrencyError,
  InvalidTransferError,
  UnknownAccountError,
} from './errors';

/**
 * The authoritative, framework-independent ledger and reporting layer.
 *
 * The `Ledger` is a pure calculation over an immutable set of accounts and
 * transactions. It is **derivation-based**: every query value (balances, net
 * worth, income, spending, category totals) is recomputed from the provided
 * authoritative records. No calculated balance is stored on a transaction or
 * account, so editing or deleting a record merely changes the input set and the
 * next fold produces the correct result — there is nothing to "fix" by hand
 * (FINANCIAL_ENGINE.md invariant #3/#8).
 *
 * ## Construction is the validation boundary
 *
 * `Ledger.from(accounts, transactions)` validates the whole set up front and
 * throws a typed error rather than producing misleading reports from broken
 * data. It enforces:
 *   - unique account ids and unique transaction ids (identity integrity);
 *   - every transaction references an existing account;
 *   - MVP single-currency: all accounts share one currency and every
 *     transaction's currency matches its account;
 *   - every transfer links **exactly two** legs on different accounts whose
 *     amounts reconcile to zero (net-worth neutral).
 *
 * ## Pending vs cleared
 *
 * Pending transactions are included in the *current* account balance (money is
 * moving) but are excluded from the cleared balance and from **all**
 * authoritative reporting derived here (net worth, ordinary income, ordinary
 * spending, category spending). This is a deliberate, tested decision.
 *
 * ## Reporting conventions
 *
 * Balances and net worth are **signed** Money; income/spending/category totals
 * are reported as **non-negative magnitudes**.
 */
export interface TransferPair {
  readonly transferId: string;
  readonly sourceTransactionId: string;
  readonly targetTransactionId: string;
  readonly sourceAccountId: string;
  readonly targetAccountId: string;
}

export class Ledger {
  /** The single aggregated currency of this ledger (MVP single-currency). */
  readonly currency: string;

  private readonly _accountsById: ReadonlyMap<string, Account>;
  private readonly _currentBalances: ReadonlyMap<string, Money>;
  private readonly _clearedBalances: ReadonlyMap<string, Money>;
  private readonly _ordinaryIncome: Money;
  private readonly _ordinaryExpense: Money; // signed (negative for net spending)
  private readonly _categorySpending: ReadonlyMap<string, Money>;
  /**
   * Cleared expense category spending bucketed by calendar month
   * (`YYYY-MM`), then by categoryId. This is an additive, month-scoped view of
   * the same derivation that `categorySpending` exposes all-time: it is built
   * in the exact same single fold, reusing its classification (expense-only,
   * splits classify, transfers/income/opening-balance excluded, cleared-only),
   * so the budget engine never re-classifies transactions itself.
   */
  private readonly _categorySpendingByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>;
  /**
   * The same month/category buckets as `_categorySpendingByMonth`, kept
   * **signed** as net spending (the negated signed expense sum: a charge is
   * positive, a net refund negative), plus a per-month bucket for un-split
   * expenses with no category. Built in the same fold, so the buckets and the
   * uncategorized amount sum exactly to the month's net ordinary spending.
   */
  private readonly _categoryNetSpendingByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>;
  private readonly _uncategorizedNetSpendingByMonth: ReadonlyMap<string, Money>;
  /**
   * Roadmap Stage 14: cleared ordinary income bucketed by calendar month then
   * category, **signed** as recorded (income is positive; a clawback recorded as
   * negative income stays negative), plus a per-month bucket for un-split income
   * with no category. Built in the same fold with the same classification rule
   * as spending (split children classify, the parent never counts twice), so a
   * month's buckets sum exactly to its cleared ordinary income.
   */
  private readonly _categoryIncomeByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>;
  private readonly _uncategorizedIncomeByMonth: ReadonlyMap<string, Money>;
  private readonly _transferInflow: Money;
  private readonly _transferOutflow: Money; // magnitude
  private readonly _transferPairs: readonly TransferPair[];

  private constructor(
    accountsById: ReadonlyMap<string, Account>,
    currentBalances: ReadonlyMap<string, Money>,
    clearedBalances: ReadonlyMap<string, Money>,
    ordinaryIncome: Money,
    ordinaryExpense: Money,
    categorySpending: ReadonlyMap<string, Money>,
    categorySpendingByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>,
    categoryNetSpendingByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>,
    uncategorizedNetSpendingByMonth: ReadonlyMap<string, Money>,
    categoryIncomeByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>,
    uncategorizedIncomeByMonth: ReadonlyMap<string, Money>,
    transferInflow: Money,
    transferOutflow: Money,
    transferPairs: readonly TransferPair[],
  ) {
    this.currency = [...accountsById.values()][0]?.currency ?? DEFAULT_CURRENCY;
    this._accountsById = accountsById;
    this._currentBalances = currentBalances;
    this._clearedBalances = clearedBalances;
    this._ordinaryIncome = ordinaryIncome;
    this._ordinaryExpense = ordinaryExpense;
    this._categorySpending = categorySpending;
    this._categorySpendingByMonth = categorySpendingByMonth;
    this._categoryNetSpendingByMonth = categoryNetSpendingByMonth;
    this._uncategorizedNetSpendingByMonth = uncategorizedNetSpendingByMonth;
    this._categoryIncomeByMonth = categoryIncomeByMonth;
    this._uncategorizedIncomeByMonth = uncategorizedIncomeByMonth;
    this._transferInflow = transferInflow;
    this._transferOutflow = transferOutflow;
    this._transferPairs = transferPairs;
  }

  /**
   * Validates the record set and returns a {@link Ledger} with every derived
   * value pre-folded. Throws a typed {@link LedgerError} subclass on any invalid
   * or ambiguous state (duplicate ids, unknown account, incompatible currency,
   * malformed transfer).
   */
  static from(accounts: readonly Account[], transactions: readonly Transaction[]): Ledger {
    const accountsById = new Map<string, Account>();
    for (const account of accounts) {
      if (accountsById.has(account.id)) {
        throw new DuplicateAccountIdError(account.id);
      }
      accountsById.set(account.id, account);
    }

    // MVP single-currency ledger: every account must share a currency so that
    // summing balances/net worth across accounts is well-defined.
    if (accountsById.size > 0) {
      const first = accounts[0]!;
      for (const account of accounts) {
        if (account.currency !== first.currency) {
          throw new IncompatibleCurrencyError(
            `ledger aggregates accounts with mixed currencies ('${first.currency}' vs '${account.currency}'); MVP is single-currency`,
          );
        }
      }
    }

    const txnIds = new Set<string>();
    for (const tx of transactions) {
      if (txnIds.has(tx.id)) throw new DuplicateTransactionIdError(tx.id);
      txnIds.add(tx.id);
      const account = accountsById.get(tx.accountId);
      if (account === undefined) throw new UnknownAccountError(tx.accountId);
      if (tx.amount.currency !== account.currency) {
        throw new IncompatibleCurrencyError(
          `transaction '${tx.id}' currency '${tx.amount.currency}' does not match its account '${tx.accountId}' currency '${account.currency}'`,
        );
      }
    }

    const transferPairs = validateTransfers(transactions);
    const derived = fold(transactions, ledgerCurrency(accountsById));

    return new Ledger(
      accountsById,
      derived.currentBalances,
      derived.clearedBalances,
      derived.ordinaryIncome,
      derived.ordinaryExpense,
      derived.categorySpending,
      derived.categorySpendingByMonth,
      derived.categoryNetSpendingByMonth,
      derived.uncategorizedNetSpendingByMonth,
      derived.categoryIncomeByMonth,
      derived.uncategorizedIncomeByMonth,
      derived.transferInflow,
      derived.transferOutflow,
      transferPairs,
    );
  }

  // --- Queries -----------------------------------------------------------------

  private requireAccount(accountId: string): Account {
    const account = this._accountsById.get(accountId);
    if (account === undefined) throw new UnknownAccountError(accountId);
    return account;
  }

  /**
   * Current account balance — the sum of ALL transactions on the account,
   * including pending. This is the live balance you actually have/owe.
   */
  accountBalance(accountId: string): Money {
    this.requireAccount(accountId);
    return this._currentBalances.get(accountId) ?? Money.zero(this.currency);
  }

  /** Cleared account balance — pending transactions are excluded. */
  clearedBalance(accountId: string): Money {
    this.requireAccount(accountId);
    return this._clearedBalances.get(accountId) ?? Money.zero(this.currency);
  }

  /**
   * Total net worth across all included accounts = sum of cleared balances.
   * Because internal transfer legs net to zero and never create income/spending,
   * a transfer does not move net worth.
   */
  netWorth(): Money {
    let total = Money.zero(this.currency);
    for (const account of this._accountsById.values()) {
      total = total.plus(this.clearedBalance(account.id));
    }
    return total;
  }

  /** Ordinary (cleared) income, a non-negative magnitude. */
  ordinaryIncome(): Money {
    return this._ordinaryIncome;
  }

  /** Ordinary (cleared) spending, reported as a non-negative magnitude. */
  ordinarySpending(): Money {
    return this._ordinaryExpense.minorUnits < 0n
      ? this._ordinaryExpense.negated()
      : this._ordinaryExpense;
  }

  /** Sum of cleared transfer legs moving money *into* accounts (magnitude). */
  transferInflow(): Money {
    return this._transferInflow;
  }

  /** Sum of cleared transfer legs moving money *out of* accounts (magnitude). */
  transferOutflow(): Money {
    return this._transferOutflow;
  }

  /** Spending in one category, derived from splits (and un-split category amounts), non-negative. */
  categorySpending(categoryId: string): Money {
    return this._categorySpending.get(categoryId) ?? Money.zero(this.currency);
  }

  /** Per-category spending totals as a read-only map (values are non-negative). */
  categorySpendingTotals(): ReadonlyMap<string, Money> {
    return this._categorySpending;
  }

  /**
   * Spending in one category for one calendar month (`YYYY-MM`), derived from
   * the same ledger classification as `categorySpending` (cleared expense
   * splits / un-split categories; transfers, income and opening balances
   * excluded). Non-negative magnitude. Returns zero for any month or category
   * with no cleared expense.
   */
  categorySpendingByMonth(categoryId: string, month: string): Money {
    return this._categorySpendingByMonth.get(month)?.get(categoryId) ?? Money.zero(this.currency);
  }

  /**
   * Signed net spending per category for one calendar month (`YYYY-MM`): the
   * negated signed sum of the same cleared-expense classification as
   * `categorySpendingByMonth` (a charge is positive, a net refund negative, an
   * exact net of zero is kept). Categories with no cleared expense that month
   * are absent. Together with {@link uncategorizedNetSpendingForMonth} the
   * values sum exactly to the month's net ordinary spending.
   */
  categoryNetSpendingForMonth(month: string): ReadonlyMap<string, Money> {
    return this._categoryNetSpendingByMonth.get(month) ?? new Map<string, Money>();
  }

  /**
   * Signed net spending of un-split cleared expenses that carry no category, for
   * one calendar month (`YYYY-MM`). Zero when there are none.
   */
  uncategorizedNetSpendingForMonth(month: string): Money {
    return this._uncategorizedNetSpendingByMonth.get(month) ?? Money.zero(this.currency);
  }

  /**
   * Signed cleared ordinary income per category for one calendar month
   * (`YYYY-MM`), classified exactly like spending (split children classify).
   * Categories with no cleared income that month are absent. Together with
   * {@link uncategorizedIncomeForMonth} the values sum exactly to the month's
   * cleared ordinary income.
   */
  categoryIncomeForMonth(month: string): ReadonlyMap<string, Money> {
    return this._categoryIncomeByMonth.get(month) ?? new Map<string, Money>();
  }

  /** Signed cleared income of un-split income rows with no category, for one month. Zero when none. */
  uncategorizedIncomeForMonth(month: string): Money {
    return this._uncategorizedIncomeByMonth.get(month) ?? Money.zero(this.currency);
  }

  /**
   * The category ids that have any cleared expense in the given calendar month
   * (`YYYY-MM`). Used by the budget engine to know which categories are active
   * in a month even when they have no budget assignment.
   */
  categoryIdsSpendingInMonth(month: string): readonly string[] {
    const inner = this._categorySpendingByMonth.get(month);
    return inner === undefined ? [] : [...inner.keys()];
  }

  /** The validated transfer relationships in this ledger. */
  transfers(): readonly TransferPair[] {
    return this._transferPairs;
  }
}

// --- Module helpers -------------------------------------------------------------

function ledgerCurrency(accountsById: ReadonlyMap<string, Account>): string {
  return [...accountsById.values()][0]?.currency ?? DEFAULT_CURRENCY;
}

function validateTransfers(transactions: readonly Transaction[]): TransferPair[] {
  const byGroup = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    if (tx.transferId === undefined) {
      if (tx.kind === 'transfer') {
        throw new InvalidTransferError(
          `transaction '${tx.id}' is kind 'transfer' but has no transferId`,
        );
      }
      continue;
    }
    if (tx.kind !== 'transfer') {
      throw new InvalidTransferError(
        `transaction '${tx.id}' carries transferId '${tx.transferId}' but is not kind 'transfer'`,
      );
    }
    const group = byGroup.get(tx.transferId) ?? [];
    group.push(tx);
    byGroup.set(tx.transferId, group);
  }

  const pairs: TransferPair[] = [];
  for (const [transferId, legs] of byGroup) {
    if (legs.length !== 2) {
      throw new InvalidTransferError(
        `transfer '${transferId}' must link exactly two legs (found ${legs.length})`,
      );
    }
    const a = legs[0]!;
    const b = legs[1]!;
    if (a.accountId === b.accountId) {
      throw new InvalidTransferError(
        `transfer '${transferId}' legs must be on different accounts (both on '${a.accountId}')`,
      );
    }
    if (a.amount.currency !== b.amount.currency) {
      throw new InvalidTransferError(
        `transfer '${transferId}' legs have mismatched currencies ('${a.amount.currency}' vs '${b.amount.currency}')`,
      );
    }
    if (!a.amount.plus(b.amount).isZero()) {
      throw new InvalidTransferError(
        `transfer '${transferId}' legs do not reconcile to zero (${a.amount.toDecimalString()} and ${b.amount.toDecimalString()})`,
      );
    }
    // Determine which leg is out (-) and which is in (+).
    const [sourceLeg, targetLeg] = a.amount.isNegative() ? [a, b] : [b, a];
    pairs.push({
      transferId,
      sourceTransactionId: sourceLeg.id,
      targetTransactionId: targetLeg.id,
      sourceAccountId: sourceLeg.accountId,
      targetAccountId: targetLeg.accountId,
    });
  }
  return pairs;
}

// --- Derivation (single pass) ---------------------------------------------------

interface FoldResult {
  readonly currentBalances: ReadonlyMap<string, Money>;
  readonly clearedBalances: ReadonlyMap<string, Money>;
  readonly ordinaryIncome: Money;
  readonly ordinaryExpense: Money;
  readonly categorySpending: ReadonlyMap<string, Money>;
  readonly categorySpendingByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>;
  readonly categoryNetSpendingByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>;
  readonly uncategorizedNetSpendingByMonth: ReadonlyMap<string, Money>;
  readonly categoryIncomeByMonth: ReadonlyMap<string, ReadonlyMap<string, Money>>;
  readonly uncategorizedIncomeByMonth: ReadonlyMap<string, Money>;
  readonly transferInflow: Money;
  readonly transferOutflow: Money;
}

function fold(transactions: readonly Transaction[], currency: string): FoldResult {
  const current = new Map<string, bigint>();
  const cleared = new Map<string, bigint>();
  const category = new Map<string, bigint>();
  const categoryByMonth = new Map<string, Map<string, bigint>>();
  const uncategorizedByMonth = new Map<string, bigint>();
  const incomeByMonth = new Map<string, Map<string, bigint>>();
  const uncategorizedIncomeByMonth = new Map<string, bigint>();
  let income = 0n;
  let expense = 0n;
  let inflow = 0n;
  let outflow = 0n;

  for (const tx of transactions) {
    // The parent amount moves the account balance exactly once (even when the
    // transaction carries split legs — the children only classify reporting).
    current.set(tx.accountId, (current.get(tx.accountId) ?? 0n) + tx.amount.minorUnits);

    if (tx.status !== 'cleared') continue; // pending: only current balance, below

    cleared.set(tx.accountId, (cleared.get(tx.accountId) ?? 0n) + tx.amount.minorUnits);

    switch (tx.kind) {
      case 'income':
        income += tx.amount.minorUnits;
        break;
      case 'expense':
        expense += tx.amount.minorUnits;
        break;
      case 'transfer':
        if (tx.amount.isPositive()) inflow += tx.amount.minorUnits;
        else if (tx.amount.isNegative()) outflow += -tx.amount.minorUnits;
        break;
      case 'openingBalance':
        break; // counts toward balances/net worth only, never income/spending
    }

    // Income classification (roadmap Stage 14) — the same rule as spending:
    // split children classify, an un-split row maps from its own categoryId,
    // otherwise the month's uncategorized bucket. Signed as recorded.
    if (tx.kind === 'income') {
      const incomeMonth = tx.date.slice(0, 7);
      const add = (categoryId: string, amount: bigint) => {
        let monthly = incomeByMonth.get(incomeMonth);
        if (monthly === undefined) {
          monthly = new Map<string, bigint>();
          incomeByMonth.set(incomeMonth, monthly);
        }
        monthly.set(categoryId, (monthly.get(categoryId) ?? 0n) + amount);
      };
      if (tx.splits.length > 0) {
        for (const split of tx.splits) add(split.categoryId, split.amount.minorUnits);
      } else if (tx.categoryId !== undefined) {
        add(tx.categoryId, tx.amount.minorUnits);
      } else {
        uncategorizedIncomeByMonth.set(incomeMonth, (uncategorizedIncomeByMonth.get(incomeMonth) ?? 0n) + tx.amount.minorUnits);
      }
    }

    // Category (reporting) classification — expensed categories only. Transfers
    // and opening balances have no category; income is reported on the income
    // axis, never as "category spending". A split transaction's *children*
    // classify; an un-split expense maps from its own categoryId. The parent is
    // never double counted because exactly one of these two paths runs.
    if (tx.kind !== 'expense') continue;
    // The spending's calendar month `YYYY-MM` (from a validated CalendarDate,
    // so the slice is always a well-formed month prefix).
    const month = tx.date.slice(0, 7);
    const accumulate = (categoryId: string, amount: bigint) => {
      category.set(categoryId, (category.get(categoryId) ?? 0n) + amount);
      let monthly = categoryByMonth.get(month);
      if (monthly === undefined) {
        monthly = new Map<string, bigint>();
        categoryByMonth.set(month, monthly);
      }
      monthly.set(categoryId, (monthly.get(categoryId) ?? 0n) + amount);
    };
    if (tx.splits.length > 0) {
      for (const split of tx.splits) {
        accumulate(split.categoryId, split.amount.minorUnits);
      }
    } else if (tx.categoryId !== undefined) {
      accumulate(tx.categoryId, tx.amount.minorUnits);
    } else {
      uncategorizedByMonth.set(month, (uncategorizedByMonth.get(month) ?? 0n) + tx.amount.minorUnits);
    }
  }

  return {
    currentBalances: toMoneyMap(current, currency),
    clearedBalances: toMoneyMap(cleared, currency),
    ordinaryIncome: Money.fromMinorUnits(income, currency),
    ordinaryExpense: Money.fromMinorUnits(expense, currency),
    categorySpending: toMoneyMapMagnitude(category, currency),
    categorySpendingByMonth: toMoneyMapByMonthMagnitude(categoryByMonth, currency),
    categoryNetSpendingByMonth: new Map(
      [...categoryByMonth].map(([month, inner]) => [month, toMoneyMapNegated(inner, currency)]),
    ),
    uncategorizedNetSpendingByMonth: toMoneyMapNegated(uncategorizedByMonth, currency),
    categoryIncomeByMonth: new Map(
      [...incomeByMonth].map(([month, inner]) => [month, toMoneyMap(inner, currency)]),
    ),
    uncategorizedIncomeByMonth: toMoneyMap(uncategorizedIncomeByMonth, currency),
    transferInflow: Money.fromMinorUnits(inflow, currency),
    transferOutflow: Money.fromMinorUnits(outflow, currency),
  };
}

function toMoneyMap(
  values: ReadonlyMap<string, bigint>,
  currency: string,
): ReadonlyMap<string, Money> {
  return new Map([...values].map(([id, v]) => [id, Money.fromMinorUnits(v, currency)]));
}

function toMoneyMapMagnitude(
  values: ReadonlyMap<string, bigint>,
  currency: string,
): ReadonlyMap<string, Money> {
  return new Map(
    [...values].map(([id, v]) => [id, Money.fromMinorUnits(v < 0n ? -v : v, currency)]),
  );
}

/** Net spending: the negated signed expense sum (a charge becomes positive). */
function toMoneyMapNegated(
  values: ReadonlyMap<string, bigint>,
  currency: string,
): ReadonlyMap<string, Money> {
  return new Map([...values].map(([id, v]) => [id, Money.fromMinorUnits(-v, currency)]));
}

function toMoneyMapByMonthMagnitude(
  values: ReadonlyMap<string, ReadonlyMap<string, bigint>>,
  currency: string,
): ReadonlyMap<string, ReadonlyMap<string, Money>> {
  return new Map(
    [...values].map(([month, inner]) => [month, toMoneyMapMagnitude(inner, currency)]),
  );
}