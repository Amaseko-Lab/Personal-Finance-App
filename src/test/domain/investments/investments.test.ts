import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import { createAccount } from '../../../domain/ledger/account';
import {
  Quantity,
  UnitPrice,
  QUANTITY_SCALE,
  PRICE_SCALE,
  MAX_SCALED,
  createHolding,
  createHoldingPrice,
  valueHolding,
  selectCurrentPrice,
  valueInvestments,
  assertHoldingValuable,
  InvalidQuantityError,
  InvalidUnitPriceError,
  InvalidHoldingError,
  InvalidHoldingPriceError,
  HoldingValueOutOfRangeError,
  InvestmentCurrencyMismatchError,
  type Holding,
  type HoldingPrice,
} from '../../../domain/investments';

const q = (s: string): Quantity => Quantity.fromDecimalString(s);
const p = (s: string, currency = 'USD'): UnitPrice => UnitPrice.fromDecimalString(s, currency);
const holding = (over: Partial<Parameters<typeof createHolding>[0]> = {}): Holding =>
  createHolding({ id: 'h1', accountId: 'inv', name: 'Index fund', quantity: q('1'), currency: 'USD', ...over });
const price = (holdingId: string, date: string, value: string): HoldingPrice =>
  createHoldingPrice({ holdingId, date, price: p(value) });

describe('Quantity — exact scaled decimal (scale 8)', () => {
  it('parses whole and fractional quantities exactly', () => {
    expect(QUANTITY_SCALE).toBe(8);
    expect(q('10').scaled).toBe(1_000_000_000n);
    expect(q('1.5').scaled).toBe(150_000_000n);
    expect(q('0.00000001').scaled).toBe(1n);
    expect(q('12.34567891').scaled).toBe(1_234_567_891n);
  });

  it('accepts zero (permissive zero policy)', () => {
    expect(q('0').scaled).toBe(0n);
    expect(q('0.00000000').isZero()).toBe(true);
  });

  it('rejects negative quantities with a specific error', () => {
    expect(() => q('-1')).toThrow(InvalidQuantityError);
    expect(() => q('-1')).toThrow(/must not be negative/);
  });

  it('rejects more than 8 decimals instead of rounding', () => {
    expect(() => q('0.000000001')).toThrow(InvalidQuantityError);
    expect(() => q('1.123456789')).toThrow(/at most 8 decimal places/);
  });

  it('rejects malformed input (no sign, whitespace, grouping, exponent, empty)', () => {
    for (const bad of ['', ' 1', '1 ', '+1', '1,000', '1e3', '.5', '5.', '1.2.3', 'abc', 'NaN', '∞']) {
      expect(() => q(bad), bad).toThrow(InvalidQuantityError);
    }
  });

  it('accepts the signed-64-bit maximum and rejects one unit above it', () => {
    expect(MAX_SCALED).toBe(2n ** 63n - 1n);
    expect(q('92233720368.54775807').scaled).toBe(MAX_SCALED);
    expect(() => q('92233720368.54775808')).toThrow(/exceeds the maximum/);
    expect(() => Quantity.fromScaled(MAX_SCALED + 1n)).toThrow(InvalidQuantityError);
    expect(() => Quantity.fromScaled(-1n)).toThrow(InvalidQuantityError);
  });

  it('round-trips a canonical fixed-scale string losslessly', () => {
    expect(q('1.5').toDecimalString()).toBe('1.50000000');
    expect(q('0').toDecimalString()).toBe('0.00000000');
    expect(q('92233720368.54775807').toDecimalString()).toBe('92233720368.54775807');
    expect(Quantity.fromDecimalString(q('3.14159265').toDecimalString()).scaled).toBe(314_159_265n);
  });

  it('display form trims trailing zeros without changing the value', () => {
    expect(q('1.50000000').toDisplayString()).toBe('1.5');
    expect(q('10').toDisplayString()).toBe('10');
    expect(q('0.00000001').toDisplayString()).toBe('0.00000001');
  });

  it('equality is by exact scaled value', () => {
    expect(q('1.5').equals(q('1.50'))).toBe(true);
    expect(q('1.5').equals(q('1.50000001'))).toBe(false);
  });
});

