import { afterEach, describe, expect, it } from 'vitest';
import { month } from '../../domain/budget/month';
import { loadOverview } from '../../app/overview/query';
import { createScenario } from '../../app/plan/commands';
import { loadPlan } from '../../app/plan/query';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createMemoryStore, type Store } from '../../store';

let store: Store | null = null;
afterEach(async () => { await store?.close(); store = null; });

async function seeded(): Promise<Store> {
  store = await createMemoryStore();
  await seedPortfolio(store);
  return store;
}

const text = (m: { toDecimalString(): string }): string => m.toDecimalString();

describe('dashboard read model (roadmap Stage 17)', () => {
  it('adds market-value net worth and the portfolio from the same snapshot', async () => {
    const model = await loadOverview(await seeded(), '2026-09');
    expect(text(model.netWorth)).toBe('70700.00');
    expect(text(model.market.ledgerNetWorth)).toBe('70700.00');
    expect(text(model.market.marketAdjustment)).toBe('8350.00');
    expect(text(model.market.marketNetWorth)).toBe('79050.00');
    expect(model.market.marketAccountCount).toBe(1);
    expect(model.investments).not.toBeNull();
    expect(text(model.investments!.marketValue)).toBe('40350.00');
    expect(text(model.investments!.netContributions)).toBe('32000.00');
    expect(text(model.investments!.gain)).toBe('8350.00');
    expect(model.investments!.gainBp).toBe(2609n);
    expect(model.investments!.allocation.map((s) => [s.assetClass, text(s.value)])).toEqual([
      ['stocks', '36750.00'],
      ['bonds', '3600.00'],
    ]);
  });

  it('reports the six most recent months of flow, the savings rate and spending by category', async () => {
    const model = await loadOverview(await seeded(), '2026-09');
    expect(model.recentFlow.periods.map((p) => p.month)).toEqual(['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09']);
    expect(model.recentFlow.periods.every((p) => text(p.income) === '6000.00' && text(p.spending) === '3000.00')).toBe(true);
    expect(model.savingsRateBp).toBe(5000n);
    expect(model.spendingByCategory.map((c) => [c.categoryId, c.label, text(c.value)])).toEqual([
      ['rent', 'Rent', '2000.00'],
      ['groceries', 'Groceries', '600.00'],
      ['dining', 'Dining', '250.00'],
      ['utilities', 'Utilities', '150.00'],
    ]);
  });

  it('names every category, including one with no spending in the month, so any row can show its category', async () => {
    const model = await loadOverview(await seeded(), '2026-09');
    expect(model.spendingByCategory.some((c) => c.categoryId === 'salary')).toBe(false);
    expect(Object.fromEntries(model.categoryNames)).toEqual({
      salary: 'Salary', rent: 'Rent', groceries: 'Groceries', dining: 'Dining', utilities: 'Utilities',
    });
  });

  it('orders budget rows overspent first, then by spending, with exact usage', async () => {
    const model = await loadOverview(await seeded(), '2026-09');
    expect(model.budgetRows.map((r) => [r.name, text(r.spent), text(r.available), r.isOverspent, r.usedBp])).toEqual([
      ['Dining', '250.00', '200.00', true, 12500n],
      ['Rent', '2000.00', '2000.00', false, 10000n],
      ['Groceries', '600.00', '650.00', false, 9231n],
      ['Utilities', '150.00', '150.00', false, 10000n],
    ]);
  });

  it('lists goal progress in basis points', async () => {
    const model = await loadOverview(await seeded(), '2026-09');
    expect(model.goalRows.map((g) => [g.name, text(g.saved), text(g.target), g.completionBps, g.isComplete])).toEqual([
      ['Emergency fund', '10000.00', '20000.00', 5000, false],
      ['Vacation', '500.00', '4000.00', 1250, false],
    ]);
  });

  it('has no savings rate without income and no investments without an investment account', async () => {
    store = await createMemoryStore();
    const model = await loadOverview(store, '2026-09');
    expect(model.savingsRateBp).toBeNull();
    expect(model.investments).toBeNull();
    expect(model.plan).toBeNull();
    expect(model.spendingByCategory).toEqual([]);
    expect(model.budgetRows).toEqual([]);
  });

  it('projects the first saved plan exactly as the Plan page does', async () => {
    const s = await seeded();
    expect((await loadOverview(s, '2026-09')).plan).toBeNull();
    const scenario = await createScenario(s, 'USD', 'Base plan');
    await createScenario(s, 'USD', 'Bold', { ...scenario, expectedReturnBp: 800 });
    const model = await loadOverview(s, '2026-09');
    const plan = await loadPlan(s, month('2026-09'), scenario.id);
    expect(model.plan).not.toBeNull();
    expect(model.plan!.name).toBe('Base plan');
    expect(model.plan!.scenarioCount).toBe(2);
    expect(model.plan!.finalNetWorth.equals(plan.active.result.base.final.netWorth)).toBe(true);
    expect(model.plan!.finalRealNetWorth.equals(plan.active.result.base.final.realNetWorth)).toBe(true);
    const fi = plan.active.result.base.milestones.find((m) => m.kind === 'financial-independence');
    expect(model.plan!.fiMonth).toBe(fi?.month ?? null);
  });
});
