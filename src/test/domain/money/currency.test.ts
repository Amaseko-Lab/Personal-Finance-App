import { describe, expect, it } from 'vitest';
import { TWO_DECIMAL_CURRENCIES } from '../../../domain/money/currency';

describe('TWO_DECIMAL_CURRENCIES', () => {
  it('contains only recognized ISO currency codes', () => {
    const knownCurrencyCodes = new Set(Intl.supportedValuesOf('currency'));
    expect(TWO_DECIMAL_CURRENCIES.length).toBeGreaterThan(0);
    for (const currency of TWO_DECIMAL_CURRENCIES) {
      expect(knownCurrencyCodes.has(currency), currency).toBe(true);
    }
  });

  it('lists only currencies whose minor unit has exactly two digits', () => {
    // `Money` stores two decimals, so a zero- or three-decimal currency must never be offered.
    for (const currency of TWO_DECIMAL_CURRENCIES) {
      const { minimumFractionDigits, maximumFractionDigits } =
        new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions();
      expect([currency, minimumFractionDigits, maximumFractionDigits]).toEqual([currency, 2, 2]);
    }
  });
});