describe('UnitPrice — exact scaled decimal (scale 6) in one currency', () => {
  it('parses whole and fractional prices exactly with a currency', () => {
    expect(PRICE_SCALE).toBe(6);
    const value = p('412.3');
    expect(value.scaled).toBe(412_300_000n);
    expect(value.currency).toBe('USD');
    expect(p('0.000001').scaled).toBe(1n);
  });

  it('accepts a zero price and rejects a negative one', () => {
    expect(p('0').scaled).toBe(0n);
    expect(() => p('-0.01')).toThrow(InvalidUnitPriceError);
    expect(() => p('-0.01')).toThrow(/must not be negative/);
  });

  it('rejects more than 6 decimals and malformed values', () => {
    expect(() => p('1.0000001')).toThrow(/at most 6 decimal places/);
    for (const bad of ['', '$1', '1,00', '1e2', ' 1', '0x10']) {
      expect(() => p(bad), bad).toThrow(InvalidUnitPriceError);
    }
  });

  it('rejects an invalid currency code', () => {
    expect(() => p('1', 'usd')).toThrow();
  });

  it('accepts the i64 maximum and rejects above it', () => {
    expect(p('9223372036854.775807').scaled).toBe(MAX_SCALED);
    expect(() => p('9223372036854.775808')).toThrow(/exceeds the maximum/);
  });

  it('canonical and display strings', () => {
    expect(p('412.3').toDecimalString()).toBe('412.300000');
    expect(p('412.3').toDisplayString()).toBe('412.30');
    expect(p('0.123456').toDisplayString()).toBe('0.123456');
    expect(p('7').toDisplayString()).toBe('7.00');
  });
});

describe('Holding and HoldingPrice contracts', () => {
  it('creates a holding with optional symbol', () => {
    const h = holding({ symbol: 'VTI' });
    expect(h).toMatchObject({ id: 'h1', accountId: 'inv', name: 'Index fund', symbol: 'VTI', currency: 'USD' });
    expect(holding().symbol).toBeUndefined();
    expect('symbol' in holding()).toBe(false);
  });

  it('rejects missing id/account/name, empty symbol and bad currency', () => {
    expect(() => holding({ id: '' })).toThrow(InvalidHoldingError);
    expect(() => holding({ accountId: '' })).toThrow(InvalidHoldingError);
    expect(() => holding({ name: '' })).toThrow(InvalidHoldingError);
    expect(() => holding({ symbol: '' })).toThrow(InvalidHoldingError);
    expect(() => holding({ currency: 'XX' })).toThrow();
  });

  it('rejects a quantity that is not a Quantity', () => {
    expect(() => holding({ quantity: 1 as unknown as Quantity })).toThrow(InvalidHoldingError);
  });

  it('creates a dated price observation and validates its date', () => {
    const obs = price('h1', '2026-09-01', '10.5');
    expect(obs.holdingId).toBe('h1');
    expect(String(obs.date)).toBe('2026-09-01');
    expect(obs.price.scaled).toBe(10_500_000n);
    expect(() => price('h1', '2026-02-30', '1')).toThrow();
    expect(() => price('', '2026-09-01', '1')).toThrow(InvalidHoldingPriceError);
  });
});

