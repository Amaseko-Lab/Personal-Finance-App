import { describe, expect, it } from 'vitest';
import { ANTHROPIC_MODELS, consentKey, createAiSettingsStore, readiness, type StorageAccess } from '../../ai';
import { AI_REMEMBERED_KEYS_KEY, AI_SESSION_KEY, AI_SETTINGS_KEY } from '../../ai/settings';

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number { return this.items.size; }
  clear(): void { this.items.clear(); }
  getItem(key: string): string | null { return this.items.get(key) ?? null; }
  key(index: number): string | null { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string): void { this.items.delete(key); }
  setItem(key: string, value: string): void { this.items.set(key, value); }
}

function storage(): StorageAccess & { localStore: MemoryStorage; sessionStore: MemoryStorage } {
  const localStore = new MemoryStorage();
  const sessionStore = new MemoryStorage();
  return { localStore, sessionStore, local: () => localStore, session: () => sessionStore };
}

const model = { id: 'acme/vision', label: 'Acme Vision', readsPdf: true, structuredOutput: true };

describe('AI provider settings', () => {
  it('keeps a key for the session only unless asked to remember it', () => {
    const s = storage();
    const store = createAiSettingsStore(s);
    store.setKey('openrouter', ' sk-or-1 ', false);
    expect(s.sessionStore.getItem(AI_SESSION_KEY)).toContain('sk-or-1');
    expect(s.localStore.getItem(AI_REMEMBERED_KEYS_KEY)).toBeNull();

    store.setKey('openrouter', 'sk-or-1', true);
    expect(s.localStore.getItem(AI_REMEMBERED_KEYS_KEY)).toContain('sk-or-1');
    expect(s.sessionStore.getItem(AI_SESSION_KEY) ?? '').not.toContain('sk-or-1');
    expect(createAiSettingsStore(s).getSnapshot()).toMatchObject({ keys: { openrouter: 'sk-or-1' }, remembered: { openrouter: true } });
  });

  it('never writes a key into the provider and model settings', () => {
    const s = storage();
    const store = createAiSettingsStore(s);
    store.setProvider('anthropic');
    store.setKey('anthropic', 'sk-ant-secret', true);
    expect(s.localStore.getItem(AI_SETTINGS_KEY)).not.toContain('secret');
  });

  it('forgetting a key removes it everywhere and withdraws consent for that provider', () => {
    const s = storage();
    const store = createAiSettingsStore(s);
    store.setProvider('openrouter');
    store.setModel('openrouter', model);
    store.setKey('openrouter', 'sk-or-1', true);
    store.grantConsent('openrouter', model.id);
    expect(readiness(store.getSnapshot()).state).toBe('ready');
    store.forgetKey('openrouter');
    expect(store.getSnapshot().keys.openrouter).toBeUndefined();
    expect(store.getSnapshot().consents).toEqual([]);
    expect(s.localStore.getItem(AI_REMEMBERED_KEYS_KEY)).toBeNull();
    expect(readiness(store.getSnapshot()).state).toBe('no-key');
  });

  it('asks for consent again for a different model and in a new session', () => {
    const s = storage();
    const store = createAiSettingsStore(s);
    store.setProvider('openrouter');
    store.setModel('openrouter', model);
    store.setKey('openrouter', 'sk-or-1', true);
    expect(readiness(store.getSnapshot()).state).toBe('needs-consent');
    store.grantConsent('openrouter', model.id);
    store.setModel('openrouter', { ...model, id: 'acme/other' });
    expect(readiness(store.getSnapshot()).state).toBe('needs-consent');
    store.setModel('openrouter', model);
    expect(readiness(store.getSnapshot()).state).toBe('ready');
    // A new browser session starts with an empty sessionStorage.
    s.sessionStore.clear();
    expect(readiness(createAiSettingsStore(s).getSnapshot()).state).toBe('needs-consent');
  });

  it('walks through the steps before it is ready', () => {
    const store = createAiSettingsStore(storage());
    expect(readiness(store.getSnapshot()).state).toBe('no-provider');
    store.setProvider('openrouter');
    expect(readiness(store.getSnapshot()).state).toBe('no-key');
    store.setKey('openrouter', 'k', false);
    expect(readiness(store.getSnapshot()).state).toBe('no-model');
    store.setProvider('anthropic');
    store.setKey('anthropic', 'k', false);
    expect(readiness(store.getSnapshot())).toMatchObject({ state: 'needs-consent', model: { id: 'claude-opus-5-5' } });
  });

  it('asks for consent separately for category suggestions, and forgetting the key withdraws it', () => {
    const store = createAiSettingsStore(storage());
    store.setProvider('anthropic');
    store.setKey('anthropic', 'sk-ant-1', false);
    store.grantConsent('anthropic', 'claude-opus-5-5');
    store.grantConsent('anthropic', 'claude-opus-5-5', 'assistant');
    expect(readiness(store.getSnapshot(), 'categories').state).toBe('needs-consent');
    store.grantConsent('anthropic', 'claude-opus-5-5', 'categories');
    expect(readiness(store.getSnapshot(), 'categories').state).toBe('ready');
    expect(consentKey('anthropic', 'claude-opus-5-5', 'categories')).toBe('categories:anthropic:claude-opus-5-5');
    store.forgetKey('anthropic');
    expect(store.getSnapshot().consents).toEqual([]);
  });

  it('asks for consent separately for the assistant and for receipts', () => {
    const s = storage();
    const store = createAiSettingsStore(s);
    store.setProvider('anthropic');
    store.setKey('anthropic', 'sk-ant-1', false);
    // Agreeing to send receipts does not agree to send the assistant's data summary, and the other way round.
    store.grantConsent('anthropic', 'claude-opus-5-5');
    expect(readiness(store.getSnapshot()).state).toBe('ready');
    expect(readiness(store.getSnapshot(), 'assistant').state).toBe('needs-consent');
    store.grantConsent('anthropic', 'claude-opus-5-5', 'assistant');
    expect(readiness(store.getSnapshot(), 'assistant')).toMatchObject({ state: 'ready', provider: 'anthropic', model: { id: 'claude-opus-5-5' }, apiKey: 'sk-ant-1' });
    expect(consentKey('anthropic', 'claude-opus-5-5', 'assistant')).toBe('assistant-v2:anthropic:claude-opus-5-5');
    expect(consentKey('anthropic', 'claude-opus-5-5')).toBe('anthropic:claude-opus-5-5');

    // Each is for a model: another model asks again.
    store.setModel('anthropic', ANTHROPIC_MODELS[1]!);
    expect(readiness(store.getSnapshot(), 'assistant').state).toBe('needs-consent');
    store.setModel('anthropic', ANTHROPIC_MODELS[0]!);

    // Consent is for this session only: a new session starts with none.
    expect(JSON.parse(s.sessionStore.getItem(AI_SESSION_KEY)!).consents).toEqual(['anthropic:claude-opus-5-5', 'assistant-v2:anthropic:claude-opus-5-5']);
    s.sessionStore.clear();
    expect(readiness(createAiSettingsStore(s).getSnapshot(), 'assistant').state).toBe('no-key');
  });

  it("asks again when the open session's assistant consent predates shops and spends being sent", () => {
    const s = storage();
    s.localStore.setItem(AI_SETTINGS_KEY, JSON.stringify({ provider: 'anthropic', models: { anthropic: 'claude-opus-5-5' } }));
    s.sessionStore.setItem(AI_SESSION_KEY, JSON.stringify({ keys: { anthropic: 'sk-ant-1' }, consents: ['anthropic:claude-opus-5-5', 'assistant:anthropic:claude-opus-5-5'] }));
    const store = createAiSettingsStore(s);
    expect(readiness(store.getSnapshot(), 'assistant').state).toBe('needs-consent');
    expect(readiness(store.getSnapshot()).state).toBe('ready'); // Receipts send the same as before.
    expect(store.getSnapshot().consents).toEqual(['anthropic:claude-opus-5-5']);
    store.grantConsent('anthropic', 'claude-opus-5-5', 'assistant');
    expect(readiness(createAiSettingsStore(s).getSnapshot(), 'assistant').state).toBe('ready');
  });

  it("withdraws the assistant's consent without touching receipts", () => {
    const store = createAiSettingsStore(storage());
    store.setProvider('anthropic');
    store.setKey('anthropic', 'k', false);
    store.grantConsent('anthropic', 'claude-opus-5-5');
    store.grantConsent('anthropic', 'claude-opus-5-5', 'assistant');
    store.revokeConsent('anthropic', 'claude-opus-5-5', 'assistant');
    expect(readiness(store.getSnapshot(), 'assistant').state).toBe('needs-consent');
    expect(readiness(store.getSnapshot()).state).toBe('ready');
    store.revokeConsent('anthropic', 'claude-opus-5-5', 'assistant'); // already withdrawn: nothing happens
    expect(store.getSnapshot().consents).toEqual(['anthropic:claude-opus-5-5']);
  });

  it("forgetting a key withdraws every feature's consent for that provider only", () => {
    const store = createAiSettingsStore(storage());
    store.setKey('anthropic', 'k1', false);
    store.setKey('openrouter', 'k2', false);
    store.grantConsent('anthropic', 'claude-opus-5-5');
    store.grantConsent('anthropic', 'claude-opus-5-5', 'assistant');
    store.grantConsent('openrouter', model.id);
    store.grantConsent('openrouter', model.id, 'assistant');
    store.forgetKey('anthropic');
    expect(store.getSnapshot().consents).toEqual(['openrouter:acme/vision', 'assistant-v2:openrouter:acme/vision']);
  });

  it('works when storage is unavailable', () => {
    const blocked: StorageAccess = { local: () => { throw new Error('blocked'); }, session: () => { throw new Error('blocked'); } };
    const store = createAiSettingsStore(blocked);
    store.setKey('anthropic', 'k', true);
    expect(store.getSnapshot().keys.anthropic).toBe('k');
  });
});
