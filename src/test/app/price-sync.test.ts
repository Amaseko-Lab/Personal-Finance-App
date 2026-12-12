import { afterEach, describe, expect, it } from 'vitest';
import { REFRESH_COOLDOWN_MS, dayInZone, localDay, syncPrices } from '../../app/investments/price-sync';
import { createPriceSettingsStore, type PriceSettingsStore } from '../../market/price-settings';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { Quantity, UnitPrice, createHolding, createHoldingPrice } from '../../domain/investments';
import { fakeFetch, jsonResponse, memoryStorage, series } from '../market/fixtures';

// 12:00 on 2026-11-20 in New York, whatever zone the tests run in.
const NOW = new Date('2026-11-20T17:00:00Z');
let stores: Store[] = [];
afterEach(async () => {
  await Promise.all(stores.map((s) => s.close().catch(() => undefined)));
  stores = [];
});

function settings(key: string | null = 'k'): PriceSettingsStore {
  const s = createPriceSettingsStore({ local: () => memoryStorage(), session: () => memoryStorage() });
  if (key !== null) s.setKey(key, false);
  return s;
}

async function seed(holdings: { id: string; symbol?: string; currency?: string; account?: string }[] = [{ id: 'h1', symbol: 'ANT' }]): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await store.accounts.create(createAccount({ id: 'inv', name: 'Brokerage', type: 'investment', currency: 'USD' }));
  for (const h of holdings) {
    await store.holdings.create(createHolding({ id: h.id, accountId: 'inv', name: `Hold ${h.id}`, ...(h.symbol !== undefined ? { symbol: h.symbol } : {}), quantity: Quantity.fromDecimalString('2'), currency: h.currency ?? 'USD' }));
  }
  return store;
}

const bars = [['2026-11-20', '9.99'], ['2026-11-19', '5.230000'], ['2026-11-18', '5.1']] as const;

