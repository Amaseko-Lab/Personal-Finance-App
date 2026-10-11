import { describe, expect, it } from 'vitest';
import { buildCsvImportPreview, parseAmount, type CsvAmountFormat } from '../../import';

const mapping = { date: 'Date', memo: 'Memo', amount: 'Amount' };

describe('CSV currency symbols', () => {
  it.each([
    ['$12', 'JPY', 'USD'],
    ['¥12', 'USD', 'JPY'],
  ])('rejects %s in %s accounts', (raw, currency, sourceCurrency) => {
    expect(() => parseAmount(raw, 'us-grouped', currency)).toThrow(new RegExp(`${sourceCurrency}.*account.*${currency}`));
  });

  it.each([
    ['$', 'CAD'],
    ['$', 'AUD'],
    ['$', 'MXN'],
    ['¥', 'CNY'],
  ])('accepts the shared symbol %s in %s accounts', (symbol, currency) => {
    const preview = buildCsvImportPreview({
      csv: `Date,Memo,Amount\n2026-01-01,Tea,${symbol}12.34\n`,
      mapping, accountId: 'a', orientation: 'positive-is-income', currency, amountFormat: 'us-grouped',
    });
    expect(preview.groups.invalid).toEqual([]);
    expect(preview.commitReady.transactions).toHaveLength(1);
    expect(preview.acceptedTotal.currency).toBe(currency);
    expect(preview.acceptedTotal.minorUnits).toBe(1234n);
  });

  it.each([
    ['$', 'EUR'],
    ['$', 'GBP'],
    ['¥', 'EUR'],
    ['¥', 'GBP'],
    ['¥', 'CAD'],
  ])('rejects %s in %s accounts, which it can never mean', (symbol, currency) => {
    expect(() => parseAmount(`${symbol}12.34`, 'us-grouped', currency)).toThrow(new RegExp(`account is in ${currency}`));
    expect(() =>
      buildCsvImportPreview({
        csv: `Date,Memo,Amount\n2026-01-01,Tea,${symbol}12.34\n`,
        mapping, accountId: 'a', orientation: 'positive-is-income', currency, amountFormat: 'us-grouped',
      }),
    ).toThrow(new RegExp(`account is in ${currency}`));
  });

  it.each([
    ['€12.34', 'us-grouped', 'EUR', 1234n],
    ['-£12.34', 'us-grouped', 'GBP', -1234n],
    ['(€12,34)', 'eu-grouped', 'EUR', -1234n],
    ['$12.34', 'us-grouped', 'USD', 1234n],
    ['¥12', 'us-grouped', 'JPY', 1200n],
  ] as const)('accepts %s for %s in %s', (raw, format, currency, minorUnits) => {
    const amount = parseAmount(raw, format, currency);
    expect(amount.currency).toBe(currency);
    expect(amount.minorUnits).toBe(minorUnits);
  });

  it.each([
    ['€12.34', 'us-grouped', 'USD', 'EUR'],
    ['-£12.34', 'us-grouped', 'USD', 'GBP'],
    ['(€12,34)', 'eu-grouped', 'GBP', 'EUR'],
    ['£12,34', 'eu-grouped', 'EUR', 'GBP'],
    ['€12.34', 'us-grouped', 'CAD', 'EUR'],
    ['£12.34', 'us-grouped', 'AUD', 'GBP'],
    ['€12.34', 'us-grouped', 'CNY', 'EUR'],
  ] as const)('blocks the whole file for %s in a %s %s account', (raw, format, currency, sourceCurrency) => {
    // The first row is valid: a mismatch later must not permit a partial import.
    const plain = format === 'eu-grouped' ? '1,00' : '1.00';
    expect(() => buildCsvImportPreview({
      csv: `Date,Memo,Amount\n2026-01-01,Valid,"${plain}"\n2026-01-02,Foreign,"${raw}"\n`,
      mapping, accountId: 'a', orientation: 'positive-is-income', currency, amountFormat: format,
    })).toThrow(new RegExp(`${sourceCurrency}.*account.*${currency}.*never converted`));
  });

  it.each(['debit', 'credit'] as const)('checks symbols in the %s column', (column) => {
    expect(() => buildCsvImportPreview({
      csv: `Date,Memo,Debit,Credit\n2026-01-01,Valid,,1.00\n2026-01-02,Foreign,${column === 'debit' ? '£2.00,' : ',€2.00'}\n`,
      mapping: { date: 'Date', memo: 'Memo', amount: '', debit: 'Debit', credit: 'Credit' },
      accountId: 'a', orientation: 'positive-is-income', currency: 'USD', amountFormat: 'us-grouped',
    })).toThrow(/account.*USD.*never converted/);
  });

  it('does not let an invalid debit hide a foreign-currency credit', () => {
    expect(() => buildCsvImportPreview({
      csv: 'Date,Memo,Debit,Credit\n2026-01-01,Valid,,1.00\n2026-01-02,Foreign,nope,€2.00\n',
      mapping: { date: 'Date', memo: 'Memo', amount: '', debit: 'Debit', credit: 'Credit' },
      accountId: 'a', orientation: 'positive-is-income', currency: 'USD', amountFormat: 'us-grouped',
    })).toThrow(/EUR.*account.*USD.*never converted/);
  });

  it.each(['plain', 'us-grouped', 'eu-grouped'] as const)('keeps symbol-free %s imports and their provenance unchanged', (amountFormat: CsvAmountFormat) => {
    const raw = amountFormat === 'eu-grouped' ? '12,34' : '12.34';
    const input = { csv: `Date,Memo,Amount\n2026-01-01,Tea,"${raw}"\n`, mapping, accountId: 'a', orientation: 'positive-is-expense' as const, currency: 'GBP', amountFormat };
    const preview = buildCsvImportPreview(input);
    expect(preview.commitReady.transactions[0]!.amount.minorUnits).toBe(-1234n);
    expect(preview.commitReady.provenance).toEqual([{
      source: { record: 2, line: 2 },
      dedupeKey: JSON.stringify(['csv-v1', 'a', 'tuple', '2026-01-01', '-1234', 'cleared', 'Tea']),
    }]);
    const repeated = buildCsvImportPreview({ ...input, previouslyPersistedKeys: new Set([preview.commitReady.provenance[0]!.dedupeKey]) });
    expect(repeated.groups.duplicate).toHaveLength(1);
    expect(repeated.commitReady.transactions).toHaveLength(0);
  });
});
