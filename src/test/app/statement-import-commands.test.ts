import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAccount } from '../../domain/ledger/account';
import { calendarDate } from '../../domain/ledger/calendar-date';
import { createTransaction } from '../../domain/ledger/transaction';
import { Money } from '../../domain/money';
import { parseOfx, parseQif } from '../../import';
import {
  commitImport,
  createCsvImportPreview,
  createOfxImportPreview,
  createQifImportPreview,
  createStatementAccount,
  listImportHistory,
  reconcileStatement,
  undoImport,
} from '../../app/transactions/import-commands';
import { createMemoryStore, type Store } from '../../store';

const fixture = (name: string): string => readFileSync(resolve('src/test/fixtures/import', name), 'utf8');
const usd = (value: string): Money => Money.fromDecimalString(value, 'USD');
let counter = 0;
const providers = { id: () => `id-${++counter}`, now: () => 1_700_000_000_000 + counter };

let store: Store;
beforeEach(async () => {
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'checking', name: 'Checking', type: 'checking' }));
});
afterEach(async () => { await store.close(); });

describe('statement import commands', () => {
  it('imports an OFX statement atomically, re-import finds every row, and undo removes only the batch', async () => {
    const statement = parseOfx(fixture('statement.ofx')).statements[0]!;
    const preview = await createOfxImportPreview(store, { statement, accountId: 'checking' });
    expect(preview.acceptedCount).toBe(4);
    expect(preview.invalidCount).toBe(1);
    expect(preview.duplicateCount).toBe(1);
    const batch = await commitImport(store, preview, 'statement.ofx', providers);
    expect(batch.adapterVersion).toBe('ofx-v1');
    expect(batch.acceptedTotalCents).toBe(207488n);
    const rows = await store.importBatches.listRows(batch.id);
    expect(rows.map((r) => r.externalId)).toEqual(['F-0001', 'F-0002', 'F-0003', 'F-0005']);

    const again = await createOfxImportPreview(store, { statement, accountId: 'checking' });
    expect(again.acceptedCount).toBe(0);
    expect(again.possibleDuplicateCount).toBe(0); // exact provenance is consumed, never re-flagged
    expect(again.duplicateCount).toBe(5);

    await undoImport(store, batch.id);
    expect(await store.transactions.list()).toHaveLength(0);
    expect(await store.importBatches.list()).toHaveLength(0);
  });

  it('reconciles the bank ledger balance with the cleared balance on the statement date', async () => {
    const statement = parseOfx(fixture('statement.ofx')).statements[0]!;
    const preview = await createOfxImportPreview(store, { statement, accountId: 'checking' });
    await commitImport(store, preview, 'statement.ofx', providers);
    const clean = await reconcileStatement(store, 'checking', usd('2074.88'), calendarDate('2026-08-31'));
    expect(clean.difference.isZero()).toBe(true);
    await store.transactions.create(createTransaction({ id: 'late', accountId: 'checking', date: '2026-09-02', amount: usd('-10'), kind: 'expense' }));
    await store.transactions.create(createTransaction({ id: 'early', accountId: 'checking', date: '2026-07-31', amount: usd('100'), kind: 'openingBalance' }));
    const off = await reconcileStatement(store, 'checking', usd('2074.88'), calendarDate('2026-08-31'));
    expect(off.ledgerCleared.minorUnits).toBe(217488n);
    expect(off.difference.minorUnits).toBe(-10000n);
  });

  it('flags a manually entered transaction as a possible duplicate and imports it only when included', async () => {
    await store.transactions.create(createTransaction({ id: 'manual', accountId: 'checking', date: '2026-08-03', amount: usd('-45.12'), kind: 'expense', memo: 'groceries' }));
    const statement = parseOfx(fixture('statement.ofx')).statements[0]!;
    const preview = await createOfxImportPreview(store, { statement, accountId: 'checking' });
    expect(preview.possibleDuplicateCount).toBe(1);
    expect(preview.acceptedCount).toBe(3);
    expect(preview.groups.possibleDuplicate![0]!.matchedTransactionId).toBe('manual');
    const included = await createOfxImportPreview(store, { statement, accountId: 'checking', includePossibleDuplicates: new Set([2]) });
    expect(included.acceptedCount).toBe(4);
    const batch = await commitImport(store, included, 'statement.ofx', providers);
    expect(batch.acceptedCount).toBe(4);
    expect(await store.transactions.list()).toHaveLength(5);
  });

  it('applies the same cross-source review to CSV imports', async () => {
    await store.transactions.create(createTransaction({ id: 'manual', accountId: 'checking', date: '2026-01-02', amount: usd('-3.00'), kind: 'expense' }));
    const preview = await createCsvImportPreview(store, {
      csv: 'Date,Memo,Amount\n2026-01-02,Tea,-3.00\n2026-01-03,Cake,-4.00\n',
      mapping: { date: 'Date', memo: 'Memo', amount: 'Amount' }, accountId: 'checking', orientation: 'positive-is-income',
    });
    expect(preview.possibleDuplicateCount).toBe(1);
    expect(preview.acceptedCount).toBe(1);
    expect(preview.excludedCount).toBe(1);
  });

  it('matches a typed or scanned purchase the bank posted up to three days later, but not an earlier import', async () => {
    const mapping = { date: 'Date', memo: 'Memo', amount: 'Amount' };
    const first = await createCsvImportPreview(store, {
      csv: 'Date,Memo,Amount\n2026-01-05,Coffee,-3.00\n', mapping, accountId: 'checking', orientation: 'positive-is-income',
    });
    await commitImport(store, first, 'january.csv', providers);
    await store.transactions.create(createTransaction({ id: 'receipt', accountId: 'checking', date: '2026-01-02', amount: usd('-40.00'), kind: 'expense', memo: 'Grocer' }));
    const preview = await createCsvImportPreview(store, {
      csv: 'Date,Memo,Amount\n2026-01-05,CARD GROCER,-40.00\n2026-01-06,Coffee,-3.00\n', mapping, accountId: 'checking', orientation: 'positive-is-income',
    });
    expect(preview.groups.possibleDuplicate?.map((r) => [r.matchedTransactionId, r.matchedDate])).toEqual([['receipt', '2026-01-02']]);
    // The previously imported coffee is a day away, but imports need the exact date.
    expect(preview.acceptedCount).toBe(1);
  });

  it('imports a QIF register with the chosen date order', async () => {
    const preview = await createQifImportPreview(store, { parsed: parseQif(fixture('register.qif')), accountId: 'checking', dateOrder: 'month-first' });
    expect(preview.acceptedCount).toBe(3);
    const batch = await commitImport(store, preview, 'register.qif', providers);
    expect(batch.adapterVersion).toBe('qif-v1');
    expect(batch.acceptedTotalCents).toBe(110790n);
  });

  it('creates a destination account from statement details under the ledger rules', async () => {
    const id = await createStatementAccount(store, { name: '  Example card ••••9876 ', type: 'credit', currency: 'USD' }, providers);
    const account = await store.accounts.get(id);
    expect(account).toMatchObject({ name: 'Example card ••••9876', type: 'credit', currency: 'USD' });
    await expect(createStatementAccount(store, { name: '  ', type: 'credit', currency: 'USD' }, providers)).rejects.toThrow(/name/);
  });

  it('lists import history newest first with exact totals and format names', async () => {
    const statement = parseOfx(fixture('statement.ofx')).statements[0]!;
    await commitImport(store, await createOfxImportPreview(store, { statement, accountId: 'checking' }), 'statement.ofx', providers);
    await commitImport(store, await createQifImportPreview(store, { parsed: parseQif('!Type:Bank\nD01/05/2026\nT-1.00\nPX\n^\n'), accountId: 'checking', dateOrder: 'month-first' }), 'r.qif', providers);
    const history = await listImportHistory(store);
    expect(history.map((h) => h.format)).toEqual(['QIF', 'OFX/QFX']);
    expect(history[1]!.total.minorUnits).toBe(207488n);
    expect(history[0]!.accountName).toBe('Checking');
  });

  it('can never be made to orphan a transfer: a backup that turns an imported row into a transfer leg is rejected', async () => {
    const preview = await createQifImportPreview(store, { parsed: parseQif('!Type:Bank\nD01/05/2026\nT-50.00\nPMove\n^\n'), accountId: 'checking', dateOrder: 'month-first' });
    const batch = await commitImport(store, preview, 'r.qif', providers);
    const [row] = await store.importBatches.listRows(batch.id);
    await store.accounts.create(createAccount({ id: 'savings', name: 'Savings', type: 'savings' }));
    const backup = JSON.parse(await store.backup.exportJSON()) as { transactions: Array<Record<string, unknown>> };
    const leg = backup.transactions.find((t) => t.id === row!.transactionId)!;
    leg.kind = 'transfer';
    leg.transferId = 'tr-1';
    backup.transactions.push({ id: 'tr-in', accountId: 'savings', date: leg.date, amount: { minorUnits: '5000', currency: 'USD' }, status: 'cleared', kind: 'transfer', transferId: 'tr-1' });
    await expect(store.backup.restoreJSON(JSON.stringify(backup))).rejects.toThrow(/not import-owned/);
    // Nothing changed, and the batch still undoes cleanly.
    expect(await store.transactions.list()).toHaveLength(1);
    await undoImport(store, batch.id);
    expect(await store.transactions.list()).toHaveLength(0);
  });

  it('looks up the owning transaction of persisted dedupe keys', async () => {
    const statement = parseOfx(fixture('statement.ofx')).statements[0]!;
    const preview = await createOfxImportPreview(store, { statement, accountId: 'checking' });
    await commitImport(store, preview, 'statement.ofx', providers);
    const keys = preview.groups.accepted.map((r) => r.dedupeKey);
    const owners = await store.importBatches.findTransactionIdsByDedupeKeys([...keys, 'missing']);
    expect(owners.size).toBe(4);
    expect(await store.importBatches.findTransactionIdsByDedupeKeys([])).toEqual(new Map());
  });
});