describe('syncPrices', () => {
  it('inserts new dates exactly, skips today\'s in-progress bar, and records the fetch', async () => {
    const store = await seed();
    const s = settings();
    const { impl, calls } = fakeFetch(() => jsonResponse(series('USD', bars)));
    const result = await syncPrices(store, s, NOW, { fetchImpl: impl });
    expect(result).toMatchObject({ status: 'done', allOk: true, added: 2 });
    const prices = await store.holdingPrices.list('h1');
    expect(prices.map((p) => [String(p.date), p.price.toDecimalString()])).toEqual([['2026-11-18', '5.100000'], ['2026-11-19', '5.230000']]);
    expect(s.getSnapshot().lastFetch).toEqual({ date: localDay(NOW), at: NOW.getTime() });
    expect(calls[0]!.url.searchParams.get('outputsize')).toBe('30');
  });

  it('keeps a manual price on the same date and never overwrites', async () => {
    const store = await seed();
    await store.holdingPrices.upsert(createHoldingPrice({ holdingId: 'h1', date: '2026-11-19', price: UnitPrice.fromDecimalString('7.77', 'USD') }));
    const result = await syncPrices(store, settings(), NOW, { fetchImpl: fakeFetch(() => jsonResponse(series('USD', bars))).impl });
    expect(result).toMatchObject({ status: 'done', added: 1 });
    expect((await store.holdingPrices.get('h1', '2026-11-19'))!.price.toDecimalString()).toBe('7.770000');
    expect(await store.holdingPrices.get('h1', '2026-11-18')).toBeDefined();
  });

  it('is unchanged when every date already has a price', async () => {
    const store = await seed();
    const impl = fakeFetch(() => jsonResponse(series('USD', bars))).impl;
    await syncPrices(store, settings(), NOW, { fetchImpl: impl });
    const again = await syncPrices(store, settings(), new Date(NOW.getTime() + 2 * REFRESH_COOLDOWN_MS), { fetchImpl: impl });
    expect(again).toMatchObject({ status: 'done', allOk: true, added: 0 });
  });

  it('flags a currency mismatch and writes nothing', async () => {
    const store = await seed();
    const s = settings();
    const result = await syncPrices(store, s, NOW, { fetchImpl: fakeFetch(() => jsonResponse(series('SGD', bars))).impl });
    expect(result).toMatchObject({ status: 'done', allOk: false, outcomes: [{ status: 'flagged', reason: 'currency-mismatch' }] });
    expect(await store.holdingPrices.list()).toEqual([]);
    // Permanent: a retry would not help, so the day counts as fetched.
    expect(s.getSnapshot().lastFetch).not.toBeNull();
  });

  it('lets one bad symbol fail without blocking the others, and still marks the day fetched', async () => {
    const store = await seed([{ id: 'h1', symbol: 'ANT' }, { id: 'h2', symbol: 'ZZZZ' }, { id: 'h3', symbol: 'Apple Inc' }, { id: 'h4' }]);
    const s = settings();
    const { impl } = fakeFetch(() => jsonResponse({ ANT: series('USD', bars), ZZZZ: { code: 400, message: 'not found', status: 'error' } }));
    const result = await syncPrices(store, s, NOW, { fetchImpl: impl });
    if (result.status !== 'done') throw new Error('expected done');
    expect(result.allOk).toBe(false);
    expect(result.outcomes.map((o) => [o.holdingId, o.status, o.status === 'flagged' ? o.reason : ''])).toEqual([
      ['h3', 'flagged', 'ambiguous-symbol'],
      ['h1', 'updated', ''],
      ['h2', 'flagged', 'unknown-symbol'],
    ]);
    expect(result.outcomes.find((o) => o.holdingId === 'h2')).toMatchObject({ message: 'Twelve Data does not know ZZZZ.' });
    expect((await store.holdingPrices.list('h1')).length).toBe(2);
    expect(await store.holdingPrices.list('h2')).toEqual([]);
    expect(s.getSnapshot().lastFetch).toEqual({ date: localDay(NOW), at: NOW.getTime() });
  });

  it('writes nothing for a holding with a malformed bar (all or nothing)', async () => {
    const store = await seed();
    const result = await syncPrices(store, settings(), NOW, { fetchImpl: fakeFetch(() => jsonResponse(series('USD', [['2026-11-19', '5.1234567'], ['2026-11-18', '5']]))).impl });
    expect(result).toMatchObject({ allOk: false, outcomes: [{ reason: 'bad-response' }] });
    expect(await store.holdingPrices.list()).toEqual([]);
  });

  it.each([
    ['offline', () => { throw new TypeError('x'); }, 'No internet. Prices not changed.'],
    ['bad-key', () => jsonResponse({ code: 401, status: 'error', message: 'x' }), 'Twelve Data did not accept the key.'],
    ['rate-limit', () => jsonResponse({ code: 429, status: 'error', message: 'x' }), 'Daily limit reached; try tomorrow.'],
  ])('writes nothing on %s', async (_n, answer, message) => {
    const store = await seed();
    const s = settings();
    const result = await syncPrices(store, s, NOW, { fetchImpl: (async () => answer()) as never });
    expect(result).toMatchObject({ allOk: false, outcomes: [{ status: 'flagged', message }] });
    expect(await store.holdingPrices.list()).toEqual([]);
    expect(s.getSnapshot().lastFetch).toBeNull(); // transient: allow a retry
  });

  it('skips archived accounts and holdings without a symbol', async () => {
    const store = await seed([{ id: 'h1', symbol: 'ANT' }]);
    await store.accounts.archive('inv');
    const { impl, calls } = fakeFetch(() => jsonResponse(series('USD', bars)));
    expect(await syncPrices(store, settings(), NOW, { fetchImpl: impl })).toEqual({ status: 'skipped', reason: 'no-holdings' });
    expect(calls).toHaveLength(0);
  });

  it('skips without a key, and after a fetch today unless forced', async () => {
    const store = await seed();
    const { impl, calls } = fakeFetch(() => jsonResponse(series('USD', bars)));
    expect(await syncPrices(store, settings(null), NOW, { fetchImpl: impl })).toEqual({ status: 'skipped', reason: 'no-key' });
    const s = settings();
    s.setLastFetch({ date: localDay(NOW), at: NOW.getTime() - 10 * REFRESH_COOLDOWN_MS });
    expect(await syncPrices(store, s, NOW, { fetchImpl: impl })).toEqual({ status: 'skipped', reason: 'already-today' });
    expect(calls).toHaveLength(0);
    expect(await syncPrices(store, s, NOW, { fetchImpl: impl, force: true })).toMatchObject({ status: 'done' });
    expect(calls).toHaveLength(1);
  });

  it('limits Refresh to once a minute, even after a failed attempt', async () => {
    const store = await seed();
    const s = settings();
    const { impl, calls } = fakeFetch(() => jsonResponse({ code: 429, status: 'error', message: 'x' }));
    await syncPrices(store, s, NOW, { fetchImpl: impl, force: true });
    expect(await syncPrices(store, s, new Date(NOW.getTime() + 30_000), { fetchImpl: impl, force: true })).toEqual({ status: 'skipped', reason: 'cooldown' });
    expect(calls).toHaveLength(1);
    expect(await syncPrices(store, s, new Date(NOW.getTime() + REFRESH_COOLDOWN_MS), { fetchImpl: impl, force: true })).toMatchObject({ status: 'done' });
  });

  it('sends only symbols and the key', async () => {
    const store = await seed();
    const { impl, calls } = fakeFetch(() => jsonResponse(series('USD', bars)));
    await syncPrices(store, settings('secret-key'), NOW, { fetchImpl: impl });
    const { url, init } = calls[0]!;
    expect([...url.searchParams.keys()].sort()).toEqual(['country', 'interval', 'outputsize', 'symbol']);
    expect(init?.body).toBeUndefined();
  });

  it('works out today in the exchange zone', () => {
    const instant = new Date('2026-11-20T23:30:00Z');
    expect(dayInZone(instant, 'America/New_York')).toBe('2026-11-20');
    expect(dayInZone(instant, 'Asia/Singapore')).toBe('2026-11-21');
  });
});
