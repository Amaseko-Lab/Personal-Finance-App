// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { answerLocally } from '../../app/assistant/engine';
import { buildDataSlice } from '../../app/assistant/data-slice';
import { NetWorthRoute } from '../../app/net-worth/NetWorthRoute';
import { OverviewPage } from '../../app/overview/OverviewPage';
import { loadOverview, type OverviewModel } from '../../app/overview/query';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { month } from '../../domain/budget/month';
import { createMemoryStore, type Store } from '../../store';

/**
 * Regression for finding M2 (independent verification, 2026-09-24; round 2).
 *
 * The seed portfolio has cleared activity in September 2026, after the
 * selected month (August 2026), so the two temporal scopes genuinely differ:
 *
 *   - book net worth through Aug 31, 2026 (historical): $67,700.00
 *   - book net worth today, every cleared date (Ledger.netWorth()): $70,700.00
 *   - net worth today with investments at their latest prices: $79,050.00
 *
 * Every surface must pair each amount with a label of the same scope. The
 * original defect showed $70,700.00 labelled "As of Aug 31, 2026" on the
 * Dashboard, the Net Worth page and in the Assistant; these assertions fail
 * against that behaviour.
 */
const AUGUST_END = '$67,700.00';
const TODAY_BOOK = '$70,700.00';
const TODAY_MARKET = '$79,050.00';

let store: Store;
let august: OverviewModel;

beforeEach(async () => {
  store = await createMemoryStore();
  await seedPortfolio(store);
  august = await loadOverview(store, '2026-08');
});
afterEach(async () => {
  cleanup();
  await store.close();
});

describe('net worth temporal scope with a past selected month (#M2)', () => {
  it('the fixture really separates the two scopes', () => {
    expect(august.asOfDate).toBe('2026-08-31');
    expect(august.monthEndNetWorth.toDecimalString()).toBe('67700.00');
    expect(august.netWorthHistory.points.at(-1)!.value.equals(august.monthEndNetWorth)).toBe(true);
    expect(august.netWorth.toDecimalString()).toBe('70700.00');
  });

  it('Dashboard: "As of Aug 31, 2026" shows the August figure; today\'s figures are labelled as today', () => {
    render(
      <MemoryRouter>
        <OverviewPage
          data={{
            model: august, loading: false, error: null, selected: month('2026-08'),
            gotoPreviousMonth: () => undefined, gotoNextMonth: () => undefined, gotoMonth: () => undefined,
            reload: async () => undefined,
          }}
        />
      </MemoryRouter>,
    );
    const headline = screen.getByTestId('net-worth-headline');
    expect(within(headline).getByTestId('net-worth').textContent).toBe(AUGUST_END);
    expect(headline.textContent).toContain('As of Aug 31, 2026');
    expect(headline.textContent).not.toMatch(new RegExp(`\\${TODAY_BOOK}[^]*As of Aug 31, 2026`));
    expect(within(headline).getByTestId('net-worth-today').textContent).toBe(
      `Today: ${TODAY_BOOK} at book value, including cleared activity after Aug 31, 2026`,
    );
    const market = screen.getByTestId('net-worth-market');
    expect(market.textContent).toBe(TODAY_MARKET);
    expect(market.parentElement!.textContent).toContain('Today at market value');
  });

  it('Net Worth page (real route, ?month=2026-08): the August figure under "As of Aug 31, 2026"', async () => {
    const view = render(
      <StoreProvider boot={() => Promise.resolve(store)}>
        <MemoryRouter initialEntries={['/net-worth?month=2026-08']}>
          <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
            <NetWorthRoute />
          </StoreReady>
        </MemoryRouter>
      </StoreProvider>,
    );
    const headline = await screen.findByTestId('net-worth-headline');
    expect(within(headline).getByTestId('net-worth').textContent).toBe(AUGUST_END);
    expect(headline.textContent).toContain('As of Aug 31, 2026');
    expect(within(headline).getByTestId('net-worth-today').textContent).toBe(
      `Today: ${TODAY_BOOK}, including cleared activity after Aug 31, 2026`,
    );
    view.unmount();
  });

  it('Assistant net-worth answer: month-end figure for August, today\'s figures named as today', () => {
    const reply = answerLocally('What is my net worth?', august);
    const prose = reply.text.join(' ');
    expect(prose).toContain(`At the end of Aug 2026 your net worth was ${AUGUST_END} at book value`);
    expect(prose).not.toContain(`Aug 2026 your net worth was ${TODAY_BOOK}`);
    expect(prose).toContain(`Today, including cleared activity after the end of Aug 2026, it is ${TODAY_BOOK} at book value.`);
    expect(prose).toContain(`Today, with investments at your latest prices, it is ${TODAY_MARKET}`);
    const facts = new Map(reply.facts.map((f) => [f.id, f] as const));
    const factMoney = (id: string): string | undefined => {
      const v = facts.get(id)?.value;
      return v?.kind === 'money' ? v.money.toDecimalString() : undefined;
    };
    expect([facts.get('net-worth')?.label, factMoney('net-worth')]).toEqual(['Net worth (book value), end of Aug 2026', '67700.00']);
    expect([facts.get('net-worth-today')?.label, factMoney('net-worth-today')]).toEqual(['Net worth (book value), today', '70700.00']);
    expect([facts.get('net-worth-market')?.label, factMoney('net-worth-market')]).toEqual(['Net worth at market value, today (latest prices)', '79050.00']);
  });

  it('Assistant summary: never puts the August book value and today\'s market value in one unscoped phrase', () => {
    const reply = answerLocally('How am I doing this month?', august);
    const prose = reply.text.join(' ');
    expect(prose).toContain(
      `Net worth at the end of Aug 2026: ${AUGUST_END} at book value; today: ${TODAY_BOOK} at book value, ${TODAY_MARKET} with investments at their latest prices.`,
    );
    const fact = reply.facts.find((f) => f.id === 'net-worth')!;
    expect(fact.label).toBe('Net worth (book value), end of Aug 2026');
    expect(fact.value.kind === 'money' && fact.value.money.toDecimalString()).toBe('67700.00');
  });

  it('Claude data slice: each figure carries its own scope', () => {
    const slice = buildDataSlice(august);
    expect(slice.month).toBe('2026-08');
    expect(slice.netWorth).toEqual({
      endOfMonth: { date: '2026-08-31', bookValue: '67700.00' },
      today: { bookValue: '70700.00', atMarketValue: '79050.00' },
    });
  });
});
