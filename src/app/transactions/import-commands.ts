import { createAccount, type AccountType } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import type { CalendarDate } from '../../domain/ledger/calendar-date';
import { HistoricalBalances } from '../../domain/ledger/historical';
import { Ledger } from '../../domain/ledger/ledger';
import type { CurrencyCode } from '../../domain/money/currency';
import { Money } from '../../domain/money/money';
import {
  NEAR_DATE_MATCH_DAYS,
  applyLedgerMatches,
  buildCsvImportPreview,
  buildOfxImportPreview,
  buildQifImportPreview,
  isDuplicateRow,
  previewDedupeKeys,
  type AmountOrientation,
  type ColumnMapping,
  type CsvAmountFormat,
  type CsvDateFormat,
  type CsvDelimiter,
  type ImportPreview,
  type OfxStatement,
  type ParsedQif,
  type QifDateOrder,
} from '../../import';
import type { ImportBatch } from '../../store/import-repository';
import type { Store } from '../../store';

export interface CsvPreviewRequest {
  readonly csv: string;
  readonly mapping: ColumnMapping;
  readonly accountId: string;
  readonly orientation: AmountOrientation;
  readonly currency?: CurrencyCode;
  readonly delimiter?: CsvDelimiter;
  readonly dateFormat?: CsvDateFormat;
  readonly amountFormat?: CsvAmountFormat;
  /** Source records the user chose to include despite matching an existing transaction. */
  readonly includePossibleDuplicates?: ReadonlySet<number>;
}

/** A reviewed preview plus the counts every import screen shows. */
export interface ImportApplicationPreview extends ImportPreview {
  readonly acceptedCount: number;
  readonly invalidCount: number;
  readonly duplicateCount: number;
  readonly possibleDuplicateCount: number;
  readonly excludedCount: number;
}

/** @deprecated kept for the Stage 6 call sites; identical to {@link ImportApplicationPreview}. */
export type CsvImportApplicationPreview = ImportApplicationPreview;

export interface ImportProviders {
  readonly id: () => string;
  readonly now: () => number;
}

const defaults: ImportProviders = {
  id: () => crypto.randomUUID(),
  now: () => Date.now(),
};

/**
 * Review a pure adapter preview against the Store: exact dedupe keys already
 * persisted (so a re-import is recognised) and the ledger (so the same
 * transaction arriving by another route is flagged, never silently written).
 * Transactions typed by hand or scanned from a receipt match within
 * {@link NEAR_DATE_MATCH_DAYS} days; imported ones need the exact date.
 * `build` is called twice — once to learn the keys, once with the persisted set
 * — so every classification comes from the adapter itself.
 */
async function reviewAgainstStore(
  store: Store,
  build: (persisted?: ReadonlySet<string>) => ImportPreview,
  include: ReadonlySet<number> | undefined,
): Promise<ImportApplicationPreview> {
  const initial = build();
  const keys = previewDedupeKeys(initial);
  const [owners, existing, imported] = await Promise.all([
    store.importBatches.findTransactionIdsByDedupeKeys(keys),
    store.transactions.list(),
    store.importBatches.listImportedTransactionIds(),
  ]);
  const persisted = new Set(owners.keys());
  const built = build(persisted);
  const consumed = new Set<string>();
  for (const row of built.rows) {
    if (isDuplicateRow(row) && row.duplicateOf === 'previous-import') {
      const owner = owners.get(row.dedupeKey);
      if (owner !== undefined) consumed.add(owner);
    }
  }
  const reviewed = applyLedgerMatches(built, {
    existing,
    consumed,
    nearDate: { days: NEAR_DATE_MATCH_DAYS, exactDateOnly: imported },
    ...(include !== undefined ? { include } : {}),
  });
  return withCounts(reviewed);
}

function withCounts(preview: ImportPreview): ImportApplicationPreview {
  return {
    ...preview,
    acceptedCount: preview.groups.accepted.length,
    invalidCount: preview.groups.invalid.length,
    duplicateCount: preview.groups.duplicate.length,
    possibleDuplicateCount: preview.groups.possibleDuplicate?.length ?? 0,
    excludedCount: preview.groups.excluded.length,
  };
}

export async function createCsvImportPreview(store: Store, request: CsvPreviewRequest): Promise<ImportApplicationPreview> {
  const { includePossibleDuplicates, ...input } = request;
  return reviewAgainstStore(
    store,
    (persisted) => buildCsvImportPreview(persisted === undefined ? input : { ...input, previouslyPersistedKeys: persisted }),
    includePossibleDuplicates,
  );
}

export interface OfxPreviewRequest {
  readonly statement: OfxStatement;
  readonly accountId: string;
  readonly currency?: CurrencyCode;
  readonly includePossibleDuplicates?: ReadonlySet<number>;
}

export async function createOfxImportPreview(store: Store, request: OfxPreviewRequest): Promise<ImportApplicationPreview> {
  const { includePossibleDuplicates, ...input } = request;
  return reviewAgainstStore(
    store,
    (persisted) => buildOfxImportPreview(persisted === undefined ? input : { ...input, previouslyPersistedKeys: persisted }),
    includePossibleDuplicates,
  );
}

export interface QifPreviewRequest {
  readonly parsed: ParsedQif;
  readonly accountId: string;
  readonly dateOrder: QifDateOrder;
  readonly currency?: CurrencyCode;
  readonly includePossibleDuplicates?: ReadonlySet<number>;
}

