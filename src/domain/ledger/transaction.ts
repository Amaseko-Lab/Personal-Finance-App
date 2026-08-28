import { Money } from '../money/money';
import { calendarDate, type CalendarDate } from './calendar-date';
import { InvalidSplitError, InvalidTransactionError } from './errors';

/**
 * The explicit financial classification of a transaction.
 *
 * **Financial meaning is never inferred from the sign of an amount.** A positive
 * amount could be salary income, a transfer received, a refund, or a
 * reimbursement; a negative amount could be an expense, a transfer sent, or a
 * credit-card payment. The engine distinguishes these via the explicit `kind`
 * (section 4 of the Stage 1B brief).
 *
 * This is the *smallest extensible* set needed for Stage 1B:
 *   - `income`  — ordinary earnings (e.g. salary); counts toward ordinary income.
 *   - `expense` — ordinary spending (e.g. groceries); counts toward ordinary spending.
 *   - `transfer`— an internal account-to-account movement; **never** income or
 *     spending, and never changes net worth. Paired with a `transferId`.
 *   - `openingBalance` — the initial sum already in an account; affects account
 *     balance and net worth but is **not** income.
 *
 * Later concepts (refund, reimbursement, credit-card payment, adjustment) can be
 * represented without redesigning every transaction: they are ordinary
 * income/expense with the same sign convention, optionally refined by
 * provenance metadata. We deliberately do **not** enumerate them speculatively.
 */
export type TransactionKind = 'income' | 'expense' | 'transfer' | 'openingBalance';

/**
 * Settlement status of a transaction.
 *
 *   - `pending`  — has been recorded but not yet settled by the bank.
 *   - `cleared`  — settled / authoritative.
 *
 * See the ledger model for exactly what pending and cleared affect: pending
 * transactions count toward the *current* account balance but are excluded from
 * the cleared balance and from all authoritative reporting (net worth, ordinary
 * income/spending, category spending).
 */
export type TransactionStatus = 'pending' | 'cleared';

/** A single category leg of a split transaction. */
export interface TransactionSplit {
  readonly categoryId: string;
  /** Same currency and (typically) same sign as the parent. */
  readonly amount: Money;
}

export interface Transaction {
  readonly id: string;
  /** The account this transaction's parent amount moves. */
  readonly accountId: string;
  /** Calendar date, `YYYY-MM-DD` — never a timezone-dependent timestamp. */
  readonly date: CalendarDate;
  /** The net amount of the whole transaction (the parent amount). */
  readonly amount: Money;
  readonly status: TransactionStatus;
  readonly kind: TransactionKind;
  /**
   * Category split legs, if any. When present, the parent `amount` affects the
   * account balance exactly once and the children determine category
   * (reporting) classification.
   */
  readonly splits: readonly TransactionSplit[];
  /**
   * For an *un-split* transaction, the category it maps to for reporting.
   * Must be absent when `splits` is non-empty (the children carry the
   * categories) and absent for `transfer`/`openingBalance`.
   */
  readonly categoryId?: string;
  /**
   * For a `transfer`-kind transaction, the shared id linking this leg to its
   * paired leg on another account. Exactly two transactions share one id.
   */
  readonly transferId?: string;
  /** Optional human memo / description (display only, never authoritative math). */
  readonly memo?: string;
}

export interface CreateTransactionInput {
  readonly id: string;
  readonly accountId: string;
  readonly date: string | CalendarDate;
  readonly amount: Money;
  readonly kind: TransactionKind;
  readonly status?: TransactionStatus;
  readonly splits?: readonly TransactionSplit[];
  readonly categoryId?: string;
  readonly transferId?: string;
  readonly memo?: string;
}

const KINDS: readonly TransactionKind[] = ['income', 'expense', 'transfer', 'openingBalance'];
const STATUSES: readonly TransactionStatus[] = ['pending', 'cleared'];

/**
 * Constructs a {@link Transaction} value, enforcing the intra-record invariants
 * that do not depend on the rest of the ledger:
 *
 *   - id / accountId are non-empty; status and kind are valid.
 *   - A split transaction (non-empty `splits`) must NOT carry its own
 *     `categoryId` (the children own the categories), must not be a transfer or
 *     carry a `transferId`, and its children must reconcile **exactly** to the
 *     parent amount in the same currency.
 *   - A `transfer` leg must not carry a category (it is not a classified
 *     spending/income line).
 *   - An `openingBalance` transaction must not carry a category.
 *
 * Cross-record invariants (unique ids, account existence, currency-vs-account,
 * transfer pairing) are enforced by {@link Ledger.from}.
 */
export function createTransaction(input: CreateTransactionInput): Transaction {
  if (!input.id || !input.accountId) {
    throw new InvalidTransactionError('a transaction requires a non-empty id and accountId');
  }
  if (!KINDS.includes(input.kind)) {
    throw new InvalidTransactionError(`invalid transaction kind '${input.kind}'`);
  }
  const status = input.status ?? 'cleared';
  if (!STATUSES.includes(status)) {
    throw new InvalidTransactionError(`invalid transaction status '${input.status}' ('${status}')`);
  }
  const date: CalendarDate =
    typeof input.date === 'string' ? calendarDate(input.date) : input.date;
  const splits = input.splits ?? [];

  if (splits.length > 0) {
    if (input.categoryId !== undefined) {
      throw new InvalidSplitError('a split transaction cannot also carry its own categoryId');
    }
    if (input.transferId !== undefined) {
      throw new InvalidSplitError('a transfer leg cannot also carry split legs');
    }
    if (input.kind === 'transfer') {
      throw new InvalidSplitError('a transfer transaction cannot be a split transaction');
    }
    let sum = Money.zero(input.amount.currency);
    for (const split of splits) {
      if (!split.categoryId) {
        throw new InvalidSplitError('a split requires a non-empty categoryId');
      }
      if (split.amount.currency !== input.amount.currency) {
        throw new InvalidSplitError(
          `split '${split.categoryId}' currency does not match the parent transaction`,
        );
      }
      sum = sum.plus(split.amount);
    }
    if (!sum.equals(input.amount)) {
      throw new InvalidSplitError(
        `sum of splits (${sum.toDecimalString()}) does not reconcile to the parent amount (${input.amount.toDecimalString()})`,
      );
    }
  } else if (input.kind === 'transfer' && input.categoryId !== undefined) {
    throw new InvalidTransactionError('a transfer leg cannot carry a category');
  } else if (input.kind === 'openingBalance' && input.categoryId !== undefined) {
    throw new InvalidTransactionError('an opening-balance transaction cannot carry a category');
  }

  const transaction: Transaction = {
    id: input.id,
    accountId: input.accountId,
    date,
    amount: input.amount,
    status,
    kind: input.kind,
    splits,
    ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
    ...(input.transferId !== undefined ? { transferId: input.transferId } : {}),
    ...(input.memo !== undefined ? { memo: input.memo } : {}),
  };
  return transaction;
}