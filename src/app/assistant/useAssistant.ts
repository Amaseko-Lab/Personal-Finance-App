/**
 * The assistant page state (roadmap Stage 18).
 *
 * One `loadOverview` snapshot (re-read when data changes) is the only data
 * source for both ways of answering. The conversation lives in memory only: it
 * is never written to the database or to storage, and leaving the page ends it.
 *
 * Settings: which provider answers, which model, the API key and the consent
 * to send come from the shared AI settings (`src/ai/`, Settings → AI
 * providers); the assistant has no key entry of its own. Consent is the
 * assistant's own (`AiPurpose` "assistant"), because what it sends differs
 * from what a receipt scan sends. The only thing stored here is whether the
 * person wants AI answers at all (`./preferences`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AI_PROVIDERS, aiSettingsStore, readiness, useAiSettings, type AiReadiness, type AiSettingsStore, type ChatDeps } from '../../ai';
import type { Month } from '../../domain/budget/month';
import type { Store } from '../../store';
import { currentGoalsMonth } from '../goals/useGoals';
import { loadOverview, type OverviewModel } from '../overview/query';
import { useDataRevision } from '../store/data-revision';
import { askCloud, replyLabel, type AssistantTurn } from './cloud';
import { buildDataSlice, type DataSlice } from './data-slice';
import { answerLocally } from './engine';
import { loadAnswerWith, savePreference, type AnswerWith } from './preferences';
import type { AssistantMessage } from './types';

export interface AssistantData {
  readonly model: OverviewModel | null;
  readonly error: Error | null;
  readonly slice: DataSlice | null;
  readonly messages: readonly AssistantMessage[];
  readonly busy: boolean;
  /** What the person chose: built-in answers, or the AI provider set up in Settings. */
  readonly answerWith: AnswerWith;
  readonly setAnswerWith: (answerWith: AnswerWith) => void;
  /** Where the shared provider settings stand for the assistant: the next step, or ready. */
  readonly ai: AiReadiness;
  /** True when questions will be sent to the provider (AI chosen, key set, consent given). */
  readonly cloudReady: boolean;
  /** Agree (or stop agreeing) to send the data summary to the chosen provider and model in this session. */
  readonly setConsent: (granted: boolean) => void;
  readonly ask: (question: string) => void;
  readonly clear: () => void;
}

export interface UseAssistantOptions {
  /** Test seam: the shared AI settings (default: the app's). */
  readonly aiStore?: AiSettingsStore;
  /** Test seams: a fake Anthropic client or `fetch` for the provider calls. */
  readonly chatDeps?: ChatDeps;
}

let nextId = 0;
const newMessageId = (): string => `m${(nextId += 1)}`;

export function useAssistant(store: Store, month: Month = currentGoalsMonth(), options: UseAssistantOptions = {}): AssistantData {
  const aiStore = options.aiStore ?? aiSettingsStore();
  const { chatDeps } = options;
  const revision = useDataRevision();
  const [model, setModel] = useState<OverviewModel | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [messages, setMessages] = useState<readonly AssistantMessage[]>([]);
  const [busy, setBusy] = useState(false);
  // Before the settings are read: this moves the old assistant-only key into them.
  const [answerWith, setAnswerWithState] = useState<AnswerWith>(() => loadAnswerWith(aiStore));
  const aiSettings = useAiSettings(aiStore);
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
  const ai = useMemo(() => readiness(aiSettings, 'assistant'), [aiSettings]);

  const setAnswerWith = useCallback((next: AnswerWith): void => {
    setAnswerWithState(next);
    savePreference(next);
  }, []);

  const setConsent = useCallback((granted: boolean): void => {
    if (ai.state !== 'needs-consent' && ai.state !== 'ready') return;
    if (granted) aiStore.grantConsent(ai.provider, ai.model.id, 'assistant');
    else aiStore.revokeConsent(ai.provider, ai.model.id, 'assistant');
  }, [ai, aiStore]);

  const cloudReady = answerWith === 'ai' && ai.state === 'ready';

  const ask = useCallback((raw: string): void => {
    const question = raw.trim();
    if (question === '' || model === null || busy) return;
    const local = answerLocally(question, model);
    const userMessage: AssistantMessage = { id: newMessageId(), role: 'user', question };
    if (answerWith !== 'ai' || ai.state !== 'ready' || slice === null) {
      setMessages((prev) => [...prev, userMessage, { id: newMessageId(), role: 'assistant', reply: local }]);
      return;
    }
    const { provider, model: aiModel, apiKey } = ai;
    const history: AssistantTurn[] = [];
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
    askCloud({ provider, model: aiModel, apiKey, slice, question, history, ...(chatDeps !== undefined ? { deps: chatDeps } : {}) })
      .then((text) => {
        const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== '');
        setMessages((prev) => [...prev, {
          id: newMessageId(),
          role: 'assistant',
          reply: { ...local, text: paragraphs, provider: { id: `${provider}:${aiModel.id}`, label: replyLabel(provider, aiModel), generated: true } },
        }]);
      })
      .catch((caught: unknown) => {
        setMessages((prev) => [...prev, {
          id: newMessageId(),
          role: 'assistant',
          reply: local,
          error: caught instanceof Error ? caught.message : String(caught),
          errorFrom: AI_PROVIDERS[provider].label,
        }]);
      })
      .finally(() => setBusy(false));
  }, [model, busy, answerWith, ai, slice, messages, chatDeps]);

  const clear = useCallback(() => setMessages([]), []);

  return { model, error, slice, messages, busy, answerWith, setAnswerWith, ai, cloudReady, setConsent, ask, clear };
}
