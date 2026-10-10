/**
 * Shared import-adapter shapes (Stage 6 CSV, roadmap Stage 13 OFX/QFX/QIF).
 *
 * Every adapter turns an untrusted local file into the same reviewable
 * preview: stable source identities, per-row validation reasons, deterministic
 * dedupe keys and an immutable commit-ready result. Adapters never write; the
 * application layer commits a preview through the Store's atomic import batch.
 *
 * Invariants shared by every adapter:
 *   - amounts are exact `Money` parsed from the file text (never a float);
 *   - kind is `income` for money in and `expense` for money out, decided from
 *     an orientation the user stated (CSV) or the format defines (OFX/QIF);
 *   - no category, split or transfer is ever synthesized;
 *   - invalid and duplicate rows are excluded and can never be committed.
 */

import type { CalendarDate, TransactionKind, TransactionStatus } from '../domain/ledger';
import type { Money } from '../domain/money';

/** Adapter identities recorded on each import batch and inside dedupe keys. */
export type ImportAdapterVersion = 'csv-v1' | 'ofx-v1' | 'qif-v1';

/** Where a row came from: 1-based record number and 1-based first line. */
export interface SourceIdentity {
  readonly record: number;
  readonly line: number;
}

export interface ImportTransaction {
  readonly accountId: string;
  readonly date: CalendarDate;
  readonly amount: Money;
  readonly kind: Extract<TransactionKind, 'income' | 'expense'>;
  readonly status: TransactionStatus;
  readonly splits: readonly [];
  readonly memo: string;
}

export interface AcceptedImportRow {
  readonly source: SourceIdentity;
  readonly transaction: ImportTransaction;
  readonly dedupeKey: string;
  readonly externalId?: string;
  /** Informational notes that do not block the row (e.g. a bank-marked transfer). */
  readonly notes?: readonly string[];
}

export interface InvalidImportRow {
  readonly source: SourceIdentity;
  readonly fields: readonly string[];
  readonly reasons: readonly string[];
}

export interface DuplicateImportRow extends AcceptedImportRow {
  readonly duplicateOf: 'same-file' | 'previous-import';
}

/**
 * A row whose account, date and exact amount match a transaction already in
 * the ledger that was NOT created by this exact import identity (for example a
 * manually entered record, or the same purchase imported from another format).
 * Excluded unless the user explicitly includes it.
 */
export interface PossibleDuplicateImportRow extends AcceptedImportRow {
  readonly matchedTransactionId: string;
  /** The matched ledger transaction's date (it can differ from the row's within the near-date window). */
  readonly matchedDate: CalendarDate;
  readonly included: boolean;
}

export type ImportPreviewRow =
  | AcceptedImportRow
  | InvalidImportRow
  | DuplicateImportRow
  | PossibleDuplicateImportRow;

export interface CommitReadyImport {
  readonly adapterVersion: ImportAdapterVersion;
  readonly accountId: string;
  readonly transactions: readonly ImportTransaction[];
  readonly provenance: readonly Readonly<{ source: SourceIdentity; dedupeKey: string; externalId?: string }>[];
}

export interface ImportPreview {
  readonly groups: Readonly<{
    /** Rows that will be written (includes any possible duplicate the user included). */
    accepted: readonly AcceptedImportRow[];
    invalid: readonly InvalidImportRow[];
    duplicate: readonly DuplicateImportRow[];
    /** Rows matching an existing ledger transaction (included or not). Absent until reviewed against the ledger. */
    possibleDuplicate?: readonly PossibleDuplicateImportRow[];
    /** Every row that will NOT be written, in source order. */
    excluded: readonly (InvalidImportRow | DuplicateImportRow | PossibleDuplicateImportRow)[];
  }>;
  readonly rows: readonly ImportPreviewRow[];
  readonly acceptedTotal: Money;
  readonly commitReady: CommitReadyImport;
}

/** Row classification helpers — the discriminating fields are unique per row type. */
export function isInvalidRow(row: ImportPreviewRow): row is InvalidImportRow {
  return 'reasons' in row;
}
export function isDuplicateRow(row: ImportPreviewRow): row is DuplicateImportRow {
  return 'duplicateOf' in row;
}
export function isPossibleDuplicateRow(row: ImportPreviewRow): row is PossibleDuplicateImportRow {
  return 'matchedTransactionId' in row;
}

export function freeze<T extends object>(value: T): Readonly<T> {
  return Object.freeze(value);
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export const I64_MIN = -(1n << 63n);
export const I64_MAX = (1n << 63n) - 1n;

/** Collapse runs of whitespace and trim — the one memo normalization every adapter shares. */
export function normalizeMemo(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/**
 * Deterministic dedupe identity: an external id when the source supplies one,
 * else the normalized (date, amount, status, memo) tuple — always scoped by
 * adapter and destination account.
 */
export function makeDedupeKey(
  adapter: ImportAdapterVersion,
  accountId: string,
  externalId: string | undefined,
  transaction: ImportTransaction,
): string {
  const identity = externalId !== undefined && externalId !== ''
    ? ['external-id', externalId]
    : ['tuple', transaction.date, transaction.amount.toIntegerMinorUnitsString(), transaction.status, normalizeMemo(transaction.memo)];
  return JSON.stringify([adapter, accountId, ...identity]);
}

/**
 * Assemble an immutable preview from classified rows. Shared by adapters so the
 * accepted total, excluded list and commit-ready result are always derived the
 * same way from the same accepted rows.
 */
export function assemblePreview(
  adapter: ImportAdapterVersion,
  accountId: string,
  zero: Money,
  rows: readonly ImportPreviewRow[],
): ImportPreview {
  const accepted: AcceptedImportRow[] = [];
  const invalid: InvalidImportRow[] = [];
  const duplicate: DuplicateImportRow[] = [];
  const possible: PossibleDuplicateImportRow[] = [];
  const excluded: (InvalidImportRow | DuplicateImportRow | PossibleDuplicateImportRow)[] = [];
  for (const row of rows) {
    if (isInvalidRow(row)) { invalid.push(row); excluded.push(row); }
    else if (isDuplicateRow(row)) { duplicate.push(row); excluded.push(row); }
    else if (isPossibleDuplicateRow(row)) {
      possible.push(row);
      if (row.included) accepted.push(row); else excluded.push(row);
    } else accepted.push(row);
  }
  excluded.sort((a, b) => a.source.record - b.source.record);
  let total = zero;
  for (const row of accepted) total = total.plus(row.transaction.amount);
  const transactions = freeze(accepted.map((row) => row.transaction));
  const provenance = freeze(accepted.map((row) => freeze({
    source: row.source,
    dedupeKey: row.dedupeKey,
    ...(row.externalId !== undefined ? { externalId: row.externalId } : {}),
  })));
  const hasPossible = rows.some(isPossibleDuplicateRow);
  return freeze({
    groups: freeze({
      accepted: freeze(accepted),
      invalid: freeze(invalid),
      duplicate: freeze(duplicate),
      ...(hasPossible ? { possibleDuplicate: freeze(possible) } : {}),
      excluded: freeze(excluded),
    }),
    rows: freeze([...rows]),
    acceptedTotal: total,
    commitReady: freeze({ adapterVersion: adapter, accountId, transactions, provenance }),
  });
}
