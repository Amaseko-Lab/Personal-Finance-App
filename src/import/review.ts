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
 * With the `nearDate` option, a ledger transaction that did NOT come from an
 * import (typed by hand or scanned from a receipt, so dated the day of the
 * purchase) also matches a row dated up to `days` away, because the bank posts
 * a purchase a day or more later. Imported transactions keep the exact-date
 * rule, so a daily same-price purchase on consecutive statements is not
 * flagged.
 *
 * Matching is one-to-one and deterministic: each existing transaction can
 * explain at most one file row (in file order), and ledger transactions that
 * are already the exact provenance of a `previous-import` duplicate in the same
 * file are consumed first, so they never double as the match for a different
 * row.
 */

import { daysBetween, type CalendarDate } from '../domain/ledger/calendar-date';
import type { Transaction } from '../domain/ledger/transaction';
import { Money } from '../domain/money';
import { spreadsheetSafeText } from '../security/spreadsheet';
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

/**
 * How many days apart a purchase typed by hand or scanned from a receipt can
 * be from the bank's line for the same purchase and still count as a possible
 * duplicate.
 */
export const NEAR_DATE_MATCH_DAYS = 3;

export interface LedgerMatchOptions {
  /** Every existing ledger transaction (any account; filtered here). */
  readonly existing: readonly Transaction[];
  /** Source record numbers the user chose to include despite a match. */
  readonly include?: ReadonlySet<number>;
  /** Existing transaction ids already owned by a `previous-import` duplicate in this file. */
  readonly consumed?: ReadonlySet<string>;
  /**
   * Also match transactions dated up to `days` away from the row, except those
   * in `exactDateOnly` (transactions that came from an import). Omitted: exact
   * dates only.
   */
  readonly nearDate?: { readonly days: number; readonly exactDateOnly: ReadonlySet<string> };
}

/**
 * The best remaining candidate for a row: the closest date, then the earlier
 * date, then the id, so the choice is deterministic.
 */
function pickCandidate(
  candidates: Transaction[],
  date: CalendarDate,
  nearDate: LedgerMatchOptions['nearDate'],
): Transaction | undefined {
  let best: { tx: Transaction; distance: number } | undefined;
  for (const tx of candidates) {
    const distance = Math.abs(daysBetween(tx.date, date));
    const window = nearDate === undefined || nearDate.exactDateOnly.has(tx.id) ? 0 : nearDate.days;
    if (distance > window) continue;
    if (
      best === undefined ||
      distance < best.distance ||
      (distance === best.distance && (tx.date < best.tx.date || (tx.date === best.tx.date && tx.id < best.tx.id)))
    ) {
      best = { tx, distance };
    }
  }
  return best?.tx;
}

/** Re-classify a preview's accepted rows against the existing ledger. */
export function applyLedgerMatches(preview: ImportPreview, options: LedgerMatchOptions): ImportPreview {
  const accountId = preview.commitReady.accountId;
  // Candidates grouped by exact amount; each is used at most once.
  const pool = new Map<string, Transaction[]>();
  for (const tx of options.existing) {
    if (tx.accountId !== accountId || (options.consumed?.has(tx.id) ?? false)) continue;
    const key = tx.amount.toIntegerMinorUnitsString();
    const list = pool.get(key) ?? [];
    list.push(tx);
    pool.set(key, list);
  }
  const rows: ImportPreviewRow[] = preview.rows.map((row) => {
    if (isInvalidRow(row) || isDuplicateRow(row)) return row;
    // A previously flagged row is re-evaluated from its plain accepted form.
    const base: AcceptedImportRow = isPossibleDuplicateRow(row) ? stripMatch(row) : row;
    const candidates = pool.get(base.transaction.amount.toIntegerMinorUnitsString());
    const match = candidates === undefined ? undefined : pickCandidate(candidates, base.transaction.date, options.nearDate);
    if (match === undefined) return base;
    candidates!.splice(candidates!.indexOf(match), 1);
    const flagged: PossibleDuplicateImportRow = freeze({
      ...base,
      matchedTransactionId: match.id,
      matchedDate: match.date,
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
  const { matchedTransactionId: _match, matchedDate: _date, included: _included, ...rest } = row;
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
      reason = row.matchedDate === row.transaction.date
        ? 'matches an existing ledger transaction on the same account, date and amount'
        : `matches an existing ledger transaction on the same account and amount, dated ${row.matchedDate}`;
      detail = `${row.transaction.date} ${row.transaction.amount.toDecimalString()} ${row.transaction.memo}`;
    }
    lines.push([String(row.source.record), String(row.source.line), status, reason, detail].map(spreadsheetSafeText).map(quote).join(','));
  }
  return `${lines.join('\n')}\n`;
}