export async function createQifImportPreview(store: Store, request: QifPreviewRequest): Promise<ImportApplicationPreview> {
  const { includePossibleDuplicates, ...input } = request;
  return reviewAgainstStore(
    store,
    (persisted) => buildQifImportPreview(persisted === undefined ? input : { ...input, previouslyPersistedKeys: persisted }),
    includePossibleDuplicates,
  );
}

/** Commit any reviewed preview as one atomic, undoable import batch. */
export async function commitImport(
  store: Store,
  preview: ImportPreview,
  sourceName: string,
  providers: ImportProviders = defaults,
): Promise<ImportBatch> {
  if (preview.commitReady.transactions.length === 0) throw new Error('Import has no accepted rows to commit.');
  const account = await store.accounts.get(preview.commitReady.accountId);
  if (account === undefined) throw new Error('The destination account no longer exists.');
  const batch: ImportBatch = {
    id: providers.id(),
    accountId: account.id,
    sourceName,
    adapterVersion: preview.commitReady.adapterVersion,
    importedAt: providers.now(),
    acceptedCount: preview.commitReady.transactions.length,
    acceptedTotalCents: preview.acceptedTotal.minorUnits,
    currency: account.currency,
  };
  const rows = preview.commitReady.transactions.map((row, index) => {
    const provenance = preview.commitReady.provenance[index]!;
    return {
      transaction: createTransaction({
        id: providers.id(), accountId: row.accountId, date: row.date, amount: row.amount,
        kind: row.kind, status: row.status, splits: row.splits, memo: row.memo,
      }),
      provenance: {
        sourceRecord: provenance.source.record,
        sourceLine: provenance.source.line,
        dedupeKey: provenance.dedupeKey,
        ...(provenance.externalId !== undefined ? { externalId: provenance.externalId } : {}),
      },
    };
  });
  // Write and read back in one transaction: a failed read-back (or a tab
  // handover after the commit) can no longer report a committed import as
  // failed. If the batch cannot be read here, the import rolls back with it.
  return store.transaction(async (tx) => {
    await tx.importBatches.commit({ batch, rows });
    const persisted = await tx.importBatches.get(batch.id);
    if (persisted === undefined) throw new Error('The import was written but its result could not be read back.');
    return persisted;
  });
}

/** Stage 6 name, kept for its call sites. */
export const commitCsvImport = commitImport;

export async function undoImport(store: Store, batchId: string): Promise<void> {
  await store.importBatches.undo(batchId);
}

/** Stage 6 name, kept for its call sites. */
export const undoCsvImport = undoImport;

export interface NewStatementAccount {
  readonly name: string;
  readonly type: AccountType;
  readonly currency: CurrencyCode;
}

/** Create the destination account for a statement import (validated like every account). */
export async function createStatementAccount(
  store: Store,
  input: NewStatementAccount,
  providers: Pick<ImportProviders, 'id'> = defaults,
): Promise<string> {
  const name = input.name.trim();
  if (name === '') throw new Error('Enter a name for the new account.');
  const account = createAccount({ id: providers.id(), name, type: input.type, currency: input.currency });
  await store.accounts.create(account);
  return account.id;
}

/** One committed batch as the import history shows it. */
export interface ImportHistoryItem {
  readonly batch: ImportBatch;
  readonly accountName: string;
  readonly accountArchived: boolean;
  readonly total: Money;
  readonly format: 'CSV' | 'OFX/QFX' | 'QIF' | string;
}

function formatName(adapterVersion: string): string {
  if (adapterVersion.startsWith('csv')) return 'CSV';
  if (adapterVersion.startsWith('ofx')) return 'OFX/QFX';
  if (adapterVersion.startsWith('qif')) return 'QIF';
  return adapterVersion;
}

/** Every committed import batch, newest first. */
export async function listImportHistory(store: Store): Promise<ImportHistoryItem[]> {
  const [batches, accounts] = await Promise.all([store.importBatches.list(), store.accounts.list()]);
  const byId = new Map(accounts.map((account) => [account.id, account] as const));
  return [...batches]
    .sort((a, b) => (a.importedAt !== b.importedAt ? b.importedAt - a.importedAt : a.id < b.id ? -1 : 1))
    .map((batch) => {
      const account = byId.get(batch.accountId);
      return {
        batch,
        accountName: account?.name ?? batch.accountId,
        accountArchived: account?.archived ?? false,
        total: Money.fromMinorUnits(batch.acceptedTotalCents, batch.currency),
        format: formatName(batch.adapterVersion),
      };
    });
}

/**
 * The difference between the statement's own ledger balance and Meridian's
 * cleared balance of the destination account on the statement date, after the
 * import. Informational: nothing is adjusted automatically.
 */
export interface StatementReconciliation {
  readonly statementBalance: Money;
  readonly asOf: CalendarDate;
  readonly ledgerCleared: Money;
  readonly difference: Money;
}

export async function reconcileStatement(
  store: Store,
  accountId: string,
  statementBalance: Money,
  asOf: CalendarDate,
): Promise<StatementReconciliation> {
  const [accounts, transactions] = await Promise.all([store.accounts.list(), store.transactions.list()]);
  const ledger = Ledger.from(accounts, transactions);
  // The same authority the Overview and net-worth history use for as-of balances.
  const snapshot = HistoricalBalances.fromValidated(ledger, accounts, transactions).asOf(asOf);
  const ledgerCleared = snapshot.balances.get(accountId) ?? Money.zero(statementBalance.currency);
  return { statementBalance, asOf, ledgerCleared, difference: statementBalance.minus(ledgerCleared) };
}
