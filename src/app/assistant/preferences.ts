/**
 * What the assistant remembers about itself, and the one-time move off its old
 * key entry.
 *
 * The only thing it stores is whether the person wants AI answers or the
 * built-in ones (`localStorage`, not a secret). The provider, model, API key
 * and consent come from the shared AI settings (`src/ai/`, Settings → AI
 * providers); the assistant has no key entry of its own.
 *
 * An earlier version kept its own Anthropic key and consent in
 * `sessionStorage` and its provider and model in `localStorage`. On the first
 * visit afterwards {@link loadAnswerWith} moves what is worth keeping into the
 * shared settings and removes the old entries, so nobody is stranded and
 * nothing is left behind. Consent is deliberately not carried over: it was
 * given for the old screen's wording, and is asked again with the new one,
 * which names the provider that is actually chosen.
 */

import { ANTHROPIC_MODELS, type AiSettingsStore, type StorageAccess } from '../../ai';

export type AnswerWith = 'built-in' | 'ai';

export const PREFERENCE_KEY = 'meridian.assistant.settings.v2';
/** The earlier version's provider and model choice (`localStorage`). */
export const LEGACY_SETTINGS_KEY = 'meridian.assistant.settings.v1';
/** The earlier version's API key and consent (`sessionStorage`). */
export const LEGACY_SESSION_KEY = 'meridian.assistant.session.v1';

/** The earlier version's model ids, and the shared model of the same tier. */
const LEGACY_MODELS: Readonly<Record<string, string>> = {
  'claude-opus-5': 'claude-opus-5-5',
  'claude-sonnet-5': 'claude-sonnet-5-5',
  'claude-haiku-4-5': 'claude-haiku-5-5',
};

const browserStorage: StorageAccess = { local: () => localStorage, session: () => sessionStorage };

function readJson(storage: () => Storage, key: string): Record<string, unknown> | null {
  try {
    const raw = storage().getItem(key);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function removeItem(storage: () => Storage, key: string): void {
  try {
    storage().removeItem(key);
  } catch {
    // Storage can be unavailable (private mode, blocked); there is then nothing stored to remove.
  }
}

export function savePreference(answerWith: AnswerWith, storage: StorageAccess = browserStorage): void {
  try {
    storage.local().setItem(PREFERENCE_KEY, JSON.stringify({ answerWith }));
  } catch {
    // The choice then lasts for this page only.
  }
}

interface LegacyEntries {
  readonly wantedClaude: boolean;
  readonly modelId: string | undefined;
  readonly apiKey: string;
}

/** What the earlier version left in storage, or `null` when nothing is there. */
function readLegacy(storage: StorageAccess): LegacyEntries | null {
  const settings = readJson(storage.local, LEGACY_SETTINGS_KEY);
  const session = readJson(storage.session, LEGACY_SESSION_KEY);
  if (settings === null && session === null) return null;
  return {
    wantedClaude: settings?.provider === 'claude',
    modelId: typeof settings?.model === 'string' ? LEGACY_MODELS[settings.model] : undefined,
    apiKey: typeof session?.apiKey === 'string' ? session.apiKey.trim() : '',
  };
}

/**
 * Move the old key and model into the shared settings without overriding
 * anything the person already set there. Returns whether AI answers should
 * stay selected: only when the shared provider is Anthropic (or not chosen
 * yet), so a person who chose Claude is not switched to another company.
 */
function adoptLegacy(aiStore: AiSettingsStore, legacy: LegacyEntries): boolean {
  if (aiStore.getSnapshot().keys.anthropic === undefined) {
    const model = ANTHROPIC_MODELS.find((m) => m.id === legacy.modelId);
    if (model !== undefined) aiStore.setModel('anthropic', model);
    if (legacy.apiKey !== '') {
      // Same lifetime as before: for this browser session only.
      aiStore.setKey('anthropic', legacy.apiKey, false);
      if (aiStore.getSnapshot().provider === null) aiStore.setProvider('anthropic');
    }
  }
  const provider = aiStore.getSnapshot().provider;
  return legacy.wantedClaude && (provider === null || provider === 'anthropic');
}

/**
 * Whether the person wants AI answers. Moves and clears the old assistant-only
 * entries first when they are there (see the file comment); safe to call
 * again, since it finds nothing the second time.
 */
export function loadAnswerWith(aiStore: AiSettingsStore, storage: StorageAccess = browserStorage): AnswerWith {
  const saved = readJson(storage.local, PREFERENCE_KEY)?.answerWith;
  let answerWith: AnswerWith | null = saved === 'ai' || saved === 'built-in' ? saved : null;
  const legacy = readLegacy(storage);
  if (legacy !== null) {
    const keepAi = adoptLegacy(aiStore, legacy);
    if (answerWith === null) {
      answerWith = keepAi ? 'ai' : 'built-in';
      savePreference(answerWith, storage);
    }
  }
  // Also clears an entry that could not be read, so no stale key is left behind.
  removeItem(storage.local, LEGACY_SETTINGS_KEY);
  removeItem(storage.session, LEGACY_SESSION_KEY);
  return answerWith ?? 'built-in';
}
