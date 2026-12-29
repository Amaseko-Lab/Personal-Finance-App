/**
 * AI provider settings, shared by every page that uses them.
 *
 * Where each piece lives:
 *   - provider and model choices: `localStorage` (not secrets);
 *   - an API key: `sessionStorage` by default, so it ends with the browser
 *     session; `localStorage` only when the person ticks "Remember on this
 *     device" (stored unencrypted on this device);
 *   - consent to send to a provider and model: `sessionStorage`, so it is
 *     asked again in each session. Consent is per feature (`AiPurpose`): what
 *     a receipt scan sends differs from what the assistant sends, so agreeing
 *     to one never counts as agreeing to the other.
 * Keys never go into the database, backups, Drive sync or logs.
 *
 * Storage can be unavailable (private mode, blocked); settings then last for
 * this page only.
 */

import { useSyncExternalStore } from 'react';
import {
  ANTHROPIC_MODELS,
  AI_PROVIDER_IDS,
  DEFAULT_ANTHROPIC_MODEL,
  isAiProviderId,
  type AiModel,
  type AiProviderId,
} from './providers';

export const AI_SETTINGS_KEY = 'meridian.ai.settings.v1';
export const AI_REMEMBERED_KEYS_KEY = 'meridian.ai.keys.v1';
export const AI_SESSION_KEY = 'meridian.ai.session.v1';

/** Which feature is sending: consent is given, and withdrawn, for each separately. */
export type AiPurpose = 'receipts' | 'assistant' | 'categories';

/**
 * How each feature's consent is stored, in front of `provider:model`. Change a
 * feature's prefix whenever it starts sending something its consent text did
 * not name, so an agreement already given in an open session is asked again.
 * `assistant-v2` (2026-12-29): the month's top shops and biggest spends were
 * added; an `assistant:` consent covered totals only.
 */
const CONSENT_PREFIX: Readonly<Record<AiPurpose, string>> = { receipts: '', assistant: 'assistant-v2:', categories: 'categories:' };
/** Consents that no longer count, dropped when the session is read. */
const RETIRED_CONSENT = /^assistant:/;

const AI_PURPOSES: readonly AiPurpose[] = ['receipts', 'assistant', 'categories'];

export interface AiSettings {
  /** The provider used by the features that send to a cloud model; `null` until one is chosen. */
  readonly provider: AiProviderId | null;
  readonly models: { readonly anthropic: AiModel; readonly openrouter: AiModel | null };
  readonly keys: Readonly<Partial<Record<AiProviderId, string>>>;
  /** Which keys are remembered on this device rather than for the session. */
  readonly remembered: Readonly<Record<AiProviderId, boolean>>;
  /** The provider and model pairs the person agreed to send to in this session, per feature (see {@link consentKey}). */
  readonly consents: readonly string[];
}

export interface StorageAccess {
  readonly local: () => Storage;
  readonly session: () => Storage;
}

const browserStorage: StorageAccess = { local: () => localStorage, session: () => sessionStorage };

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

function readModel(value: unknown): AiModel | null {
  if (value === null || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || record.id === '' || typeof record.label !== 'string') return null;
  return { id: record.id, label: record.label, readsPdf: record.readsPdf === true, structuredOutput: record.structuredOutput === true };
}

function readKeys(value: unknown): Partial<Record<AiProviderId, string>> {
  const record = value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const keys: Partial<Record<AiProviderId, string>> = {};
  for (const id of AI_PROVIDER_IDS) {
    const key = record[id];
    if (typeof key === 'string' && key.trim() !== '') keys[id] = key;
  }
  return keys;
}

/**
 * The stored form of one consent. Receipts keep the plain `provider:model`
 * form they have always used in the session; every other feature's is prefixed
 * for its purpose ({@link CONSENT_PREFIX}), so the two can never be mistaken for each other.
 */
export function consentKey(provider: AiProviderId, modelId: string, purpose: AiPurpose = 'receipts'): string {
  return `${CONSENT_PREFIX[purpose]}${provider}:${modelId}`;
}

/** The model that would be used now, if a provider and model are chosen. */
export function activeModel(settings: AiSettings): AiModel | null {
  if (settings.provider === null) return null;
  return settings.provider === 'anthropic' ? settings.models.anthropic : settings.models.openrouter;
}

export type AiReadiness =
  | { readonly state: 'no-provider' }
  | { readonly state: 'no-key'; readonly provider: AiProviderId }
  | { readonly state: 'no-model'; readonly provider: AiProviderId }
  | { readonly state: 'needs-consent'; readonly provider: AiProviderId; readonly model: AiModel; readonly apiKey: string }
  | { readonly state: 'ready'; readonly provider: AiProviderId; readonly model: AiModel; readonly apiKey: string };

/** Whether the chosen provider and model can be used for `purpose` now, and if not, the next step. */
export function readiness(settings: AiSettings, purpose: AiPurpose = 'receipts'): AiReadiness {
  const provider = settings.provider;
  if (provider === null) return { state: 'no-provider' };
  const apiKey = settings.keys[provider];
  if (apiKey === undefined || apiKey.trim() === '') return { state: 'no-key', provider };
  const model = activeModel(settings);
  if (model === null) return { state: 'no-model', provider };
  const consented = settings.consents.includes(consentKey(provider, model.id, purpose));
  return { state: consented ? 'ready' : 'needs-consent', provider, model, apiKey };
}

