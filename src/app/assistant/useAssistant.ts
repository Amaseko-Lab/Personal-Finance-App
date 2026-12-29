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
import type { Account } from '../../domain/ledger/account';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';
import { addProposed, moveToCategory, undoAdd, undoMove, type MoveSnapshot } from './changes';
import { askCloud, replyLabel, type AssistantTurn } from './cloud';
import { buildDataSlice, type DataSlice } from './data-slice';
import { answerLocally } from './engine';
import { buildMonthDetail, type MonthDetail } from './month-detail';
import { parseReply, type AssistantProposal, type ProposalContext } from './proposals';
import { loadAnswerWith, savePreference, type AnswerWith } from './preferences';
import type { AssistantMessage } from './types';

/** Where one proposed change stands. */
export interface ProposalStatus {
  readonly state: 'waiting' | 'saving' | 'done' | 'dismissed' | 'undoing';
  /** Why the last confirm or undo failed (nothing was changed). */
  readonly error?: string;
  /** What was done, for the done row ("Moved 3 transactions to Dining."). */
  readonly doneText?: string;
}

/** An account a proposed transaction can be added to. */
export interface ProposalAccount {
  readonly id: string;
  readonly name: string;
}

/** What the person chose on a proposal's card before confirming it. */
export interface ProposalChoice {
  /** For a move: the rows left ticked. */
  readonly transactionIds?: readonly string[];
  /** For an add: the account. */
  readonly accountId?: string;
}

export interface AssistantData {
  readonly model: OverviewModel | null;
  /** The selected month's spends in detail (null while loading). */
  readonly detail: MonthDetail | null;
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
  /** Accounts an added transaction can go into, and the one picked first. */
  readonly proposalAccounts: readonly ProposalAccount[];
  readonly defaultAccountId: string | null;
  readonly proposalStatus: (id: string) => ProposalStatus;
  readonly confirmProposal: (proposal: AssistantProposal, choice: ProposalChoice) => void;
  readonly dismissProposal: (id: string) => void;
  readonly undoProposal: (id: string) => void;
}

interface LedgerFacts {
  readonly transactions: readonly Transaction[];
  readonly categories: readonly Category[];
  readonly accounts: readonly Account[];
}

