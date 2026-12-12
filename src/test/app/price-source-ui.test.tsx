// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { useMemo, type ReactElement } from 'react';
import { PriceSourcePanel } from '../../app/settings/PriceSourcePanel';
import { InvestmentsPage } from '../../app/investments/InvestmentsPage';
import { useInvestments } from '../../app/investments/useInvestments';
import { usePriceSync } from '../../app/investments/usePriceSync';
import { createPriceSettingsStore, PRICE_REMEMBERED_KEY, type PriceSettingsStore } from '../../market/price-settings';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { Quantity, createHolding } from '../../domain/investments';
import { fakeFetch, jsonResponse, memoryStorage, series } from '../market/fixtures';
import { StoreProvider } from '../../app/store/StoreProvider';

let stores: Store[] = [];
afterEach(async () => {
  cleanup();
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

function settingsStore(key?: string): { store: PriceSettingsStore; local: Storage } {
  const local = memoryStorage();
  const session = memoryStorage();
  const store = createPriceSettingsStore({ local: () => local, session: () => session });
  if (key !== undefined) store.setKey(key, false);
  return { store, local };
}

describe('Settings: price source', () => {
  it('saves a remembered key through a real form with a hidden username, then forgets it', async () => {
    const user = userEvent.setup();
    const { store, local } = settingsStore();
    const { container } = render(<PriceSourcePanel settingsStore={store} />);
    const form = screen.getByRole('form', { name: 'Twelve Data key' });
    expect(form.tagName).toBe('FORM');
    const username = container.querySelector<HTMLInputElement>('input[autocomplete="username"]')!;
    expect(username.value).toBe('twelvedata-api-key');
    expect(username.tabIndex).toBe(-1);
    expect(username.getAttribute('aria-hidden')).toBe('true');
    const field = screen.getByLabelText('Twelve Data API key') as HTMLInputElement;
    expect(field.type).toBe('password');
    expect(field.autocomplete).toBe('current-password');
    expect(screen.getByRole('link', { name: 'twelvedata.com' }).getAttribute('href')).toBe('https://twelvedata.com');
    expect(screen.getAllByText(/never sent|Amounts, quantities and account names are never sent/).length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: 'Save Twelve Data key' }) as HTMLButtonElement).disabled).toBe(true);

    await user.type(field, 'td-secret');
    await user.click(screen.getByLabelText('Remember on this device'));
    await user.click(screen.getByRole('button', { name: 'Save Twelve Data key' }));
    expect(screen.getByRole('status').textContent).toBe('Twelve Data key remembered on this device.');
    expect(screen.queryByDisplayValue('td-secret')).toBeNull();
    expect(local.getItem(PRICE_REMEMBERED_KEY)).toContain('td-secret');

    await user.click(screen.getByRole('button', { name: 'Forget Twelve Data key' }));
    expect(local.getItem(PRICE_REMEMBERED_KEY)).toBeNull();
    expect(screen.getByLabelText('Twelve Data API key')).toBeDefined();
  });

  it('explains a key with unusable characters and saves nothing', async () => {
    const user = userEvent.setup();
    const { store } = settingsStore();
    render(<PriceSourcePanel settingsStore={store} />);
    await user.type(screen.getByLabelText('Twelve Data API key'), 'not a key');
    await user.click(screen.getByRole('button', { name: 'Save Twelve Data key' }));
    expect(screen.getByRole('alert').textContent).toMatch(/does not look like a Twelve Data key/);
    expect(store.getSnapshot().key).toBeUndefined();
  });

  it('keeps an unremembered key for the session', async () => {
    const user = userEvent.setup();
    const { store, local } = settingsStore();
    render(<PriceSourcePanel settingsStore={store} />);
    await user.type(screen.getByLabelText('Twelve Data API key'), 'td-secret');
    await user.click(screen.getByRole('button', { name: 'Save Twelve Data key' }));
    expect(screen.getByText('Twelve Data key saved for this browser session.')).toBeDefined();
    expect(local.getItem(PRICE_REMEMBERED_KEY)).toBeNull();
  });
});