export interface AiSettingsStore {
  getSnapshot(): AiSettings;
  subscribe(listener: () => void): () => void;
  setProvider(provider: AiProviderId | null): void;
  setModel(provider: AiProviderId, model: AiModel): void;
  /** Store a key for the session, or on this device when `remember` is true. */
  setKey(provider: AiProviderId, key: string, remember: boolean): void;
  forgetKey(provider: AiProviderId): void;
  grantConsent(provider: AiProviderId, modelId: string, purpose?: AiPurpose): void;
  revokeConsent(provider: AiProviderId, modelId: string, purpose?: AiPurpose): void;
}

function load(storage: StorageAccess): AiSettings {
  const saved = readJson(storage.local, AI_SETTINGS_KEY);
  const rememberedKeys = readKeys(readJson(storage.local, AI_REMEMBERED_KEYS_KEY));
  const session = readJson(storage.session, AI_SESSION_KEY);
  const sessionKeys = readKeys(session.keys);
  const models = saved.models !== null && typeof saved.models === 'object' ? (saved.models as Record<string, unknown>) : {};
  const fallback = ANTHROPIC_MODELS.find((m) => m.id === DEFAULT_ANTHROPIC_MODEL)!;
  return {
    provider: isAiProviderId(saved.provider) ? saved.provider : null,
    models: {
      anthropic: ANTHROPIC_MODELS.find((m) => m.id === models.anthropic) ?? fallback,
      openrouter: readModel(models.openrouter),
    },
    keys: { ...sessionKeys, ...rememberedKeys },
    remembered: { anthropic: rememberedKeys.anthropic !== undefined, openrouter: rememberedKeys.openrouter !== undefined },
    consents: Array.isArray(session.consents) ? session.consents.filter((c): c is string => typeof c === 'string' && !RETIRED_CONSENT.test(c)) : [],
  };
}

function save(storage: StorageAccess, next: AiSettings): void {
  writeJson(storage.local, AI_SETTINGS_KEY, {
    ...(next.provider !== null ? { provider: next.provider } : {}),
    models: { anthropic: next.models.anthropic.id, ...(next.models.openrouter !== null ? { openrouter: next.models.openrouter } : {}) },
  });
  const remembered: Record<string, string> = {};
  const sessionKeys: Record<string, string> = {};
  for (const id of AI_PROVIDER_IDS) {
    const key = next.keys[id];
    if (key === undefined) continue;
    if (next.remembered[id]) remembered[id] = key;
    else sessionKeys[id] = key;
  }
  writeJson(storage.local, AI_REMEMBERED_KEYS_KEY, remembered);
  writeJson(storage.session, AI_SESSION_KEY, {
    ...(Object.keys(sessionKeys).length > 0 ? { keys: sessionKeys } : {}),
    ...(next.consents.length > 0 ? { consents: [...next.consents] } : {}),
  });
}

export function createAiSettingsStore(storage: StorageAccess = browserStorage): AiSettingsStore {
  let snapshot = load(storage);
  const listeners = new Set<() => void>();

  function update(next: AiSettings): void {
    snapshot = next;
    save(storage, next);
    for (const listener of listeners) listener();
  }

  function forgetKey(provider: AiProviderId): void {
    const keys = { ...snapshot.keys };
    delete keys[provider];
    // Consent, for every feature, is asked again once a new key is entered.
    const consents = snapshot.consents.filter((c) => !AI_PURPOSES.some((purpose) => c.startsWith(consentKey(provider, '', purpose))));
    update({ ...snapshot, keys, remembered: { ...snapshot.remembered, [provider]: false }, consents });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setProvider(provider) {
      update({ ...snapshot, provider });
    },
    setModel(provider, model) {
      update({ ...snapshot, models: { ...snapshot.models, [provider]: model } });
    },
    setKey(provider, key, remember) {
      const trimmed = key.trim();
      if (trimmed === '') {
        forgetKey(provider);
        return;
      }
      update({ ...snapshot, keys: { ...snapshot.keys, [provider]: trimmed }, remembered: { ...snapshot.remembered, [provider]: remember } });
    },
    forgetKey,
    grantConsent(provider, modelId, purpose = 'receipts') {
      const key = consentKey(provider, modelId, purpose);
      if (snapshot.consents.includes(key)) return;
      update({ ...snapshot, consents: [...snapshot.consents, key] });
    },
    revokeConsent(provider, modelId, purpose = 'receipts') {
      const key = consentKey(provider, modelId, purpose);
      if (!snapshot.consents.includes(key)) return;
      update({ ...snapshot, consents: snapshot.consents.filter((c) => c !== key) });
    },
  };
}

let shared: AiSettingsStore | null = null;

/** The one store the pages share. */
export function aiSettingsStore(): AiSettingsStore {
  shared ??= createAiSettingsStore();
  return shared;
}

export function useAiSettings(store: AiSettingsStore = aiSettingsStore()): AiSettings {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
