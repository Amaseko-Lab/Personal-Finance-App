import { describe, expect, it } from 'vitest';
import { ANTHROPIC_MODELS, createAiSettingsStore, type AiSettingsStore, type StorageAccess } from '../../ai';
import { AI_REMEMBERED_KEYS_KEY, AI_SESSION_KEY } from '../../ai/settings';
import { LEGACY_SESSION_KEY, LEGACY_SETTINGS_KEY, PREFERENCE_KEY, loadAnswerWith, savePreference } from '../../app/assistant/preferences';

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number { return this.items.size; }
  clear(): void { this.items.clear(); }
  getItem(key: string): string | null { return this.items.get(key) ?? null; }
  key(index: number): string | null { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string): void { this.items.delete(key); }
  setItem(key: string, value: string): void { this.items.set(key, value); }
}

interface Fixture { readonly local: MemoryStorage; readonly session: MemoryStorage; readonly storage: StorageAccess; readonly ai: AiSettingsStore }

function fixture(): Fixture {
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  const storage: StorageAccess = { local: () => local, session: () => session };
  return { local, session, storage, ai: createAiSettingsStore(storage) };
}

function legacy(f: Fixture, settings: Record<string, unknown> | null, session: Record<string, unknown> | null): void {
  if (settings !== null) f.local.setItem(LEGACY_SETTINGS_KEY, JSON.stringify(settings));
  if (session !== null) f.session.setItem(LEGACY_SESSION_KEY, JSON.stringify(session));
}

describe('what the assistant remembers', () => {
  it('answers with the built-in assistant until the person chooses AI, and writes nothing on its own', () => {
    const f = fixture();
    expect(loadAnswerWith(f.ai, f.storage)).toBe('built-in');
    expect(f.local.length).toBe(0);
    expect(f.session.length).toBe(0);
  });

  it('remembers the choice, and ignores a value it does not know', () => {
    const f = fixture();
    savePreference('ai', f.storage);
    expect(f.local.getItem(PREFERENCE_KEY)).toBe('{"answerWith":"ai"}');
    expect(loadAnswerWith(f.ai, f.storage)).toBe('ai');
    f.local.setItem(PREFERENCE_KEY, JSON.stringify({ answerWith: 'something-else' }));
    expect(loadAnswerWith(f.ai, f.storage)).toBe('built-in');
    f.local.setItem(PREFERENCE_KEY, 'not json');
    expect(loadAnswerWith(f.ai, f.storage)).toBe('built-in');
  });

  it('keeps no key or consent of its own', () => {
    const f = fixture();
    savePreference('ai', f.storage);
    expect(f.local.getItem(PREFERENCE_KEY)).not.toMatch(/key|consent|sk-/i);
    expect(f.session.length).toBe(0);
  });

  it('works when storage is unavailable', () => {
    const blocked: StorageAccess = { local: () => { throw new Error('blocked'); }, session: () => { throw new Error('blocked'); } };
    const ai = createAiSettingsStore(blocked);
    expect(() => savePreference('ai', blocked)).not.toThrow();
    expect(loadAnswerWith(ai, blocked)).toBe('built-in');
  });
});

