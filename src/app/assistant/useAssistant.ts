/**
 * The assistant page state (roadmap Stage 18).
 *
 * One `loadOverview` snapshot (re-read when data changes) is the only data
 * source for both providers. The conversation lives in memory only: it is
 * never written to the database or to storage, and leaving the page ends it.
 *
 * Settings: the chosen provider and model are remembered in `localStorage`
 * (not secrets). The Anthropic API key and the consent to send the data
 * slice live in `sessionStorage` only, so they end with the browser session.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Month } from '../../domain/budget/month';
import type { Store } from '../../store';
import { currentGoalsMonth } from '../goals/useGoals';
import { loadOverview, type OverviewModel } from '../overview/query';
import { useDataRevision } from '../store/data-revision';
import {
  askClaude,
  CLAUDE_MODELS,
  DEFAULT_CLAUDE_MODEL,
  isClaudeModel,
  type ClaudeClient,
  type ClaudeModelId,
  type ClaudeTurn,
} from './claude';
import { buildDataSlice, type DataSlice } from './data-slice';
import { answerLocally } from './engine';
import type { AssistantMessage } from './types';

export type AssistantProviderId = 'built-in' | 'claude';

export interface AssistantSettings {
  readonly provider: AssistantProviderId;
  readonly model: ClaudeModelId;
  readonly apiKey: string;
  readonly consent: boolean;
}

export const SETTINGS_KEY = 'meridian.assistant.settings.v1';
export const SESSION_KEY = 'meridian.assistant.session.v1';

function readJson(storage: () => Storage, key: string): Record<string, unknown> {
  try {
    const raw = storage().getItem(key);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function writeJson(storage: () => Storage, key: string, value: unknown): void {
  try {
    storage().setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode, blocked); settings then last for this page only.
  }
}

function initialSettings(): AssistantSettings {
  const saved = readJson(() => localStorage, SETTINGS_KEY);
  const session = readJson(() => sessionStorage, SESSION_KEY);
  const model = typeof saved.model === 'string' && isClaudeModel(saved.model) ? saved.model : DEFAULT_CLAUDE_MODEL;
  return {
    provider: saved.provider === 'claude' ? 'claude' : 'built-in',
    model,
    apiKey: typeof session.apiKey === 'string' ? session.apiKey : '',
    consent: session.consent === true,
  };
}

export interface AssistantData {
  readonly model: OverviewModel | null;
  readonly error: Error | null;
  readonly slice: DataSlice | null;
  readonly messages: readonly AssistantMessage[];
  readonly busy: boolean;
  readonly settings: AssistantSettings;
  /** True when questions will be sent to Claude (provider chosen, key entered, consent given). */
  readonly claudeReady: boolean;
  readonly updateSettings: (patch: Partial<AssistantSettings>) => void;
  readonly forgetKey: () => void;
  readonly ask: (question: string) => void;
  readonly clear: () => void;
}

let nextId = 0;
const newMessageId = (): string => `m${(nextId += 1)}`;

export function useAssistant(store: Store, month: Month = currentGoalsMonth(), claudeClient?: ClaudeClient): AssistantData {
  const revision = useDataRevision();
  const [model, setModel] = useState<OverviewModel | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [messages, setMessages] = useState<readonly AssistantMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<AssistantSettings>(initialSettings);
  const requestId = useRef(0);

  useEffect(() => {
    const current = requestId.current + 1;
    requestId.current = current;
    loadOverview(store, month).then(
      (next) => { if (current === requestId.current) { setModel(next); setError(null); } },
      (caught: unknown) => { if (current === requestId.current) setError(caught instanceof Error ? caught : new Error(String(caught))); },
    );
  }, [store, month, revision]);

  const slice = useMemo(() => (model === null ? null : buildDataSlice(model)), [model]);

  const updateSettings = useCallback((patch: Partial<AssistantSettings>): void => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      writeJson(() => localStorage, SETTINGS_KEY, { provider: next.provider, model: next.model });
      if (next.apiKey === '' && !next.consent) {
        try { sessionStorage.removeItem(SESSION_KEY); } catch { /* nothing stored */ }
      } else {
        writeJson(() => sessionStorage, SESSION_KEY, { apiKey: next.apiKey, consent: next.consent });
      }
      return next;
    });
  }, []);

  const forgetKey = useCallback((): void => updateSettings({ apiKey: '', consent: false }), [updateSettings]);

  const claudeReady = settings.provider === 'claude' && settings.apiKey.trim() !== '' && settings.consent;

  const ask = useCallback((raw: string): void => {
    const question = raw.trim();
    if (question === '' || model === null || busy) return;
    const local = answerLocally(question, model);
    const userMessage: AssistantMessage = { id: newMessageId(), role: 'user', question };
    if (!claudeReady || slice === null) {
      setMessages((prev) => [...prev, userMessage, { id: newMessageId(), role: 'assistant', reply: local }]);
      return;
    }
    const history: ClaudeTurn[] = [];
    let pending: string | null = null;
    for (const message of messages) {
      if (message.role === 'user') pending = message.question ?? null;
      else if (pending !== null && message.reply !== undefined) {
        history.push({ question: pending, answer: message.reply.text.join('\n\n') });
        pending = null;
      }
    }
    setMessages((prev) => [...prev, userMessage]);
    setBusy(true);
    const label = CLAUDE_MODELS.find((m) => m.id === settings.model)?.label ?? settings.model;
    askClaude({ apiKey: settings.apiKey, model: settings.model, slice, question, history, ...(claudeClient !== undefined ? { client: claudeClient } : {}) })
      .then((text) => {
        const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== '');
        setMessages((prev) => [...prev, {
          id: newMessageId(),
          role: 'assistant',
          reply: { ...local, text: paragraphs, provider: { id: `claude:${settings.model}`, label, generated: true } },
        }]);
      })
      .catch((caught: unknown) => {
        setMessages((prev) => [...prev, {
          id: newMessageId(),
          role: 'assistant',
          reply: local,
          error: caught instanceof Error ? caught.message : String(caught),
        }]);
      })
      .finally(() => setBusy(false));
  }, [model, busy, claudeReady, slice, messages, settings, claudeClient]);

  const clear = useCallback(() => setMessages([]), []);

  return { model, error, slice, messages, busy, settings, claudeReady, updateSettings, forgetKey, ask, clear };
}
