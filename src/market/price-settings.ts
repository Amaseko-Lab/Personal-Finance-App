/**
 * Settings for the optional daily-close price fetch (Twelve Data), mirroring
 * `src/ai/settings.ts`.
 *
 * Where each piece lives:
 *   - the API key: `sessionStorage` by default, so it ends with the browser
 *     session; `localStorage` only when the person ticks "Remember on this
 *     device" (stored unencrypted on this device);
 *   - when prices were last fetched (a date and a time, no figures):
 *     `localStorage`.
 * The key never goes into the database, backups, Drive sync or logs.
 *
 * Storage can be unavailable (private mode, blocked); settings then last for
 * this page only.
 */

import { useSyncExternalStore } from 'react';

export const PRICE_SETTINGS_KEY = 'meridian.prices.settings.v1';
export const PRICE_REMEMBERED_KEY = 'meridian.prices.key.v1';
export const PRICE_SESSION_KEY = 'meridian.prices.session.v1';

export interface LastPriceFetch {
  /** The local calendar day (YYYY-MM-DD) of the last fully successful fetch. */
  readonly date: string;
  /** When it finished, in epoch milliseconds. */
  readonly at: number;
}

export interface PriceSettings {
  readonly key: string | undefined;
  /** Whether the key is remembered on this device rather than for the session. */
  readonly remembered: boolean;
  readonly lastFetch: LastPriceFetch | null;
}

export interface PriceStorageAccess {
  readonly local: () => Storage;
  readonly session: () => Storage;
}

const browserStorage: PriceStorageAccess = { local: () => localStorage, session: () => sessionStorage };

function readJson(storage: () => Storage, key: string): Record<string, unknown> {
  try {
    const raw = storage().getItem(key);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function writeJson(storage: () => Storage, key: string, value: Record<string, unknown>): void {
  try {
    if (Object.keys(value).length === 0) storage().removeItem(key);
    else storage().setItem(key, JSON.stringify(value));
  } catch {
    // Unavailable storage: the setting lasts for this page only.
  }
}

/** A key is printable ASCII with no spaces: anything else cannot go in a request header. */
export function isValidKey(key: string): boolean {
  return /^[!-~]+$/.test(key);
}

function readKey(value: unknown): string | undefined {
  return typeof value === 'string' && isValidKey(value) ? value : undefined;
}

function readLastFetch(value: unknown): LastPriceFetch | null {
  if (value === null || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.date)) return null;
  if (typeof record.at !== 'number' || !Number.isFinite(record.at)) return null;
  return { date: record.date, at: record.at };
}

export interface PriceSettingsStore {
  getSnapshot(): PriceSettings;
  subscribe(listener: () => void): () => void;
  /** Store a key for the session, or on this device when `remember` is true. Returns false (storing nothing) when the key has characters a key cannot have. */
  setKey(key: string, remember: boolean): boolean;
  forgetKey(): void;
  setLastFetch(lastFetch: LastPriceFetch): void;
}

function load(storage: PriceStorageAccess): PriceSettings {
  const saved = readJson(storage.local, PRICE_SETTINGS_KEY);
  const rememberedKey = readKey(readJson(storage.local, PRICE_REMEMBERED_KEY).key);
  const sessionKey = readKey(readJson(storage.session, PRICE_SESSION_KEY).key);
  return { key: rememberedKey ?? sessionKey, remembered: rememberedKey !== undefined, lastFetch: readLastFetch(saved.lastFetch) };
}

function save(storage: PriceStorageAccess, next: PriceSettings): void {
  writeJson(storage.local, PRICE_SETTINGS_KEY, next.lastFetch === null ? {} : { lastFetch: { date: next.lastFetch.date, at: next.lastFetch.at } });
  writeJson(storage.local, PRICE_REMEMBERED_KEY, next.key !== undefined && next.remembered ? { key: next.key } : {});
  writeJson(storage.session, PRICE_SESSION_KEY, next.key !== undefined && !next.remembered ? { key: next.key } : {});
}

export function createPriceSettingsStore(storage: PriceStorageAccess = browserStorage): PriceSettingsStore {
  let snapshot = load(storage);
  const listeners = new Set<() => void>();

  function update(next: PriceSettings): void {
    snapshot = next;
    save(storage, next);
    for (const listener of listeners) listener();
  }

  function forgetKey(): void {
    update({ ...snapshot, key: undefined, remembered: false });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setKey(key, remember) {
      const trimmed = key.trim();
      if (trimmed === '') {
        forgetKey();
        return true;
      }
      if (!isValidKey(trimmed)) return false;
      update({ ...snapshot, key: trimmed, remembered: remember });
      return true;
    },
    forgetKey,
    setLastFetch(lastFetch) {
      update({ ...snapshot, lastFetch });
    },
  };
}

let shared: PriceSettingsStore | null = null;

/** The one store the pages share. */
export function priceSettingsStore(): PriceSettingsStore {
  shared ??= createPriceSettingsStore();
  return shared;
}

export function usePriceSettings(store: PriceSettingsStore = priceSettingsStore()): PriceSettings {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
