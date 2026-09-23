import { describe, expect, it } from 'vitest';
import {
  CSV_ADAPTER_VERSION,
  buildCsvImportPreview,
  normalizeDate,
  parseAmount,
  parseCsv,
  suggestDelimiter,
  validateColumnMapping,
} from '../../import';

describe('CSV dialect options (roadmap Stage 13)', () => {
  it('parses semicolon and tab separated files under an explicit delimiter', () => {
    const semi = parseCsv('Date;Memo;Amount\n2026-01-02;"Tea; hot";-3.50\n', ';');
    expect(semi.headers).toEqual(['Date', 'Memo', 'Amount']);
    expect(semi.rows[0]!.fields).toEqual(['2026-01-02', 'Tea; hot', '-3.50']);
    const tab = parseCsv('Date\tMemo\tAmount\n2026-01-02\tTea\t-3.50\n', '\t');
    expect(tab.rows[0]!.fields).toEqual(['2026-01-02', 'Tea', '-3.50']);
  });

  it('suggests (never applies) a different separator when only one column is found', () => {
    const wrong = parseCsv('Date;Memo;Amount\n2026-01-02;Tea;-3.50\n');
    expect(wrong.headers).toHaveLength(1);
    expect(suggestDelimiter(wrong.headers, ',')).toBe(';');
    expect(suggestDelimiter(['Date', 'Memo'], ',')).toBeNull();
    expect(suggestDelimiter(['A\tB'], ',')).toBe('\t');
  });

  it('reads each explicit date format and rejects ambiguous mismatches', () => {
    expect(normalizeDate('2026-03-04')).toBe('2026-03-04');
    expect(normalizeDate('03/04/2026')).toBe('2026-03-04');
    expect(normalizeDate('03/04/2026', 'DD/MM/YYYY')).toBe('2026-04-03');
    expect(normalizeDate('31.12.2026', 'DD.MM.YYYY')).toBe('2026-12-31');
    expect(normalizeDate('2026/12/31', 'YYYY/MM/DD')).toBe('2026-12-31');
    expect(() => normalizeDate('2026-03-04', 'DD/MM/YYYY')).toThrow(/expected DD\/MM\/YYYY/);
    expect(() => normalizeDate('31/12/2026', 'MM/DD/YYYY')).toThrow();
    expect(() => normalizeDate(' 2026-03-04')).toThrow(/whitespace/);
  });

  it('parses grouped amount formats exactly and rejects malformed groups', () => {
    expect(parseAmount('$1,234.56', 'us-grouped', 'USD').minorUnits).toBe(123456n);
    expect(parseAmount('(1,234.56)', 'us-grouped', 'USD').minorUnits).toBe(-123456n);
    expect(parseAmount('-$12', 'us-grouped', 'USD').minorUnits).toBe(-1200n);
    expect(parseAmount('1.234,5', 'eu-grouped', 'EUR').minorUnits).toBe(123450n);
    expect(parseAmount('€12,34', 'eu-grouped', 'EUR').minorUnits).toBe(1234n);
    expect(() => parseAmount('1,23.00', 'us-grouped', 'USD')).toThrow();
    expect(() => parseAmount('(12.00', 'us-grouped', 'USD')).toThrow(/unbalanced/);
    expect(() => parseAmount('-(12.00)', 'us-grouped', 'USD')).toThrow(/both/);
    expect(() => parseAmount('1.234', 'us-grouped', 'USD')).toThrow();
    expect(() => parseAmount('$1,234.56', 'plain', 'USD')).toThrow();
  });

  it('supports separate debit and credit columns with exactly one value per row', () => {
    const csv = 'Date,Payee,Debit,Credit\n2026-01-01,Pay,,100.00\n2026-01-02,Food,25.50,\n2026-01-03,Both,1.00,2.00\n2026-01-04,None,,\n2026-01-05,Neg,-3.00,\n';
    const mapping = { date: 'Date', memo: 'Payee', amount: '', debit: 'Debit', credit: 'Credit' };
    expect(validateColumnMapping(['Date', 'Payee', 'Debit', 'Credit'], mapping).ok).toBe(true);
    const preview = buildCsvImportPreview({ csv, mapping, accountId: 'a', orientation: 'positive-is-income' });
    expect(preview.groups.accepted.map((r) => r.transaction.amount.minorUnits)).toEqual([10000n, -2550n]);
    expect(preview.groups.accepted.map((r) => r.transaction.kind)).toEqual(['income', 'expense']);
    expect(preview.groups.invalid.map((r) => r.reasons[0])).toEqual([
      expect.stringMatching(/both debit and credit/),
      expect.stringMatching(/both empty/),
      expect.stringMatching(/must not be negative/),
    ]);
  });

  it('rejects mixing an amount column with debit/credit columns', () => {
    const result = validateColumnMapping(['D', 'M', 'A', 'X'], { date: 'D', memo: 'M', amount: 'A', debit: 'X' });
    expect(result.ok).toBe(false);
    const missing = validateColumnMapping(['D', 'M', 'X'], { date: 'D', memo: 'M', amount: '', debit: 'X' });
    expect(missing.ok).toBe(false);
  });

  it('keeps Stage 6 dedupe keys identical under the default dialect', () => {
    const csv = 'Date,Memo,Amount\n01/15/2026,Coffee,12.34\n';
    const mapping = { date: 'Date', memo: 'Memo', amount: 'Amount' };
    const defaults = buildCsvImportPreview({ csv, mapping, accountId: 'a', orientation: 'positive-is-expense' });
    const explicit = buildCsvImportPreview({ csv, mapping, accountId: 'a', orientation: 'positive-is-expense', delimiter: ',', dateFormat: 'iso-or-us', amountFormat: 'plain' });
    expect(explicit.groups.accepted[0]!.dedupeKey).toBe(defaults.groups.accepted[0]!.dedupeKey);
    expect(defaults.groups.accepted[0]!.dedupeKey).toBe(JSON.stringify([CSV_ADAPTER_VERSION, 'a', 'tuple', '2026-01-15', '-1234', 'cleared', 'Coffee']));
  });

  it('applies day-first dates and grouped amounts end to end', () => {
    const csv = 'Datum;Omschrijving;Bedrag\n31.12.2026;Huur;-1.250,00\n';
    const preview = buildCsvImportPreview({
      csv,
      mapping: { date: 'Datum', memo: 'Omschrijving', amount: 'Bedrag' },
      accountId: 'a', orientation: 'positive-is-income', delimiter: ';', dateFormat: 'DD.MM.YYYY', amountFormat: 'eu-grouped', currency: 'EUR',
    });
    expect(preview.groups.accepted).toHaveLength(1);
    expect(preview.groups.accepted[0]!.transaction.date).toBe('2026-12-31');
    expect(preview.acceptedTotal.minorUnits).toBe(-125000n);
    expect(preview.acceptedTotal.currency).toBe('EUR');
  });
});
