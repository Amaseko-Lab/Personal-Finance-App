/**
 * Deterministic ledger CSV export.
 *
 * This is an application read boundary: it reuses the transaction screen's
 * authoritative query semantics, serializes exact stored facts, and never reads
 * or writes the Store. Split children replace their parent's exported amount row
 * so a spreadsheet sum cannot double-count the account movement.
 */

import type { Category } from '../../domain/categorization/category';
import type { Account } from '../../domain/ledger/account';
import type { TransactionListItem, TransactionQuery } from './query';
import { queryTransactions } from './query';
import type { Transaction } from '../../domain/ledger/transaction';

export const LEDGER_CSV_HEADER =
  'Date,Account ID,Account,Amount,Currency,Status,Kind,Transaction ID,Row Type,Split Index,Split Count,Category ID,Category,Transfer ID,Counterparty Account ID,Counterparty Account,Memo,Text Safety Escape Applied';

export interface LedgerCsvInput {
  readonly transactions: readonly Transaction[];
  readonly accounts: readonly Account[];
  readonly categories: readonly Category[];
  readonly query: TransactionQuery;
}

interface ExportRow {
  readonly date: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly amount: string;
  readonly currency: string;
  readonly status: string;
  readonly kind: string;
  readonly transactionId: string;
  readonly rowType: 'transaction' | 'split';
  readonly splitIndex: string;
  readonly splitCount: string;
  readonly categoryId: string;
  readonly categoryName: string;
  readonly transferId: string;
  readonly counterpartyAccountId: string;
  readonly counterpartyAccountName: string;
  readonly memo: string;
}

/** A locale-independent filename based on the UTC export calendar date. */
export function ledgerCsvFilename(now: Date): string {
  return `meridian-ledger-${now.toISOString().slice(0, 10)}.csv`;
}

/**
 * Serialize every row matching the supplied screen query. The input query's
 * page/pageSize are deliberately ignored: CSV means the complete filtered set.
 */
export function serializeLedgerCsv(input: LedgerCsvInput): string {
  const categoriesById = new Map(input.categories.map((category) => [category.id, category] as const));
  const fullResult = queryTransactions(input.transactions, input.accounts, {
    ...input.query,
    page: 1,
    pageSize: Math.max(1, input.transactions.length),
  });

  const output = [LEDGER_CSV_HEADER];
  for (const item of fullResult.items) {
    for (const row of exportRows(item, categoriesById)) {
      output.push(serializeRow(row));
    }
  }
  return `${output.join('\n')}\n`;
}

function exportRows(
  item: TransactionListItem,
  categoriesById: ReadonlyMap<string, Category>,
): readonly ExportRow[] {
  const transaction = item.transaction;
  if (transaction.splits.length === 0) {
    return [baseRow(item, transaction, transaction.categoryId ?? '', transaction.amount.toDecimalString(), '', '', categoriesById)];
  }

  return transaction.splits.map((split, index) =>
    baseRow(
      item,
      transaction,
      split.categoryId,
      split.amount.toDecimalString(),
      String(index),
      String(transaction.splits.length),
      categoriesById,
    ),
  );
}

function baseRow(
  item: TransactionListItem,
  transaction: Transaction,
  categoryId: string,
  amount: string,
  splitIndex: string,
  splitCount: string,
  categoriesById: ReadonlyMap<string, Category>,
): ExportRow {
  const category = categoryId === '' ? undefined : categoriesById.get(categoryId);
  const counterparty = item.counterpartyAccount;
  return {
    date: String(transaction.date),
    accountId: transaction.accountId,
    accountName: item.account?.name ?? '',
    amount,
    currency: transaction.amount.currency,
    status: transaction.status,
    kind: transaction.kind,
    transactionId: transaction.id,
    rowType: splitCount === '' ? 'transaction' : 'split',
    splitIndex,
    splitCount,
    categoryId,
    categoryName: category?.name ?? '',
    transferId: transaction.transferId ?? '',
    counterpartyAccountId: counterparty?.id ?? '',
    counterpartyAccountName: counterparty?.name ?? '',
    memo: transaction.memo ?? '',
  };
}

function serializeRow(row: ExportRow): string {
  const textual = [
    row.accountId,
    row.accountName,
    row.transactionId,
    row.categoryId,
    row.categoryName,
    row.transferId,
    row.counterpartyAccountId,
    row.counterpartyAccountName,
    row.memo,
  ];
  const escaped = textual.map(spreadsheetSafeText);
  const escapedApplied = escaped.some((value, index) => value !== textual[index]);
  const cells = [
    row.date,
    escaped[0]!,
    escaped[1]!,
    row.amount,
    row.currency,
    row.status,
    row.kind,
    escaped[2]!,
    row.rowType,
    row.splitIndex,
    row.splitCount,
    escaped[3]!,
    escaped[4]!,
    escaped[5]!,
    escaped[6]!,
    escaped[7]!,
    escaped[8]!,
    escapedApplied ? 'yes' : 'no',
  ];
  return cells.map(csvCell).join(',');
}

/**
 * Formula-looking user or identifier text stays intact in the ledger but gains
 * an apostrophe in CSV, which common spreadsheets interpret as literal text.
 */
function spreadsheetSafeText(value: string): string {
  return /^[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
}

/** RFC4180-compatible field escaping with LF as the record terminator. */
function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
