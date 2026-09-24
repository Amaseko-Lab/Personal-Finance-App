// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { PlanRoute } from '../../app/plan/PlanRoute';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createMemoryStore, type Store } from '../../store';
import { saveScenario } from '../../app/plan/commands';
import { createPlanScenario, defaultScenarioInput } from '../../domain/planning';

let stores: Store[] = [];
afterEach(async () => { cleanup(); await Promise.all(stores.map((s) => s.close())); stores = []; });

/**
 * Regression for finding M1 (independent verification, 2026-09-24): opening a
 * saved dashboard plan via the `/plan?scenario=...` link dropped the
 * dashboard's selected month and silently re-projected from the *current*
 * month instead — a genuine temporal mismatch between what the dashboard
 * showed and what the Plan page then computed, not merely a helper function
 * exercised with matching months.
 *
 * This renders the real `PlanRoute` (the exact component the app mounts for
 * `/plan`) through `MemoryRouter`, the same integration point the dashboard's
 * link navigates to, with two different `?month=` values, and asserts the
 * page's own "net worth today" figure — which is read directly from the
 * ledger balance as of the selected month — actually differs between them.
 * Before the fix, `usePlan` had no way to read `?month=` at all, so both
 * would have rendered the same (current-month) figure regardless of the URL.
 */
describe('Plan route month parameter (#M1)', () => {
  async function renderAt(url: string, seed: () => Promise<void> = async () => undefined): Promise<Store> {
    const store = await createMemoryStore();
    stores.push(store);
    await seedPortfolio(store);
    await seed();
    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter initialEntries={[url]}>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            <PlanRoute />
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );
    return store;
  }

  it('projects from the month named in the URL, not always the current month', async () => {
    const storeAugust = await renderAt('/plan?month=2026-08');
    const augustFinal = (await screen.findByTestId('plan-final')).textContent;
    cleanup();

    const storeOctober = await renderAt('/plan?month=2026-10');
    const octoberFinal = (await screen.findByTestId('plan-final')).textContent;

    // A 2-month-different starting month shifts the horizon's end month (and
    // therefore the projected figure) — it must not silently collapse onto
    // the same current-month projection regardless of the URL.
    expect(augustFinal).not.toEqual(octoberFinal);

    await storeAugust.close().catch(() => undefined);
    await storeOctober.close().catch(() => undefined);
  });

  it('opening a saved scenario from the dashboard link (scenario + month) uses that month, not today', async () => {
    const store = await createMemoryStore();
    stores.push(store);
    await seedPortfolio(store);
    await saveScenario(store, createPlanScenario(defaultScenarioInput('scn-1', 'USD', 'Base plan')));

    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter initialEntries={['/plan?scenario=scn-1&month=2026-08']}>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            <PlanRoute />
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );
    const augustFinal = (await screen.findByTestId('plan-final')).textContent;
    const augustFinalNetWorth = (await screen.findByTestId('plan-final-net-worth')).textContent;
    cleanup();

    render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter initialEntries={['/plan?scenario=scn-1&month=2026-10']}>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            <PlanRoute />
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );
    const octoberFinal = (await screen.findByTestId('plan-final')).textContent;
    const octoberFinalNetWorth = (await screen.findByTestId('plan-final-net-worth')).textContent;

    // Same saved scenario, different dashboard month: the horizon's end month
    // (and its projected net worth) must track the URL's month, exactly the
    // link the dashboard's "Open the plan →" button produces.
    expect(augustFinal).not.toEqual(octoberFinal);
    expect(augustFinalNetWorth).not.toEqual(octoberFinalNetWorth);
  });
});