describe('moving off the old assistant-only key entry', () => {
  it('moves the key for the session, the model of the same tier and the choice of AI, then clears the old entries', () => {
    const f = fixture();
    legacy(f, { provider: 'claude', model: 'claude-haiku-4-5' }, { apiKey: ' sk-ant-old ', consent: true });
    expect(loadAnswerWith(f.ai, f.storage)).toBe('ai');
    expect(f.ai.getSnapshot()).toMatchObject({
      provider: 'anthropic',
      keys: { anthropic: 'sk-ant-old' },
      remembered: { anthropic: false },
      models: { anthropic: { id: 'claude-haiku-5-5' } },
    });
    // Same lifetime as before: the key stays in the session, never on the device.
    expect(f.session.getItem(AI_SESSION_KEY)).toContain('sk-ant-old');
    expect(f.local.getItem(AI_REMEMBERED_KEYS_KEY)).toBeNull();
    expect(f.local.getItem(LEGACY_SETTINGS_KEY)).toBeNull();
    expect(f.session.getItem(LEGACY_SESSION_KEY)).toBeNull();
    expect(f.local.getItem(PREFERENCE_KEY)).toBe('{"answerWith":"ai"}');
    expect(f.local.getItem(PREFERENCE_KEY)).not.toContain('sk-ant-old');
  });

  it('maps each old model to the shared model of the same tier', () => {
    for (const [old, now] of [['claude-opus-5', 'claude-opus-5-5'], ['claude-sonnet-5', 'claude-sonnet-5-5'], ['claude-haiku-4-5', 'claude-haiku-5-5']] as const) {
      const f = fixture();
      legacy(f, { provider: 'claude', model: old }, null);
      loadAnswerWith(f.ai, f.storage);
      expect(f.ai.getSnapshot().models.anthropic.id).toBe(now);
      expect(ANTHROPIC_MODELS.some((m) => m.id === now)).toBe(true);
    }
  });

  it('never carries the old consent over: it was given for the old wording and is asked again', () => {
    const f = fixture();
    legacy(f, { provider: 'claude', model: 'claude-opus-5' }, { apiKey: 'sk-ant-old', consent: true });
    loadAnswerWith(f.ai, f.storage);
    expect(f.ai.getSnapshot().consents).toEqual([]);
  });

  it('keeps AI selected without a key (a new browser session), without choosing a provider for the person', () => {
    const f = fixture();
    legacy(f, { provider: 'claude', model: 'claude-opus-5' }, null);
    expect(loadAnswerWith(f.ai, f.storage)).toBe('ai');
    expect(f.ai.getSnapshot().provider).toBeNull();
    expect(f.ai.getSnapshot().keys).toEqual({});
  });

  it('keeps the built-in assistant for someone who had chosen it', () => {
    const f = fixture();
    legacy(f, { provider: 'built-in', model: 'claude-opus-5' }, null);
    expect(loadAnswerWith(f.ai, f.storage)).toBe('built-in');
    expect(f.local.getItem(LEGACY_SETTINGS_KEY)).toBeNull();
  });

  it('does not override anything already set in Settings → AI providers', () => {
    const f = fixture();
    f.ai.setProvider('anthropic');
    f.ai.setKey('anthropic', 'sk-ant-new', true);
    f.ai.setModel('anthropic', ANTHROPIC_MODELS[2]!);
    legacy(f, { provider: 'claude', model: 'claude-opus-5' }, { apiKey: 'sk-ant-old', consent: true });
    expect(loadAnswerWith(f.ai, f.storage)).toBe('ai');
    expect(f.ai.getSnapshot()).toMatchObject({ keys: { anthropic: 'sk-ant-new' }, remembered: { anthropic: true }, models: { anthropic: { id: 'claude-haiku-5-5' } } });
    expect(f.session.getItem(AI_SESSION_KEY) ?? '').not.toContain('sk-ant-old');
    expect(f.session.getItem(LEGACY_SESSION_KEY)).toBeNull();
  });

  it('does not switch someone who chose Claude to a different company', () => {
    const f = fixture();
    f.ai.setProvider('openrouter');
    legacy(f, { provider: 'claude', model: 'claude-opus-5' }, { apiKey: 'sk-ant-old', consent: true });
    expect(loadAnswerWith(f.ai, f.storage)).toBe('built-in');
    // The Anthropic key is kept for when they choose Anthropic in Settings, but OpenRouter stays the chosen provider.
    expect(f.ai.getSnapshot().provider).toBe('openrouter');
    expect(f.ai.getSnapshot().keys).toEqual({ anthropic: 'sk-ant-old' });
  });

  it('lets a newer choice stand and still clears what was left behind', () => {
    const f = fixture();
    savePreference('built-in', f.storage);
    legacy(f, { provider: 'claude' }, { apiKey: 'sk-ant-old' });
    expect(loadAnswerWith(f.ai, f.storage)).toBe('built-in');
    expect(f.local.getItem(LEGACY_SETTINGS_KEY)).toBeNull();
    expect(f.session.getItem(LEGACY_SESSION_KEY)).toBeNull();
  });

  it('clears old entries it cannot read, and a second visit finds nothing to do', () => {
    const f = fixture();
    f.local.setItem(LEGACY_SETTINGS_KEY, '{broken');
    f.session.setItem(LEGACY_SESSION_KEY, '"sk-ant-loose"');
    expect(loadAnswerWith(f.ai, f.storage)).toBe('built-in');
    expect(f.local.getItem(LEGACY_SETTINGS_KEY)).toBeNull();
    expect(f.session.getItem(LEGACY_SESSION_KEY)).toBeNull();
    expect(f.ai.getSnapshot().keys).toEqual({});

    const g = fixture();
    legacy(g, { provider: 'claude', model: 'claude-opus-5' }, { apiKey: 'sk-ant-old' });
    expect(loadAnswerWith(g.ai, g.storage)).toBe('ai');
    expect(loadAnswerWith(g.ai, g.storage)).toBe('ai');
    expect(g.ai.getSnapshot().keys).toEqual({ anthropic: 'sk-ant-old' });
  });
});
