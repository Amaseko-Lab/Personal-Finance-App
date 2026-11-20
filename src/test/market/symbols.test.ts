import { describe, expect, it } from 'vitest';
import { mapSymbol } from '../../market/symbols';

describe('mapSymbol', () => {
  it('passes US tickers as they are', () => {
    expect(mapSymbol('ANT')).toEqual({ ok: true, value: { symbol: 'ANT', country: 'United States' } });
    expect(mapSymbol(' brk.b ')).toEqual({ ok: true, value: { symbol: 'BRK.B', country: 'United States' } });
  });

  it('maps Singapore forms to the SGX exchange', () => {
    expect(mapSymbol('D05.SI')).toEqual({ ok: true, value: { symbol: 'D05', exchange: 'SGX' } });
    expect(mapSymbol('SGX:D05')).toEqual({ ok: true, value: { symbol: 'D05', exchange: 'SGX' } });
  });

  it('flags anything ambiguous instead of guessing', () => {
    for (const text of ['D05', 'Apple Inc', '7203.T', 'LSE:VOD', '', 'BTC/USD', 'ANT.XX.YY']) {
      expect(mapSymbol(text)).toEqual({ ok: false, reason: 'ambiguous' });
    }
  });
});