/** Open accounts in the ledger's currency, the one with the most spends in the last 90 days first. */
function accountsForAdding(facts: LedgerFacts, currency: string): { list: ProposalAccount[]; first: string | null } {
  const open = facts.accounts.filter((a) => a.archived !== true && a.currency === currency && a.type !== 'investment');
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const uses = new Map<string, number>();
  for (const t of facts.transactions) {
    if (t.kind === 'expense' && String(t.date) >= since) uses.set(t.accountId, (uses.get(t.accountId) ?? 0) + 1);
  }
  let first: string | null = null;
  let most = -1;
  for (const a of open) {
    const n = uses.get(a.id) ?? 0;
    if (n > most) { most = n; first = a.id; }
  }
  return { list: open.map((a) => ({ id: a.id, name: a.name })), first };
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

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
  const [facts, setFacts] = useState<LedgerFacts | null>(null);
  const [reload, setReload] = useState(0);
  const [statuses, setStatuses] = useState<Readonly<Record<string, ProposalStatus>>>({});
  const undoData = useRef(new Map<string, { move?: MoveSnapshot; added?: Transaction }>());
  const [messages, setMessages] = useState<readonly AssistantMessage[]>([]);
  const [busy, setBusy] = useState(false);
  // Before the settings are read: this moves the old assistant-only key into them.
  const [answerWith, setAnswerWithState] = useState<AnswerWith>(() => loadAnswerWith(aiStore));
  const aiSettings = useAiSettings(aiStore);
  const requestId = useRef(0);

  useEffect(() => {
    const current = requestId.current + 1;
    requestId.current = current;
    Promise.all([loadOverview(store, month), store.transactions.list(), store.categories.list(), store.accounts.list()]).then(
      ([next, transactions, categories, accounts]) => {
        if (current !== requestId.current) return;
        setModel(next);
        setFacts({ transactions, categories, accounts });
        setError(null);
      },
      (caught: unknown) => { if (current === requestId.current) setError(caught instanceof Error ? caught : new Error(String(caught))); },
    );
  }, [store, month, revision, reload]);

  const detail = useMemo(
    () => (model === null || facts === null ? null : buildMonthDetail(facts.transactions, facts.categories, model.month, model.currency)),
    [model, facts],
  );
  const slice = useMemo(() => (model === null ? null : buildDataSlice(model, detail)), [model, detail]);
  const adding = useMemo(() => (model === null || facts === null ? { list: [], first: null } : accountsForAdding(facts, model.currency)), [model, facts]);
  const proposalContext: ProposalContext | null = model === null || facts === null || detail === null
    ? null
    : { detail, transactions: facts.transactions, categories: facts.categories, month: model.month, currency: model.currency };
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
    const local = answerLocally(question, model, detail);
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
        const parsed = parseReply(text, proposalContext);
        const paragraphs = parsed.prose.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p !== '');
        if (paragraphs.length === 0 && parsed.proposals.length > 0) paragraphs.push('Here is what I would change. Check it before I do anything.');
        setMessages((prev) => [...prev, {
          id: newMessageId(),
          role: 'assistant',
          reply: { ...local, text: paragraphs, provider: { id: `${provider}:${aiModel.id}`, label: replyLabel(provider, aiModel), generated: true } },
          ...(parsed.proposals.length > 0 ? { proposals: parsed.proposals } : {}),
          ...(parsed.dropped > 0 ? { droppedProposals: parsed.dropped } : {}),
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
  }, [model, detail, busy, answerWith, ai, slice, messages, chatDeps, proposalContext]);

  const clear = useCallback(() => setMessages([]), []);

  const setStatus = useCallback((id: string, status: ProposalStatus): void => {
    setStatuses((prev) => ({ ...prev, [id]: status }));
  }, []);

  const proposalStatus = useCallback((id: string): ProposalStatus => statuses[id] ?? { state: 'waiting' }, [statuses]);

  const confirmProposal = useCallback((proposal: AssistantProposal, choice: ProposalChoice): void => {
    const current = statuses[proposal.id]?.state ?? 'waiting';
    if (current !== 'waiting') return;
    setStatus(proposal.id, { state: 'saving' });
    const run = async (): Promise<string> => {
      if (proposal.kind === 'recategorise') {
        const offered = new Set(proposal.rows.map((r) => r.transactionId));
        const ids = (choice.transactionIds ?? []).filter((id) => offered.has(id));
        const move = await moveToCategory(store, ids, proposal.categoryId);
        undoData.current.set(proposal.id, { move });
        return `Moved ${plural(move.rows.length, 'transaction')} to ${proposal.categoryName}.`;
      }
      const accountId = choice.accountId ?? '';
      const added = await addProposed(store, proposal, accountId);
      undoData.current.set(proposal.id, { added });
      return `Added ${proposal.shop} to ${proposal.categoryName}.`;
    };
    run().then(
      (doneText) => { setStatus(proposal.id, { state: 'done', doneText }); setReload((n) => n + 1); },
      (caught: unknown) => setStatus(proposal.id, { state: current, error: caught instanceof Error ? caught.message : String(caught) }),
    );
  }, [statuses, setStatus, store]);

  const dismissProposal = useCallback((id: string): void => {
    const current = statuses[id]?.state ?? 'waiting';
    if (current === 'waiting') setStatus(id, { state: 'dismissed' });
  }, [statuses, setStatus]);

  const undoProposal = useCallback((id: string): void => {
    const done = statuses[id];
    const saved = undoData.current.get(id);
    if (done?.state !== 'done' || saved === undefined) return;
    setStatus(id, { ...done, state: 'undoing' });
    const run = saved.move !== undefined ? undoMove(store, saved.move) : saved.added !== undefined ? undoAdd(store, saved.added) : Promise.resolve();
    run.then(
      () => { undoData.current.delete(id); setStatus(id, { state: 'waiting' }); setReload((n) => n + 1); },
      (caught: unknown) => setStatus(id, { ...done, error: caught instanceof Error ? caught.message : String(caught) }),
    );
  }, [statuses, setStatus, store]);

  return {
    model, detail, error, slice, messages, busy, answerWith, setAnswerWith, ai, cloudReady, setConsent, ask, clear,
    proposalAccounts: adding.list, defaultAccountId: adding.first, proposalStatus, confirmProposal, dismissProposal, undoProposal,
  };
}
