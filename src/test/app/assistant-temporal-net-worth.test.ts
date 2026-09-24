import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerLocally, money } from '../../app/assistant/engine';
import { loadOverview, type OverviewModel } from '../../app/overview/query';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createMemoryStore, type Store } from '../../store';

/**
 * Regression for finding M2 (independent verification, 2026-09-24): the
 * assistant's net-worth reply used `model.netWorth` — the ledger's current,
 * all-cleared-dates net worth (`ledger.netWorth()`) — while telling the
 * person it was "as of the end of" the *selected* month. Those two only agree
 * when the selected month is the current one. Selecting a PAST month (the
 * seed portfolio has cleared activity in September, after August) exposes a
 * genuine temporal mismatch: the assistant used to attribute September's
 * activity to August's month-end figure.
 */
describe('assistant net worth respects the selected month (#M2)', () => {
  let store: Store;
  let augustModel: OverviewModel;

  beforeAll(async () => {
    store = await createMemoryStore();
    await seedPortfolio(store);
    augustModel = await loadOverview(store, '2026-08');
  });
  afterAll(async () => { await store.close(); });

  it('the historical August month-end net worth differs from the current (September) all-dates figure', () => {
    // Confirms the fixture actually exercises the mismatch: if these were
    // equal, this test would prove nothing about temporal correctness.
    const augustHistorical = augustModel.netWorthHistory.points.at(-1)!.value;
    expect(augustHistorical.equals(augustModel.netWorth)).toBe(false);
  });

  it('reports the historical end-of-August figure, not the current all-dates figure, for a past selected month', () => {
    const augustHistorical = augustModel.netWorthHistory.points.at(-1)!.value;
    const reply = answerLocally('What is my net worth?', augustModel);
    const prose = reply.text.join(' ');

    expect(prose).toContain(`as of the end of Aug 2026`);
    expect(prose).toContain(`Your net worth was ${money(augustHistorical)}`);
    // The current (September) all-dates figure must not be presented as if
    // it were August's month-end number.
    expect(prose).not.toContain(`Your net worth was ${money(augustModel.netWorth)}`);
    // It should be disclosed separately, as today's figure.
    expect(prose).toContain(`As of today it is ${money(augustModel.netWorth)}`);

    const netWorthFact = reply.facts.find((f) => f.id === 'net-worth');
    expect(netWorthFact?.value).toMatchObject({ kind: 'money' });
    if (netWorthFact?.value.kind === 'money') {
      expect(netWorthFact.value.money.equals(augustHistorical)).toBe(true);
    }
  });
});
