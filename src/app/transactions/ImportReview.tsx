/**
 * Review/preview building blocks shared by every import panel (CSV, OFX/QFX,
 * QIF). They render an {@link ImportApplicationPreview} exactly — no money is
 * computed here — and expose the one user decision a review allows: including
 * a possible duplicate that matched an existing ledger transaction.
 */

import type { ReactElement } from 'react';
import { Download } from 'lucide-react';
import { Button, MoneyText, ScrollRegion } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import { excludedRowsReport, isDuplicateRow, isInvalidRow, isPossibleDuplicateRow, type ImportPreviewRow } from '../../import';
import type { ImportApplicationPreview } from './import-commands';
import { downloadTextFile } from '../settings/download';
import { DateText } from '../format/DateText';

export function ReviewCounts({ preview }: { readonly preview: ImportApplicationPreview }): ReactElement {
  return (
    <div className="csv-import__counts">
      <span>Accepted {preview.acceptedCount}</span>
      <span>Invalid {preview.invalidCount}</span>
      <span>Duplicate {preview.duplicateCount}</span>
      {preview.possibleDuplicateCount > 0 && <span>Possible duplicate {preview.possibleDuplicateCount}</span>}
      <span>Excluded {preview.excludedCount}</span>
    </div>
  );
}

function rowStatus(row: ImportPreviewRow): { status: string; reason: string } {
  if (isInvalidRow(row)) return { status: 'Invalid — excluded', reason: row.reasons.join('; ') };
  if (isDuplicateRow(row)) {
    return { status: 'Duplicate — excluded', reason: row.duplicateOf === 'same-file' ? 'Duplicate in same file' : 'Already imported' };
  }
  if (isPossibleDuplicateRow(row)) {
    const match = row.matchedDate === row.transaction.date
      ? 'same account, date and amount'
      : `same account and amount, dated ${row.matchedDate}`;
    return row.included
      ? { status: 'Possible duplicate — included', reason: `Matches an existing transaction (${match}); you chose to import it anyway` }
      : { status: 'Possible duplicate — excluded', reason: `Matches an existing transaction (${match})` };
  }
  return { status: 'Accepted', reason: row.notes !== undefined && row.notes.length > 0 ? row.notes.join(' ') : 'Will be imported' };
}

export function ReviewTable({
  preview,
  onToggleInclude,
  busy = false,
}: {
  readonly preview: ImportApplicationPreview;
  readonly onToggleInclude?: (record: number, include: boolean) => void;
  readonly busy?: boolean;
}): ReactElement {
  const phone = useIsPhone();
  return (
    <ScrollRegion className="csv-import__table-wrap" label="Import preview table, scrolls sideways">
      <table>
        <thead>
          <tr><th>Source</th><th>Memo / record</th><th>Status</th><th>Reason</th></tr>
        </thead>
        <tbody>
          {preview.rows.map((row) => {
            const { status, reason: full } = rowStatus(row);
            // Phone: "Will be imported" repeats the Accepted status; a row's own notes stay.
            const reason = phone && full === 'Will be imported' ? '' : full;
            return (
              <tr key={row.source.record} data-testid={`review-row-${row.source.record}`}>
                <td>Record {row.source.record} · line {row.source.line}</td>
                <td>{isInvalidRow(row) ? row.fields.join(' | ') : row.transaction.memo}</td>
                <td>{status}</td>
                <td>
                  {reason}
                  {isPossibleDuplicateRow(row) && onToggleInclude !== undefined && (
                    <label className="csv-import__include">
                      <input
                        type="checkbox"
                        checked={row.included}
                        disabled={busy}
                        onChange={(event) => onToggleInclude(row.source.record, event.target.checked)}
                      />
                      Import record {row.source.record} anyway
                    </label>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

export function PreviewTable({ preview }: { readonly preview: ImportApplicationPreview }): ReactElement {
  return (
    <ScrollRegion className="csv-import__table-wrap" label="Import preview table, scrolls sideways">
      <table>
        <thead>
          <tr><th>Source</th><th>Date</th><th>Memo / payee</th><th>Status</th><th>Amount</th></tr>
        </thead>
        <tbody>
          {preview.groups.accepted.map((row) => (
            <tr key={row.source.record} className="csv-import__preview-row">
              <td className="csv-import__cell-source">Record {row.source.record} · line {row.source.line}</td>
              <td className="csv-import__cell-date"><DateText value={String(row.transaction.date)} /></td>
              <td className="csv-import__cell-memo">{row.transaction.memo}</td>
              <td className="csv-import__cell-status">{row.transaction.status === 'pending' ? 'Pending' : 'Cleared'}</td>
              <td className="csv-import__cell-amount"><MoneyText value={row.transaction.amount} sign="auto" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/** Local download of the rows that will not be written, for fixing and re-importing. */
export function DownloadExcludedButton({
  preview,
  fileName,
}: {
  readonly preview: ImportApplicationPreview;
  readonly fileName: string;
}): ReactElement | null {
  const phone = useIsPhone();
  if (preview.excludedCount === 0) return null;
  const base = fileName.replace(/\.[^.]+$/, '') || 'import';
  return (
    <Button
      variant="ghost"
      size="sm"
      {...(phone ? { 'aria-label': 'Download excluded rows (CSV)' } : {})}
      // A cancelled or failed save changes nothing; the button stays for another try.
      onClick={() => { void downloadTextFile(`${base}-excluded-rows.csv`, excludedRowsReport(preview), 'text/csv;charset=utf-8').catch(() => undefined); }}
    >
      {phone ? <><Download size={18} aria-hidden={true} />Excluded</> : 'Download excluded rows (CSV)'}
    </Button>
  );
}
