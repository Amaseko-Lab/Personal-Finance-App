import { describe, it, expect } from 'vitest';
import { Money } from '../../../domain/money/money';
import {
  rolloverCarry,
  assertRolloverPolicy,
  ROLLOVER_POLICIES,
  policyCarriesDeficit,
} from '../../../domain/budget/rollover-policy';
import { InvalidRolloverPolicyError } from '../../../domain/budget/errors';

const money = (s: string) => Money.fromDecimalString(s);

describe('rollover policy table (§17)', () => {
  // For a previous-month remaining value, the carry into next month is:
  //   | prev remaining | none | surplus_only | full |
  //   | +100           | 0    | +100         | +100 |
  //   | 0              | 0    | 0            | 0    |
  //   | -100           | 0    | 0            | -100 |
  const table: Array<{
    remaining: string;
    none: string;
    surplus_only: string;
    full: string;
  }> = [
    { remaining: '100.00', none: '0.00', surplus_only: '100.00', full: '100.00' },
    { remaining: '0.00', none: '0.00', surplus_only: '0.00', full: '0.00' },
    { remaining: '-100.00', none: '0.00', surplus_only: '0.00', full: '-100.00' },
  ];

  for (const { remaining, none, surplus_only, full } of table) {
    it(`${remaining} → none=${none} surplus_only=${surplus_only} full=${full}`, () => {
      const r = money(remaining);
      expect(rolloverCarry('none', r).equals(money(none))).toBe(true);
      expect(rolloverCarry('surplus_only', r).equals(money(surplus_only))).toBe(true);
      expect(rolloverCarry('full', r).equals(money(full))).toBe(true);
    });
  }
});

describe('rollover policy — policy-level rules', () => {
  it('none never carries anything', () => {
    expect(rolloverCarry('none', money('250.00')).isZero()).toBe(true);
    expect(rolloverCarry('none', money('-250.00')).isZero()).toBe(true);
  });

  it('surplus_only never carries a negative amount', () => {
    expect(rolloverCarry('surplus_only', money('250.00')).minorUnits).toBe(25000n);
    expect(rolloverCarry('surplus_only', money('-250.00')).isZero()).toBe(true);
    expect(rolloverCarry('surplus_only', money('0.00')).isZero()).toBe(true);
  });

  it('full carries the exact previous remaining', () => {
    expect(rolloverCarry('full', money('250.00')).minorUnits).toBe(25000n);
    expect(rolloverCarry('full', money('-250.00')).minorUnits).toBe(-25000n);
    expect(rolloverCarry('full', money('0.00')).isZero()).toBe(true);
  });

  it('rolloverCarry preserves currency and does not mutate its operand', () => {
    const rem = money('150.00');
    const out = rolloverCarry('full', rem);
    expect(out.currency).toBe('USD');
    expect(out.minorUnits).toBe(15000n);
    // original intact
    expect(rem.minorUnits).toBe(15000n);
  });

  it('only full rolls a deficit', () => {
    expect(policyCarriesDeficit('none')).toBe(false);
    expect(policyCarriesDeficit('surplus_only')).toBe(false);
    expect(policyCarriesDeficit('full')).toBe(true);
  });
});

describe('rollover policy — validation', () => {
  it('accepts the three known policies', () => {
    for (const p of ROLLOVER_POLICIES) {
      expect(assertRolloverPolicy(p as string)).toBe(p);
    }
  });

  it('rejects unknown policies', () => {
    expect(() => assertRolloverPolicy('monthly')).toThrow(InvalidRolloverPolicyError);
    expect(() => assertRolloverPolicy('')).toThrow(InvalidRolloverPolicyError);
    expect(() => assertRolloverPolicy('FULL')).toThrow(InvalidRolloverPolicyError);
  });

  it('ROLLOVER_POLICIES is exactly the three policies', () => {
    expect(ROLLOVER_POLICIES).toEqual(['none', 'surplus_only', 'full']);
  });
});