function Harness({ store, settings, impl, now }: { store: Store; settings: PriceSettingsStore; impl: ReturnType<typeof fakeFetch>['impl']; now: Date }): ReactElement {
  const data = useInvestments(store);
  const clock = useMemo(() => () => now, [now]);
  const prices = usePriceSync(store, data.retry, { settingsStore: settings, fetchImpl: impl, now: clock });
  return <InvestmentsPage data={data} prices={prices} />;
}

async function openInvestments(settings: PriceSettingsStore, impl: ReturnType<typeof fakeFetch>['impl'], symbol = 'ANT'): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment', currency: 'USD' }));
  await store.holdings.create(createHolding({ id: 'h1', accountId: 'inv', name: 'Antero', symbol, quantity: Quantity.fromDecimalString('2'), currency: 'USD' }));
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter>
        <Harness store={store} settings={settings} impl={impl} now={new Date('2026-11-20T17:00:00Z')} />
      </MemoryRouter>
    </StoreProvider>,
  );
  return store;
}

const bars = [['2026-11-19', '5.23'], ['2026-11-18', '5.1']] as const;

describe('Investments: fetched prices', () => {
  it('asks for a key when there is none, with no Refresh button and no request', async () => {
    const { store: settings } = settingsStore();
    const { impl, calls } = fakeFetch(() => jsonResponse(series('USD', bars)));
    await openInvestments(settings, impl);
    expect(await screen.findByText(/add a free Twelve Data key in/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/settings/ai-providers');
    expect(screen.queryByRole('button', { name: /Refresh prices/ })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('fetches on opening, shows the updated date and the new price, and Refresh respects the cooldown', async () => {
    const user = userEvent.setup();
    const { store: settings } = settingsStore('k');
    const { impl, calls } = fakeFetch(() => jsonResponse(series('USD', bars)));
    const store = await openInvestments(settings, impl);
    await waitFor(() => expect(screen.getByText(/^Prices updated /)).toBeDefined());
    expect(calls).toHaveLength(1);
    await waitFor(async () => expect((await store.holdingPrices.list('h1')).length).toBe(2));
    await waitFor(() => expect(screen.getAllByText(/5.23/).length).toBeGreaterThan(0));
    const refresh = screen.getByRole('button', { name: 'Refresh prices' });
    expect(refresh.getAttribute('aria-disabled')).toBeNull();
    await user.click(refresh);
    expect(await screen.findByText('Prices were just updated.')).toBeDefined();
    expect(calls).toHaveLength(1);
  });

  it('names a problem holding in plain words', async () => {
    const { store: settings } = settingsStore('k');
    const { impl } = fakeFetch(() => jsonResponse({ code: 400, message: 'not found', status: 'error' }));
    await openInvestments(settings, impl, 'ZZZZ');
    expect(await screen.findByText('Antero: Twelve Data does not know ZZZZ.')).toBeDefined();
    // One live region throughout, so changes are announced.
    expect(screen.getAllByRole('status').filter((n) => n.textContent?.includes('Antero'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Refresh prices' })).toBeDefined();
  });

  it('shows the offline text and leaves prices alone', async () => {
    const { store: settings } = settingsStore('k');
    const impl = async (): Promise<Response> => { throw new TypeError('Failed to fetch'); };
    const store = await openInvestments(settings, impl);
    expect(await screen.findByText('Antero: No internet. Prices not changed.')).toBeDefined();
    expect(await store.holdingPrices.list()).toEqual([]);
  });
});

describe('Investments: flags persist across visits', () => {
  it('still shows an earlier problem when the page reopens and the fetch skips itself', async () => {
    const { store: settings } = settingsStore('k');
    const { impl, calls } = fakeFetch(() => jsonResponse({ code: 400, message: 'not found', status: 'error' }));
    await openInvestments(settings, impl, 'ZZZZ');
    expect(await screen.findByText('Antero: Twelve Data does not know ZZZZ.')).toBeDefined();
    cleanup();
    await openInvestments(settings, impl, 'ZZZZ');
    expect(await screen.findByText('Antero: Twelve Data does not know ZZZZ.')).toBeDefined();
    expect(calls).toHaveLength(1);
  });
});
