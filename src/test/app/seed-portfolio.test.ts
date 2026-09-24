import { afterEach, describe, expect, it } from 'vitest';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { loadInvestments } from '../../app/investments/query';
import { createMemoryStore, type Store } from '../../store';

let store: Store | null = null;
afterEach(async () => { await store?.close(); store = null; });

describe('?seed=portfolio corpus', () => {
  it('produces the documented exact figures the browser journeys assert', async () => {
    store = await createMemoryStore();
    const count = await seedPortfolio(store);
    expect(count).toBe(4 + 12 * 11);
    const model = await loadInvestments(store);
    expect(model.ledgerNetWorth.toDecimalString()).toBe('70700.00');
    expect(model.total.toDecimalString()).toBe('40350.00');
    expect(model.performance.marketAdjustment.toDecimalString()).toBe('8350.00');
    expect(model.marketNetWorth.toDecimalString()).toBe('79050.00');
    expect(model.performance.gainBp).toBe(2609n);
    expect(model.performance.unrealizedGain.toDecimalString()).toBe('6650.00');
    expect(await store.integrity()).toBe('');
  });
});