describe('valueHolding — quantity × price rounded half-up to cents', () => {
  it('computes exact whole-unit values', () => {
    expect(valueHolding(q('10'), p('412.3')).equals(Money.fromDecimalString('4123.00'))).toBe(true);
  });

  it('computes fractional quantity × fractional price exactly', () => {
    // 1.5 × 123.456789 = 185.1851835 → 185.19
    expect(valueHolding(q('1.5'), p('123.456789')).toDecimalString()).toBe('185.19');
    // 0.12345678 × 98.7654 = 12.19318... (12.193180...)
    expect(valueHolding(q('0.12345678'), p('98.7654')).toDecimalString()).toBe('12.19');
  });

  it('rounds exactly half a cent up and just-below-half down', () => {
    // 0.005 exactly → 0.01
    expect(valueHolding(q('1'), p('0.005')).toDecimalString()).toBe('0.01');
    // 0.004999 → 0.00
    expect(valueHolding(q('1'), p('0.004999')).toDecimalString()).toBe('0.00');
    // 3 × 0.335 = 1.005 → 1.01
    expect(valueHolding(q('3'), p('0.335')).toDecimalString()).toBe('1.01');
    // smallest units: 1e-8 × 1e-6 → 0.00
    expect(valueHolding(q('0.00000001'), p('0.000001')).toDecimalString()).toBe('0.00');
    // 0.5 × 0.01 = 0.005 → 0.01
    expect(valueHolding(q('0.5'), p('0.01')).toDecimalString()).toBe('0.01');
    // 0.49999999 × 0.01 = 0.0049999999 → 0.00
    expect(valueHolding(q('0.49999999'), p('0.01')).toDecimalString()).toBe('0.00');
  });

  it('values zero quantity or zero price at exactly zero', () => {
    expect(valueHolding(q('0'), p('500')).isZero()).toBe(true);
    expect(valueHolding(q('5'), p('0')).isZero()).toBe(true);
  });

  it('carries the price currency', () => {
    expect(valueHolding(q('2'), p('1.25', 'EUR')).currency).toBe('EUR');
  });

  it('accepts a value at the i64 minor-unit boundary and rejects overflow', () => {
    // 92233720368547758.07 = max i64 minor units; quantity 1 × that price overflows price scale,
    // so use quantity 10000 × price 9223372036854.775807 → 92233720368547758.07
    const atMax = valueHolding(q('10000'), p('9223372036854.775807'));
    expect(atMax.minorUnits).toBe(MAX_SCALED);
    expect(() => valueHolding(q('10000.00000001'), p('9223372036854.775807'))).toThrow(HoldingValueOutOfRangeError);
    expect(() => valueHolding(q('92233720368.54775807'), p('9223372036854.775807'))).toThrow(HoldingValueOutOfRangeError);
    expect(() => assertHoldingValuable(q('92233720368'), [p('9223372036854')])).toThrow(HoldingValueOutOfRangeError);
    expect(() => assertHoldingValuable(q('1'), [p('1'), p('2')])).not.toThrow();
  });

  it('never uses binary floating point (exceeds 2^53 exactly)', () => {
    // 2^53 + 1 cents would be lost by a float path.
    const value = valueHolding(q('1000'), p('90071992547.40993'));
    expect(value.minorUnits).toBe(9_007_199_254_740_993n);
  });
});

describe('selectCurrentPrice — latest dated observation', () => {
  it('selects the greatest date deterministically regardless of input order', () => {
    const prices = [price('h1', '2026-08-01', '10'), price('h1', '2026-09-15', '12'), price('h1', '2026-09-01', '11')];
    expect(selectCurrentPrice(prices)?.price.scaled).toBe(12_000_000n);
    expect(selectCurrentPrice([...prices].reverse())?.price.scaled).toBe(12_000_000n);
  });

  it('returns undefined when there is no observation', () => {
    expect(selectCurrentPrice([])).toBeUndefined();
  });
});

