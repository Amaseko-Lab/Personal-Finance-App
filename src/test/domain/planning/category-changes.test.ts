import { describe, expect, it } from 'vitest';
import { Money } from '../../../domain/money/money';
import {
  adjustedSpending,
  createPlanScenario,
  defaultScenarioInput,
  InvalidScenarioError,
} from '../../../domain/planning';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const scenario = (changes?: { categoryId: string; change: Money }[]) =>
  createPlanScenario({ ...defaultScenarioInput('p', 'USD'), ...(changes !== undefined ? { categoryChanges: changes } : {}) });

describe('plan category changes (factory)', () => {
  it('defaults to no changes and keeps valid signed changes exactly', () => {
    expect(scenario().categoryChanges).toEqual([]);
    const made = scenario([{ categoryId: 'food', change: usd('-200') }, { categoryId: 'fun', change: usd('50.25') }]);
    expect(made.categoryChanges.map((c) => [c.categoryId, c.change.toDecimalString()])).toEqual([['food', '-200.00'], ['fun', '50.25']]);
  });

  it('rejects a zero change, a duplicate category and a change in another currency', () => {
    expect(() => scenario([{ categoryId: 'food', change: usd('0') }])).toThrow(InvalidScenarioError);
    expect(() => scenario([{ categoryId: 'food', change: usd('0') }])).toThrow(/zero/);
    expect(() => scenario([{ categoryId: 'food', change: usd('1') }, { categoryId: 'food', change: usd('2') }])).toThrow(/duplicate category change/);
    expect(() => scenario([{ categoryId: 'food', change: Money.fromDecimalString('5', 'EUR') }])).toThrow(/EUR/);
    expect(() => scenario([{ categoryId: '', change: usd('5') }])).toThrow(/category/);
  });
});

describe('adjusted spending', () => {
  const change = (categoryId: string, amount: string) => ({ categoryId, change: usd(amount) });

  it('adds the exact sum of the changes to the basis', () => {
    const result = adjustedSpending(usd('3000'), [change('a', '-200'), change('b', '-150'), change('c', '25.50')]);
    expect(result.spending.toDecimalString()).toBe('2675.50');
    expect(result.changeTotal.toDecimalString()).toBe('-324.50');
    expect(result.clamped).toBe(false);
  });

  it('is the basis unchanged when there are no changes', () => {
    const result = adjustedSpending(usd('3000'), []);
    expect(result.spending.toDecimalString()).toBe('3000.00');
    expect(result.changeTotal.isZero()).toBe(true);
    expect(result.clamped).toBe(false);
  });

  it('holds spending at zero and says so when the changes would go below it', () => {
    const result = adjustedSpending(usd('100'), [change('a', '-150')]);
    expect(result.spending.toDecimalString()).toBe('0.00');
    expect(result.changeTotal.toDecimalString()).toBe('-150.00');
    expect(result.clamped).toBe(true);
    // Exactly zero is not clamped.
    expect(adjustedSpending(usd('100'), [change('a', '-100')]).clamped).toBe(false);
  });
});
