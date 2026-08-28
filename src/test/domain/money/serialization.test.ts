import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { InvalidMoneyError } from '../../../domain/money/errors';

const USD = 'USD';

describe('Money — decimal string representation', () => {
  it('formats to a fixed two-decimal canonical string', () => {
    expect(Money.fromMinorUnits(1099n, USD).toDecimalString()).toBe('10.99');
    expect(Money.fromMinorUnits(0n, USD).toDecimalString()).toBe('0.00');
    expect(Money.fromMinorUnits(1050n, USD).toDecimalString()).toBe('10.50');
    expect(Money.fromMinorUnits(-1050n, USD).toDecimalString()).toBe('-10.50');
  });

  it('round-trips through decimal strings without precision loss', () => {
    const values = ['0', '0.00', '10', '10.5', '10.50', '-10.50', '1234.56', '0.01', '-0.01'];
    for (const v of values) {
      const m = Money.fromDecimalString(v, USD);
      // canonical output always has two decimal places
      const canonical = m.toDecimalString();
      expect(canonical).toMatch(/^-?\d+\.\d{2}$/);
      // parsing the canonical form reproduces the exact value
      expect(Money.fromDecimalString(canonical, USD).toDecimalString()).toBe(canonical);
    }
  });
});

describe('Money — JSON serialization', () => {
  it('toJSON is lossless and JSON-safe', () => {
    const m = Money.fromDecimalString('-10.50', USD);
    const json = JSON.stringify(m);
    const parsed = JSON.parse(json);
    expect(parsed).toEqual({ minorUnits: '-1050', currency: 'USD' });
  });

  it('round-trips through JSON.stringify/parse + fromJSON without precision loss', () => {
    const values = ['0', '0.01', '10.50', '-1234.56', '9007199254740993.00'];
    for (const v of values) {
      const original = Money.fromDecimalString(v, USD);
      const restored = Money.fromJSON(JSON.parse(JSON.stringify(original)));
      expect(restored.minorUnits).toBe(original.minorUnits);
      expect(restored.currency).toBe(original.currency);
    }
  });

  it('rejects malformed JSON objects', () => {
    expect(() => Money.fromJSON({ minorUnits: 'not-a-number', currency: 'USD' })).toThrow(
      InvalidMoneyError,
    );
    expect(() => Money.fromJSON({ minorUnits: '1050' })).toThrow(InvalidMoneyError);
    expect(() => Money.fromJSON(42)).toThrow(InvalidMoneyError);
    expect(() => Money.fromJSON({ minorUnits: '1050', currency: 'USD' })).not.toThrow(); // valid
  });

  it('rejects an invalid currency in JSON', () => {
    expect(() => Money.fromJSON({ minorUnits: '1050', currency: 'usd' })).toThrow(
      InvalidMoneyError,
    );
  });
});

describe('Money — formatting boundary', () => {
  it('formats as currency with the configured symbol', () => {
    const money = Money.fromDecimalString('10.50', USD);
    expect(money.format('en-US')).toBe('$10.50');
  });

  it('formatting does not mutate the financial value', () => {
    const money = Money.fromMinorUnits(1099n, USD);
    money.format('en-US');
    expect(money.minorUnits).toBe(1099n);
  });

  it('negative values format with the locale sign convention', () => {
    const money = Money.fromDecimalString('-10.50', USD);
    expect(money.format('en-US')).toBe('-$10.50');
  });

  it('is exact for values needing careful rounding (0.105 avoided as float)', () => {
    // If we had used 10.99 * 100 = 1098.99 float, format could differ. Here it is exact.
    expect(Money.fromDecimalString('10.99', USD).format('en-US')).toBe('$10.99');
  });

  it('formats a non-default currency code end to end', () => {
    expect(Money.fromMinorUnits(1234n, 'EUR').format('de-DE')).not.toHaveLength(0);
  });
});