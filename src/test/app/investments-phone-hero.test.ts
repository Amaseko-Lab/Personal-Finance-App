import { describe, expect, it } from 'vitest';
import { investedShareBp } from '../../app/investments/query';
import { Money } from '../../domain/money';

const usd = (s: string): Money => Money.fromDecimalString(s, 'USD');
const model = (invested: string, worth: string) =>
  ({ performance: { marketValue: usd(invested) }, marketNetWorth: usd(worth) }) as unknown as Parameters<typeof investedShareBp>[0];

describe('the share of net worth that is invested', () => {
  it('is the market value over net worth at market value, in basis points', () => {
    expect(investedShareBp(model('69.00', '100.00'))).toBe(6900n);
    expect(investedShareBp(model('1.00', '3.00'))).toBe(3333n);
  });
  it('is not shown with nothing invested or a net worth of zero or less', () => {
    expect(investedShareBp(model('0.00', '100.00'))).toBeNull();
    expect(investedShareBp(model('50.00', '0.00'))).toBeNull();
    expect(investedShareBp(model('50.00', '-10.00'))).toBeNull();
  });
});
