import { describe, expect, it } from 'vitest';
import { PRICE_REMEMBERED_KEY, PRICE_SESSION_KEY, PRICE_SETTINGS_KEY, createPriceSettingsStore } from '../../market/price-settings';
import { createMemoryStore } from '../../store';
import { memoryStorage } from './fixtures';

function access() {
  const local = memoryStorage();
  const session = memoryStorage();
  return { local, session, storage: { local: () => local, session: () => session } };
}

describe('price settings', () => {
  it('keeps an unremembered key in session storage only', () => {
    const { local, session, storage } = access();
    const store = createPriceSettingsStore(storage);
    store.setKey('  td-secret ', false);
    expect(store.getSnapshot()).toMatchObject({ key: 'td-secret', remembered: false });
    expect(session.getItem(PRICE_SESSION_KEY)).toContain('td-secret');
    expect(local.getItem(PRICE_REMEMBERED_KEY)).toBeNull();
    expect(createPriceSettingsStore(storage).getSnapshot().key).toBe('td-secret');
  });

  it('keeps a remembered key on the device and moves it back when not remembered', () => {
    const { local, session, storage } = access();
    const store = createPriceSettingsStore(storage);
    store.setKey('td-secret', true);
    expect(local.getItem(PRICE_REMEMBERED_KEY)).toContain('td-secret');
    expect(session.getItem(PRICE_SESSION_KEY)).toBeNull();
    store.setKey('td-secret', false);
    expect(local.getItem(PRICE_REMEMBERED_KEY)).toBeNull();
    expect(session.getItem(PRICE_SESSION_KEY)).toContain('td-secret');
  });

  it('forgets the key everywhere and keeps the last-fetch record', () => {
    const { local, session, storage } = access();
    const store = createPriceSettingsStore(storage);
    store.setKey('td-secret', true);
    store.setLastFetch({ date: '2026-11-20', at: 1000 });
    store.forgetKey();
    expect(store.getSnapshot().key).toBeUndefined();
    expect(local.getItem(PRICE_REMEMBERED_KEY)).toBeNull();
    expect(session.getItem(PRICE_SESSION_KEY)).toBeNull();
    expect(local.getItem(PRICE_SETTINGS_KEY)).not.toContain('td-secret');
    expect(createPriceSettingsStore(storage).getSnapshot().lastFetch).toEqual({ date: '2026-11-20', at: 1000 });
  });

  it('ignores a damaged last-fetch record and notifies subscribers', () => {
    const { local, storage } = access();
    local.setItem(PRICE_SETTINGS_KEY, JSON.stringify({ lastFetch: { date: 'soon', at: 'x' } }));
    const store = createPriceSettingsStore(storage);
    expect(store.getSnapshot().lastFetch).toBeNull();
    let calls = 0;
    const off = store.subscribe(() => { calls += 1; });
    store.setKey('k', false);
    off();
    store.setKey('k2', false);
    expect(calls).toBe(1);
  });

  it('never puts the key in the database or a backup', async () => {
    const { storage } = access();
    createPriceSettingsStore(storage).setKey('td-secret-key', true);
    const db = await createMemoryStore();
    try {
      expect(await db.backup.exportJSON()).not.toContain('td-secret-key');
    } finally {
      await db.close();
    }
  });

  it('refuses a key with spaces, control or non-ASCII characters', () => {
    const { storage } = access();
    const store = createPriceSettingsStore(storage);
    for (const bad of ['two words', 'tab\tkey', 'caf\u00e9', 'line\nbreak']) expect(store.setKey(bad, false)).toBe(false);
    expect(store.getSnapshot().key).toBeUndefined();
    expect(store.setKey('abc-123_XYZ', false)).toBe(true);
  });
});
