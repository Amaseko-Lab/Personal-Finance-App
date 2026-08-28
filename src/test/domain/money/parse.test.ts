import { describe, it, expect } from 'vitest';
import { parseDecimalToMinorUnits } from '../../../domain/money/parse';
import { InvalidMoneyError } from '../../../domain/money/errors';

describe('parseDecimalToMinorUnits — narrow strict decimal parser', () => {
  it('parses whole zero', () => {
    expect(parseDecimalToMinorUnits('0')).toBe(0n);
  });

  it('parses zero with two decimals', () => {
    expect(parseDecimalToMinorUnits('0.00')).toBe(0n);
  });

  it('parses whole positive value as minor units', () => {
    expect(parseDecimalToMinorUnits('10')).toBe(1000n);
  });

  it('parses a single fractional digit, zero-padded', () => {
    expect(parseDecimalToMinorUnits('10.5')).toBe(1050n);
  });

  it('parses a two-digit fraction', () => {
    expect(parseDecimalToMinorUnits('10.50')).toBe(1050n);
  });

  it('parses a large conventional value', () => {
    expect(parseDecimalToMinorUnits('1234.56')).toBe(123456n);
  });

  it('parses leading plus sign', () => {
    expect(parseDecimalToMinorUnits('+12.34')).toBe(1234n);
  });

  it('parses negative values', () => {
    expect(parseDecimalToMinorUnits('-10.50')).toBe(-1050n);
  });

  it('parses negative whole and negative with single digit', () => {
    expect(parseDecimalToMinorUnits('-3')).toBe(-300n);
    expect(parseDecimalToMinorUnits('-3.5')).toBe(-350n);
  });

  it('rejects more than two decimal places (no silent rounding)', () => {
    expect(() => parseDecimalToMinorUnits('10.555')).toThrow(InvalidMoneyError);
  });

  it('rejects a trailing decimal point with no fraction digits', () => {
    expect(() => parseDecimalToMinorUnits('10.')).toThrow(InvalidMoneyError);
  });

  it('rejects a fractional value with no whole digits', () => {
    expect(() => parseDecimalToMinorUnits('.50')).toThrow(InvalidMoneyError);
  });

  it('rejects empty input', () => {
    expect(() => parseDecimalToMinorUnits('')).toThrow(InvalidMoneyError);
  });

  it('rejects surrounding whitespace', () => {
    expect(() => parseDecimalToMinorUnits(' 10.50')).toThrow(InvalidMoneyError);
    expect(() => parseDecimalToMinorUnits('10.50 ')).toThrow(InvalidMoneyError);
    expect(() => parseDecimalToMinorUnits(' 10.50 ')).toThrow(InvalidMoneyError);
  });

  it('rejects currency symbols', () => {
    expect(() => parseDecimalToMinorUnits('$10.50')).toThrow(InvalidMoneyError);
    expect(() => parseDecimalToMinorUnits('10.50 USD')).toThrow(InvalidMoneyError);
  });

  it('rejects commas / thousands separators', () => {
    expect(() => parseDecimalToMinorUnits('1,000.00')).toThrow(InvalidMoneyError);
  });

  it('rejects scientific notation', () => {
    expect(() => parseDecimalToMinorUnits('1e3')).toThrow(InvalidMoneyError);
    expect(() => parseDecimalToMinorUnits('1.5e2')).toThrow(InvalidMoneyError);
  });

  it('rejects NaN-like and alphabetic input', () => {
    expect(() => parseDecimalToMinorUnits('NaN')).toThrow(InvalidMoneyError);
    expect(() => parseDecimalToMinorUnits('abc')).toThrow(InvalidMoneyError);
  });

  it('rejects a lone sign', () => {
    expect(() => parseDecimalToMinorUnits('-')).toThrow(InvalidMoneyError);
    expect(() => parseDecimalToMinorUnits('+')).toThrow(InvalidMoneyError);
  });

  it('rejects a bare decimal point', () => {
    expect(() => parseDecimalToMinorUnits('.')).toThrow(InvalidMoneyError);
  });

  it('handles very large values beyond double precision exactly', () => {
    const value = '9007199254740993.00'; // 2^53 + 1 major units
    expect(parseDecimalToMinorUnits(value)).toBe(900719925474099300n);
  });
});