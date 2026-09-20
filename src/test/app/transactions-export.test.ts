import { describe, expect, it } from 'vitest';
import { createCategory, type Category } from '../../domain/categorization/category';
import { createAccount, type Account } from '../../domain/ledger/account';
import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money/money';
import { parseCsv } from '../../import/csv';
import {
  LEDGER_CSV_HEADER,
  ledgerCsvFilename,
  serializeLedgerCsv,
} from '../../app/transactions/export';
import { DEFAULT_QUERY, type TransactionQuery } from '../../app/transactions/query';

const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');

const accounts: readonly Account[] = [
  createAccount({ id: 'acc-checking', name: 'Checking', type: 'checking' }),
  createAccount({ id: 'acc-savings', name: 'Savings', type: 'savings' }),
  createAccount({ id: '=acc-formula', name: '=Formula account', type: 'cash' }),
];

const categories: readonly Category[] = [
  createCategory({ id: 'cat-groceries', name: 'Groceries' }),
  createCategory({ id: 'cat-dining', name: 'Dining' }),
  createCategory({ id: 'cat-fun', name: '娱乐' }),
  createCategory({ id: 'cat-formula', name: '=Formula category' }),
];

const transactions: readonly Transaction[] = [
  createTransaction({
    id: 't-income', accountId: 'acc-checking', date: '2026-08-01', amount: usd('5000.00'),
    kind: 'income', categoryId: 'cat-groceries', memo: 'Coffee, Inc. "quoted"\n第二行',
  }),
  createTransaction({
    id: 't-open', accountId: 'acc-checking', date: '2026-08-02', amount: usd('12345678901234567890.12'),
    kind: 'openingBalance', status: 'pending', memo: 'Opening',
  }),
  createTransaction({
    id: 't-transfer-out', accountId: 'acc-checking', date: '2026-08-03', amount: usd('-1000.00'),
    kind: 'transfer', transferId: 'tr-1', memo: 'Move to savings',
  }),
  createTransaction({
    id: 't-transfer-in', accountId: 'acc-savings', date: '2026-08-04', amount: usd('1000.00'),
    kind: 'transfer', transferId: 'tr-1', memo: 'Move to savings',
  }),
  createTransaction({
    id: 't-split', accountId: 'acc-checking', date: '2026-08-05', amount: usd('-100.00'),
    kind: 'expense', memo: '@Dinner', splits: [
      { categoryId: 'cat-dining', amount: usd('-60.00') },
      { categoryId: 'cat-fun', amount: usd('-40.00') },
    ],
  }),
  createTransaction({
    id: 't-formula', accountId: '=acc-formula', date: '2026-08-06', amount: usd('-1.01'),
    kind: 'expense', categoryId: 'cat-formula', memo: '=HYPERLINK("https://example.test")',
  }),
];

function query(patch: Partial<TransactionQuery> = {}): TransactionQuery {
  return { ...DEFAULT_QUERY, ...patch };
}

function parsedRows(csv: string): readonly (readonly string[])[] {
  return parseCsv(csv).rows.map((row) => row.fields);
}

describe('ledger CSV serializer', () => {
  it('locks the exact header, LF terminator, and deterministic UTC filename', () => {
    const csv = serializeLedgerCsv({ transactions: [], accounts, categories, query: query() });

    expect(LEDGER_CSV_HEADER).toBe(
      'Date,Account ID,Account,Amount,Currency,Status,Kind,Transaction ID,Row Type,Split Index,Split Count,Category ID,Category,Transfer ID,Counterparty Account ID,Counterparty Account,Memo,Text Safety Escape Applied',
    );
    expect(csv).toBe(`${LEDGER_CSV_HEADER}\n`);
    expect(csv.includes('\r')).toBe(false);
    expect(ledgerCsvFilename(new Date('2026-09-20T23:59:59-08:00'))).toBe('meridian-ledger-2026-09-21.csv');
  });

  it('emits the complete filtered set in authoritative order, not only the visible page', () => {
    const csv = serializeLedgerCsv({
      transactions,
      accounts,
      categories,
      query: query({ page: 2, pageSize: 1 }),
    });

    const exported = parsedRows(csv);
    expect(exported).toHaveLength(7);
    expect(exported.map((row) => row[7])).toEqual([
      't-formula',
      't-split',
      't-split',
      't-transfer-in',
      't-transfer-out',
      't-open',
      't-income',
    ]);
  });

  it('preserves integer-exact signed amounts and explicit kind/status facts', () => {
    const csv = serializeLedgerCsv({ transactions, accounts, categories, query: query() });

    expect(csv).toContain('12345678901234567890.12,USD,pending,openingBalance,t-open,transaction');
    expect(csv).toContain('-1000.00,USD,cleared,transfer,t-transfer-out,transaction');
    expect(csv).toContain('1000.00,USD,cleared,transfer,t-transfer-in,transaction');
  });

  it('exports split children without a separately additive parent row', () => {
    const csv = serializeLedgerCsv({ transactions, accounts, categories, query: query({ search: 'dinner' }) });
    const exported = parsedRows(csv);

    expect(exported).toHaveLength(2);
    expect(exported[0]?.join(',')).toContain('t-split,split,0,2,cat-dining,Dining');
    expect(exported[0]?.[3]).toBe('-60.00');
    expect(exported[1]?.join(',')).toContain('t-split,split,1,2,cat-fun,娱乐');
    expect(exported[1]?.[3]).toBe('-40.00');
    expect(csv).not.toContain('t-split,transaction');
  });

  it('keeps paired transfer legs auditable with their actual accounts and shared identity', () => {
    const csv = serializeLedgerCsv({ transactions, accounts, categories, query: query({ transfer: 'only' }) });

    expect(parsedRows(csv)).toEqual([
      ['2026-08-04', 'acc-savings', 'Savings', '1000.00', 'USD', 'cleared', 'transfer', 't-transfer-in', 'transaction', '', '', '', '', 'tr-1', 'acc-checking', 'Checking', 'Move to savings', 'no'],
      ['2026-08-03', 'acc-checking', 'Checking', '-1000.00', 'USD', 'cleared', 'transfer', 't-transfer-out', 'transaction', '', '', '', '', 'tr-1', 'acc-savings', 'Savings', 'Move to savings', 'no'],
    ]);
  });

  it('quotes commas, quotes, embedded newlines, Unicode, and preserves empty optional fields', () => {
    const csv = serializeLedgerCsv({ transactions, accounts, categories, query: query({ search: 'coffee' }) });

    expect(csv).toContain('"Coffee, Inc. ""quoted""\n第二行"');
    const [row] = parsedRows(csv);
    expect(row?.[16]).toBe('Coffee, Inc. "quoted"\n第二行');
  });

  it('escapes formula-like textual values at the export boundary without changing numeric amounts', () => {
    const csv = serializeLedgerCsv({ transactions, accounts, categories, query: query({ search: 'formula' }) });

    expect(csv).toContain("'=acc-formula,'=Formula account,-1.01,USD,cleared,expense,t-formula");
    expect(csv).toContain("cat-formula,'=Formula category");
    expect(csv).toContain(`'=HYPERLINK(""https://example.test"")`);
    expect(csv).toContain(',yes\n');
  });
});
