import { describe, expect, it } from 'vitest';
import { boardMoney, horizonLabel } from '../../app/plan/PhonePlan';
import { Money } from '../../domain/money/money';

describe('phone Plan helpers', () => {
  it('writes money as the board does: currency, then the figure, signed when negative', () => {
    expect(boardMoney('SGD', Money.fromDecimalString('5882.11', 'SGD'))).toBe('SGD 5,882.11');
    expect(boardMoney('SGD', Money.fromDecimalString('79050', 'SGD'))).toBe('SGD 79,050');
    expect(boardMoney('SGD', Money.fromDecimalString('-1200.5', 'SGD'))).toBe('SGD -1,200.50');
  });

  it('names the horizon in years', () => {
    expect(horizonLabel(30)).toBe('Net worth in 30 years, if you stick to your plan');
    expect(horizonLabel(1)).toBe('Net worth in 1 year, if you stick to your plan');
  });
});