describe('valueInvestments — per holding, per account, total', () => {
  const brokerage = createAccount({ id: 'inv', name: 'Brokerage', type: 'investment' });
  const ira = createAccount({ id: 'ira', name: 'IRA', type: 'investment', archived: true });
  const checking = createAccount({ id: 'chk', name: 'Checking', type: 'checking' });

  it('values, orders and aggregates exactly with missing prices excluded and counted', () => {
    const holdings = [
      holding({ id: 'h-b', name: 'Bonds', quantity: q('3'), accountId: 'inv' }),
      holding({ id: 'h-a', name: 'Apple', symbol: 'AAPL', quantity: q('1.5'), accountId: 'inv' }),
      holding({ id: 'h-c', name: 'Cash sweep', quantity: q('2'), accountId: 'inv' }),
      holding({ id: 'h-i', name: 'Index', quantity: q('0.5'), accountId: 'ira' }),
    ];
    const prices = [
      price('h-a', '2026-09-01', '123.456789'), // 185.19
      price('h-b', '2026-08-31', '0.335'), // 1.005 → 1.01
      price('h-b', '2026-09-02', '0.335'), // latest, same value
      price('h-i', '2026-09-01', '0.01'), // 0.005 → 0.01
    ];
    const result = valueInvestments([checking, ira, brokerage], holdings, prices);
    expect(result.currency).toBe('USD');
    // Only investment accounts, ordered by (name, id).
    expect(result.accounts.map((a) => a.account.id)).toEqual(['inv', 'ira']);
    const inv = result.accounts[0]!;
    expect(inv.holdings.map((h) => h.holding.id)).toEqual(['h-a', 'h-b', 'h-c']);
    expect(inv.holdings[0]!.value?.toDecimalString()).toBe('185.19');
    expect(String(inv.holdings[1]!.currentPrice?.date)).toBe('2026-09-02');
    expect(inv.holdings[1]!.value?.toDecimalString()).toBe('1.01');
    expect(inv.holdings[2]!.currentPrice).toBeUndefined();
    expect(inv.holdings[2]!.value).toBeUndefined();
    expect(inv.holdingsValue.toDecimalString()).toBe('186.20');
    expect(inv.unpricedCount).toBe(1);
    expect(inv.pricedCount).toBe(2);
    const ira1 = result.accounts[1]!;
    expect(ira1.archived).toBe(true);
    expect(ira1.holdingsValue.toDecimalString()).toBe('0.01');
    // The total is the sum of the rounded account values (never re-rounded).
    expect(result.total.toDecimalString()).toBe('186.21');
    expect(result.unpricedCount).toBe(1);
    expect(result.holdingCount).toBe(4);
  });

  it('keeps each holding\'s price history newest first', () => {
    const result = valueInvestments(
      [brokerage],
      [holding({ id: 'h1' })],
      [price('h1', '2026-01-01', '1'), price('h1', '2026-03-01', '3'), price('h1', '2026-02-01', '2')],
    );
    expect(result.accounts[0]!.holdings[0]!.prices.map((x) => String(x.date))).toEqual([
      '2026-03-01', '2026-02-01', '2026-01-01',
    ]);
  });

  it('an investment account without holdings is present with a zero value', () => {
    const result = valueInvestments([brokerage], [], []);
    expect(result.accounts).toHaveLength(1);
    expect(result.accounts[0]!.holdingsValue.isZero()).toBe(true);
    expect(result.total.isZero()).toBe(true);
  });

  it('no investment accounts yields an empty, zero model', () => {
    const result = valueInvestments([checking], [], []);
    expect(result.accounts).toEqual([]);
    expect(result.total.isZero()).toBe(true);
  });

  it('rejects a holding whose account is missing or not an investment account', () => {
    expect(() => valueInvestments([checking], [holding({ accountId: 'chk' })], [])).toThrow(InvalidHoldingError);
    expect(() => valueInvestments([brokerage], [holding({ accountId: 'nope' })], [])).toThrow(InvalidHoldingError);
  });

  it('rejects currency mismatch between account, holding and price', () => {
    expect(() => valueInvestments([brokerage], [holding({ currency: 'EUR' })], [])).toThrow(InvestmentCurrencyMismatchError);
    const eurPrice = createHoldingPrice({ holdingId: 'h1', date: '2026-09-01', price: p('1', 'EUR') });
    expect(() => valueInvestments([brokerage], [holding()], [eurPrice])).toThrow(InvestmentCurrencyMismatchError);
  });

  it('rejects a price for an unknown holding and duplicate observations', () => {
    expect(() => valueInvestments([brokerage], [holding()], [price('ghost', '2026-09-01', '1')])).toThrow(InvalidHoldingPriceError);
    expect(() => valueInvestments([brokerage], [holding()], [price('h1', '2026-09-01', '1'), price('h1', '2026-09-01', '2')])).toThrow(InvalidHoldingPriceError);
  });

  it('rejects duplicate holding ids', () => {
    expect(() => valueInvestments([brokerage], [holding(), holding()], [])).toThrow(InvalidHoldingError);
  });

  it('is deterministic: identical inputs give identical outputs', () => {
    const holdings = [holding({ id: 'x', quantity: q('7.25') }), holding({ id: 'y', name: 'A', quantity: q('2') })];
    const prices = [price('x', '2026-09-01', '3.333333'), price('y', '2026-09-01', '1.005')];
    const a = valueInvestments([brokerage], holdings, prices);
    const b = valueInvestments([brokerage], [...holdings].reverse(), [...prices].reverse());
    expect(a.total.equals(b.total)).toBe(true);
    expect(a.accounts[0]!.holdings.map((h) => h.holding.id)).toEqual(b.accounts[0]!.holdings.map((h) => h.holding.id));
  });
});
