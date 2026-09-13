import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CSV_ADAPTER_VERSION,
  buildCsvImportPreview,
  parseCsv,
  validateColumnMapping,
  type ColumnMapping,
} from '../../import';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../fixtures/import/${name}`, import.meta.url)), 'utf8');

const mapping: ColumnMapping = {
  date: 'Date', memo: 'Memo', amount: 'Amount', status: 'Status', externalId: 'External ID',
};

describe('CSV adapter', () => {
  it('parses the locked dialect including BOM, CRLF, quotes, Unicode, and ignored blank records', () => {
    const parsed = parseCsv(fixture('supported.csv'));
    expect(parsed.headers).toEqual(['Date', 'Memo', 'Amount', 'Status', 'External ID']);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toMatchObject({ source: { record: 2, line: 2 }, fields: ['01/15/2026', 'Coffee, beans', '12.34', 'cleared', 'tx-1'] });
    expect(parsed.rows[1]?.fields[1]).toBe('Salary "January"');
    expect(parsed.rows[2]).toMatchObject({ source: { record: 5, line: 5 } });
  });

  it.each([
    ['invalid quote', 'a,b\n"x,y\n'],
    ['quote in unquoted field', 'a,b\nx"y,z\n'],
    ['characters after quote', 'a,b\n"x"z,y\n'],
    ['NUL / non-text input', 'a,b\n\0,y\n'],
    ['duplicate headers', 'a,a\n1,2\n'],
    ['missing header', '\n\r\n'],
  ])('rejects %s', (_label, csv) => expect(() => parseCsv(csv)).toThrow());
});

describe('mapping validation', () => {
  it('requires distinct date, memo, and amount headers', () => {
    expect(validateColumnMapping(['Date', 'Memo', 'Amount'], { date: 'Date', memo: 'Memo', amount: 'Amount' }).ok).toBe(true);
    expect(validateColumnMapping(['Date', 'Memo', 'Amount'], { date: 'Date', memo: 'Memo', amount: 'Memo' })).toMatchObject({ ok: false });
    expect(validateColumnMapping(['Date', 'Memo'], { date: 'Date', memo: 'Memo', amount: 'Amount' })).toMatchObject({ ok: false });
    expect(validateColumnMapping(['Date', 'Memo', 'Amount'], { date: '', memo: 'Memo', amount: 'Amount' })).toMatchObject({ ok: false });
  });
});

describe('normalization, dedupe, preview, and commit readiness', () => {
  it('normalizes orientation, dates/status and returns exact immutable accepted facts', () => {
    const preview = buildCsvImportPreview({ csv: fixture('supported.csv'), mapping, accountId: 'account-1', orientation: 'positive-is-expense' });
    expect(preview.groups.accepted.map((r) => ({ date: r.transaction.date, amount: r.transaction.amount.toIntegerMinorUnitsString(), kind: r.transaction.kind, status: r.transaction.status, memo: r.transaction.memo }))).toEqual([
      { date: '2026-01-15', amount: '-1234', kind: 'expense', status: 'cleared', memo: 'Coffee, beans' },
      { date: '2026-01-16', amount: '100000', kind: 'income', status: 'pending', memo: 'Salary "January"' },
      { date: '2026-01-17', amount: '-500', kind: 'expense', status: 'cleared', memo: '雪' },
    ]);
    expect(preview.acceptedTotal.toIntegerMinorUnitsString()).toBe('98266');
    expect(preview.commitReady.transactions).toHaveLength(3);
    expect(preview.commitReady.transactions[0]).not.toHaveProperty('id');
    expect(Object.isFrozen(preview.commitReady)).toBe(true);
    expect(Object.isFrozen(preview.commitReady.transactions)).toBe(true);
    expect(Object.isFrozen(preview.commitReady.transactions[0])).toBe(true);
  });

  it('keeps malformed rows visible and excluded while valid rows continue', () => {
    const preview = buildCsvImportPreview({ csv: fixture('malformed.csv'), mapping, accountId: 'a', orientation: 'positive-is-income' });
    expect(preview.groups.accepted).toHaveLength(1);
    expect(preview.groups.invalid).toHaveLength(7);
    expect(preview.groups.invalid.map((r) => r.source.record)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(preview.groups.invalid.map((r) => r.reasons.join(' '))).toEqual(expect.arrayContaining([
      expect.stringContaining('date'), expect.stringContaining('whitespace'), expect.stringContaining('zero'),
      expect.stringContaining('amount'), expect.stringContaining('amount'), expect.stringContaining('status'), expect.stringContaining('64-bit'),
    ]));
    expect(preview.commitReady.transactions).toHaveLength(1);
  });

  it('dedupes by scoped external id or normalized tuple with first same-file occurrence winning', () => {
    const csv = 'Date,Memo,Amount,Status,ID\n2026-01-01,Cafe,1,cleared,x\n2026-01-02,Other,2,,x\n01/03/2026,  A   Memo  ,3,,\n2026-01-03,A Memo,3,cleared,\n2026-01-04,Fresh,4,pending,\n';
    const m = { date: 'Date', memo: 'Memo', amount: 'Amount', status: 'Status', externalId: 'ID' } as const;
    const first = buildCsvImportPreview({ csv, mapping: m, accountId: 'a', orientation: 'positive-is-income' });
    expect(first.groups.accepted).toHaveLength(3);
    expect(first.groups.duplicate.map((r) => r.source.record)).toEqual([3, 5]);
    const persisted = new Set([first.groups.accepted[2]!.dedupeKey]);
    const second = buildCsvImportPreview({ csv, mapping: m, accountId: 'a', orientation: 'positive-is-income', previouslyPersistedKeys: persisted });
    expect(second.groups.duplicate.map((r) => r.source.record)).toEqual([3, 5, 6]);
    expect(first.groups.accepted[0]!.dedupeKey).toContain(CSV_ADAPTER_VERSION);
    expect(first.groups.accepted[0]!.dedupeKey).toContain('account-1'.slice(0, 1));
  });

  it('rejects row width mismatches and preserves multiline record line identity', () => {
    const csv = 'Date,Memo,Amount\n2026-01-01,"line one\nline two",1\n2026-01-02,too,few,fields\n';
    const preview = buildCsvImportPreview({ csv, mapping: { date: 'Date', memo: 'Memo', amount: 'Amount' }, accountId: 'a', orientation: 'positive-is-income' });
    expect(preview.groups.accepted[0]?.source).toEqual({ record: 2, line: 2 });
    expect(preview.groups.invalid[0]).toMatchObject({
      source: { record: 3, line: 4 },
      reasons: expect.arrayContaining([expect.stringContaining('columns')]),
    });
  });

  it('rejects empty account ids and mapping errors before row processing', () => {
    expect(() => buildCsvImportPreview({ csv: 'D,M,A\n2026-01-01,x,1', mapping: { date: 'D', memo: 'M', amount: 'A' }, accountId: '', orientation: 'positive-is-income' })).toThrow(/account/);
    expect(() => buildCsvImportPreview({ csv: 'D,M,A\n2026-01-01,x,1', mapping: { date: 'D', memo: 'M', amount: 'M' }, accountId: 'a', orientation: 'positive-is-income' })).toThrow(/mapping/);
  });
});
