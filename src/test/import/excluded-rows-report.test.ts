import { describe, expect, it } from 'vitest';
import { buildCsvImportPreview, excludedRowsReport, parseCsv } from '../../import';
import { Money } from '../../domain/money';
import { assemblePreview } from '../../import/types';

describe('excluded-rows spreadsheet safety', () => {
  it.each(['=HYPERLINK("https://example.com","open")', '+SUM(1,2)', '-1+2', '@SUM(1,2)', '\t=1+2', '\r=1+2', '\n=1+2'])('escapes a source field starting with %j', (value) => {
    const cell = `"${value.replaceAll('"', '""')}"`;
    const preview = buildCsvImportPreview({
      csv: `Date,Memo,Amount\n${cell},Bad,1.00\n`,
      mapping: { date: 'Date', memo: 'Memo', amount: 'Amount' },
      accountId: 'a', orientation: 'positive-is-income',
    });
    const report = parseCsv(excludedRowsReport(preview));
    expect(report.rows[0]!.fields[4]).toBe(`'${value} | Bad | 1.00`);
    // Export escaping must not change the source row kept for review.
    expect(preview.groups.invalid[0]!.fields[0]).toBe(value);
  });

  it.each(['=', '+', '-', '@', '\t', '\r', '\n'])('also escapes reasons starting with %j', (prefix) => {
    const reason = `${prefix}untrusted "reason", with\nlines`;
    const preview = assemblePreview('csv-v1', 'a', Money.zero('USD'), [{
      source: { record: 2, line: 2 }, fields: ['ordinary'], reasons: [reason],
    }]);
    const report = parseCsv(excludedRowsReport(preview));
    expect(report.headers).toEqual(['Record', 'Line', 'Status', 'Reason', 'Detail']);
    expect(report.rows[0]!.fields).toEqual(['2', '2', 'invalid', `'${reason}`, 'ordinary']);
    expect(preview.groups.invalid[0]!.reasons).toEqual([reason]);
  });

  it('preserves ordinary text, quotes, commas and multiline details', () => {
    const detail = 'Tea, "hot"\nsecond line';
    const preview = assemblePreview('csv-v1', 'a', Money.zero('USD'), [{
      source: { record: 2, line: 2 }, fields: [detail], reasons: ['invalid date'],
    }]);
    expect(parseCsv(excludedRowsReport(preview)).rows[0]!.fields).toEqual(['2', '2', 'invalid', 'invalid date', detail]);
  });
});
