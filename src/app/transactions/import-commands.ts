import { createTransaction } from '../../domain/ledger/transaction';
import type { CurrencyCode } from '../../domain/money/currency';
import { buildCsvImportPreview, type AmountOrientation, type ColumnMapping, type CsvImportPreview } from '../../import';
import type { ImportBatch } from '../../store/import-repository';
import type { Store } from '../../store';

export interface CsvPreviewRequest {
  readonly csv: string;
  readonly mapping: ColumnMapping;
  readonly accountId: string;
  readonly orientation: AmountOrientation;
  readonly currency?: CurrencyCode;
}

export interface CsvImportApplicationPreview extends CsvImportPreview {
  readonly acceptedCount: number;
  readonly invalidCount: number;
  readonly duplicateCount: number;
  readonly excludedCount: number;
}

export interface ImportProviders {
  readonly id: () => string;
  readonly now: () => number;
}

const defaults: ImportProviders = {
  id: () => crypto.randomUUID(),
  now: () => Date.now(),
};

export async function createCsvImportPreview(store: Store, request: CsvPreviewRequest): Promise<CsvImportApplicationPreview> {
  const initial = buildCsvImportPreview(request);
  const keys = initial.rows.flatMap((row) => 'dedupeKey' in row ? [row.dedupeKey] : []);
  const persisted = await store.importBatches.findExistingDedupeKeys(keys);
  const preview = buildCsvImportPreview({ ...request, previouslyPersistedKeys: persisted });
  return {
    ...preview,
    acceptedCount: preview.groups.accepted.length,
    invalidCount: preview.groups.invalid.length,
    duplicateCount: preview.groups.duplicate.length,
    excludedCount: preview.groups.excluded.length,
  };
}

export async function commitCsvImport(
  store: Store,
  preview: CsvImportPreview,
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
  await store.importBatches.commit({ batch, rows });
  const persisted = await store.importBatches.get(batch.id);
  if (persisted === undefined) throw new Error('The import was written but its result could not be read back.');
  return persisted;
}

export async function undoCsvImport(store: Store, batchId: string): Promise<void> {
  await store.importBatches.undo(batchId);
}
