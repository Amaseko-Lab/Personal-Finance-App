/**
 * Cross-source duplicate review (roadmap Stage 13).
 *
 * Exact dedupe keys catch a row re-imported through the SAME adapter. They
 * cannot catch the same purchase arriving by another route — typed in by hand,
 * imported earlier from a CSV and now from an OFX file, or recorded as one leg
 * of a transfer. This module flags those as **possible duplicates**: an accepted
 * row whose destination account, date and exact amount match an existing
 * ledger transaction. They are excluded by default and are written only when
 * the user includes them explicitly.
 *
 * Matching is one-to-one and deterministic: each existing transaction can
 * explain at most one file row (in file order), and ledger transactions that
 * are already the exact provenance of a `previous-import` duplicate in the same
 * file are consumed first, so they never double as the match for a different
 * row.
 */

import type { Transaction } from '../domain/ledger/transaction';
import { Money } from '../domain/money';
import {
  assemblePreview,
  freeze,
  isDuplicateRow,
  isInvalidRow,
  isPossibleDuplicateRow,
  type AcceptedImportRow,
  type ImportPreview,
  type ImportPreviewRow,
  type PossibleDuplicateImportRow,
} from './types';

export interface LedgerMatchOptions {
  /** Every existing ledger transaction (any account; filtered here). */
  readonly existing: readonly Transaction[];
  /** Source record numbers the user chose to include despite a match. */
  readonly include?: ReadonlySet<number>;
  /** Existing transaction ids already owned by a `previous-import` duplicate in this file. */
  readonly consumed?: ReadonlySet<string>;
}

function matchKey(date: string, amount: Money): string {
  return `${date}\u0000${amount.toIntegerMinorUnitsString()}`;
}

/** Re-classify a preview's accepted rows against the existing ledger. */
export function applyLedgerMatches(preview: ImportPreview, options: LedgerMatchOptions): ImportPreview {
  const accountId = preview.commitReady.accountId;
  const pool = new Map<string, string[]>();
  const sorted = [...options.existing]
    .filter((tx) => tx.accountId === accountId && !(options.consumed?.has(tx.id) ?? false))
    .sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.date < b.date ? -1 : 1));
  for (const tx of sorted) {
    const key = matchKey(tx.date, tx.amount);
    const list = pool.get(key) ?? [];
    list.push(tx.id);
    pool.set(key, list);
  }
  const rows: ImportPreviewRow[] = preview.rows.map((row) => {
    if (isInvalidRow(row) || isDuplicateRow(row)) return row;
    // A previously flagged row is re-evaluated from its plain accepted form.
    const base: AcceptedImportRow = isPossibleDuplicateRow(row) ? stripMatch(row) : row;
    const candidates = pool.get(matchKey(base.transaction.date, base.transaction.amount));
    if (candidates === undefined || candidates.length === 0) return base;
    const matchedTransactionId = candidates.shift()!;
    const flagged: PossibleDuplicateImportRow = freeze({
      ...base,
      matchedTransactionId,
      included: options.include?.has(base.source.record) ?? false,
    });
    return flagged;
  });
  return assemblePreview(
    preview.commitReady.adapterVersion,
    accountId,
    Money.zero(preview.acceptedTotal.currency),
    rows,
  );
}

function stripMatch(row: PossibleDuplicateImportRow): AcceptedImportRow {
  const { matchedTransactionId: _match, included: _included, ...rest } = row;
  return freeze(rest);
}

/**
 * The dedupe keys every accepted/duplicate row of a preview carries — used to
 * look up previously persisted provenance in one Store call.
 */
export function previewDedupeKeys(preview: ImportPreview): string[] {
  return preview.rows.flatMap((row) => ('dedupeKey' in row ? [row.dedupeKey] : []));
}

/**
 * An RFC 4180 CSV report of every row that will NOT be written, with its
 * source position and reasons, for the user to fix and re-import. Local only.
 */
export function excludedRowsReport(preview: ImportPreview): string {
  const quote = (value: string): string => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const lines = ['Record,Line,Status,Reason,Detail'];
  for (const row of preview.groups.excluded) {
    let status: string;
    let reason: string;
    let detail: string;
    if (isInvalidRow(row)) {
      status = 'invalid';
      reason = row.reasons.join('; ');
      detail = row.fields.join(' | ');
    } else if (isDuplicateRow(row)) {
      status = 'duplicate';
      reason = row.duplicateOf === 'same-file' ? 'duplicate in the same file' : 'already imported';
      detail = `${row.transaction.date} ${row.transaction.amount.toDecimalString()} ${row.transaction.memo}`;
    } else {
      status = 'possible duplicate';
      reason = 'matches an existing ledger transaction on the same account, date and amount';
      detail = `${row.transaction.date} ${row.transaction.amount.toDecimalString()} ${row.transaction.memo}`;
    }
    lines.push([String(row.source.record), String(row.source.line), status, reason, detail].map(quote).join(','));
  }
  return `${lines.join('\n')}\n`;
}
