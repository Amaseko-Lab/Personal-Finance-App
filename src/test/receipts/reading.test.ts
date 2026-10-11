import { describe, expect, it } from 'vitest';
import { RECEIPT_JSON_SCHEMA, parseReceiptReading, parseReceiptReadingText, ReceiptReadError } from '../../receipts';

describe('reading a model reply as untrusted data', () => {
  it('keeps well-formed fields', () => {
    expect(parseReceiptReading({ merchant: '  Corner   Grocer ', date: '2026-05-01', total: '62.10', currency: 'usd' })).toEqual({
      merchant: 'Corner Grocer', date: '2026-05-01', total: '62.10', currency: 'USD',
    });
  });

  it('drops each field that is missing or malformed instead of guessing', () => {
    expect(parseReceiptReading({ merchant: null, date: '2026-02-30', total: 'about 12', currency: 'dollars' })).toEqual({});
    expect(parseReceiptReading({ merchant: 7, date: 20260501, total: 62.1, currency: ['USD'] })).toEqual({});
  });

  it('accepts thousands separators and normalises a whole total', () => {
    expect(parseReceiptReading({ total: '1,234.5' }).total).toBe('1234.50');
    expect(parseReceiptReading({ total: '40' }).total).toBe('40.00');
  });

  it('reads a trailing comma and two digits as the decimal mark', () => {
    expect(parseReceiptReading({ total: '12,50' }).total).toBe('12.50');
    expect(parseReceiptReading({ total: '1.234,50' }).total).toBe('1234.50');
    expect(parseReceiptReading({ total: ' 0,99 ' }).total).toBe('0.99');
  });

  it('keeps comma thousands separators', () => {
    expect(parseReceiptReading({ total: '1,234.50' }).total).toBe('1234.50');
    expect(parseReceiptReading({ total: '1,234' }).total).toBe('1234.00');
    expect(parseReceiptReading({ total: '1,234,567.89' }).total).toBe('1234567.89');
  });

  it('leaves ambiguous comma totals empty', () => {
    for (const total of ['12,5', '12,345,6', '1,23,456', '1,234,50', '12,50.00', '1.234.567', '12,', ',50', '1.23,4']) {
      expect(parseReceiptReading({ total }).total).toBeUndefined();
    }
  });

  it('rejects zero, negative, over-precise and absurd totals', () => {
    expect(parseReceiptReading({ total: '0.00' }).total).toBeUndefined();
    expect(parseReceiptReading({ total: '-5.00' }).total).toBeUndefined();
    expect(parseReceiptReading({ total: '12.345' }).total).toBeUndefined();
    expect(parseReceiptReading({ total: '99999999999.00' }).total).toBeUndefined();
  });

  it('strips control and direction-override characters and caps the merchant length', () => {
    const hidden = String.fromCharCode(0, 0x202e, 0x7);
    const reading = parseReceiptReading({ merchant: `Shop${hidden}${'x'.repeat(200)}` });
    expect(reading.merchant).toMatch(/^Shopx+$/);
    expect(reading.merchant!.length).toBe(100);
  });

  it('refuses a reply that is not a JSON object', () => {
    expect(() => parseReceiptReading('total: 5')).toThrow(ReceiptReadError);
    expect(() => parseReceiptReadingText('not json')).toThrow(ReceiptReadError);
  });

  it('reads a JSON object out of a fenced or chatty reply', () => {
    const fence = '`'.repeat(3);
    expect(parseReceiptReadingText(`Here you go:\n${fence}json\n{"merchant":"Cafe","date":null,"total":"4.50","currency":"EUR"}\n${fence}`)).toEqual({
      merchant: 'Cafe', total: '4.50', currency: 'EUR',
    });
  });

  it('publishes a strict schema in which every field is required and nullable', () => {
    expect(RECEIPT_JSON_SCHEMA.additionalProperties).toBe(false);
    expect([...RECEIPT_JSON_SCHEMA.required].sort()).toEqual(['currency', 'date', 'merchant', 'total']);
    for (const field of Object.values(RECEIPT_JSON_SCHEMA.properties)) expect(field.type).toEqual(['string', 'null']);
  });
});
