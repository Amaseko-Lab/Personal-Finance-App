/**
 * The assistant's optional cloud answers (roadmap Stage 18), on the shared AI
 * providers (`src/ai/`, Settings → AI providers).
 *
 * Off by default, and only reachable after the person has set up a provider
 * and key in Settings and ticked consent for the assistant in this session.
 * The key lives where the shared settings keep it (never the database,
 * backups, sync or logs) and goes only to the provider it belongs to,
 * directly from the browser.
 *
 * What the provider receives is exactly what the page previews: the
 * instructions and the {@link DataSlice} JSON, plus the question and recent
 * turns. The reply is shown as AI-generated prose; the authoritative figures
 * beside it still come from the built-in engine on this device.
 */

import { AI_PROVIDERS, chat, type AiModel, type AiProviderId, type ChatDeps, type ChatInput, type ChatMessage } from '../../ai';
import { dataSliceJson, type DataSlice } from './data-slice';
import { CHANGES_FENCE, MAX_PROPOSALS } from './proposals';

/** Recent turns sent for context (question and the prose answer shown). */
export interface AssistantTurn {
  readonly question: string;
  readonly answer: string;
}

export const MAX_HISTORY_TURNS = 6;

export const SYSTEM_PROMPT = `You are the assistant inside Meridian, a personal finance app that keeps all data on the user's device. You answer questions about the user's own finances using only the JSON data provided below, which the app computed from their ledger. Amounts are decimal strings in the stated currency; spending values are positive amounts spent.

- Use figures exactly as given. Do not estimate or invent numbers. If the data does not answer the question, say so and name the page of the app that would help (Overview, Transactions, Budget, Goals, Plan, Reports, Investments).
- You may do simple arithmetic on the given figures; when you do, name the figures you used.
- Offer observations and budgeting ideas grounded in the data. Do not give individualized investment, tax or legal advice; say when a question needs a qualified professional.
- Reply in plain text without markdown headings or tables, in at most a few short paragraphs. The app shows the authoritative figures next to your reply.
- To explain a month, use "biggestSpends" (the month's largest single spends) and "topShops" (spending by shop), and compare categories with earlier months in "spendingByCategory".

Proposing changes: only when the user asks you to add a transaction or to change categories, you may propose changes. You cannot make changes yourself: the app shows each proposal to the user, who checks every transaction and confirms or declines it. Never say a change has been made. After your prose, put the proposals in one block exactly like this, and nothing after it:
\`\`\`${CHANGES_FENCE}
{"changes":[{"type":"recategorise","refs":["t3","t7"],"category":"Dining"},{"type":"recategorise","shop":"Grab","category":"Transport"},{"type":"add","date":"2026-12-28","amount":"12.50","direction":"out","shop":"Kopi & Toast","category":"Dining"}]}
\`\`\`
- "recategorise" moves spends to a category: name them by their "ref" in biggestSpends, or by "shop" to move every transaction in this month whose description is exactly that shop.
- "add" adds one transaction: a YYYY-MM-DD date, a positive amount as a decimal string, "direction" "out" for money spent or "in" for money received, a short description as "shop", and a category. The user picks the account.
- "category" must be exactly one of the names in "categories". Never invent a category, an amount or a date the user did not give; ask instead. At most ${MAX_PROPOSALS} changes.`;

/** The data block sent with every question (exported so the page and tests can show and check it). */
export function assistantContext(slice: DataSlice): string {
  return `Financial data (JSON):\n${dataSliceJson(slice)}`;
}

/** Everything sent to the provider, apart from the key and the model name. */
export function buildAssistantInput(slice: DataSlice, question: string, history: readonly AssistantTurn[]): ChatInput {
  const messages: ChatMessage[] = [];
  for (const turn of history.slice(-MAX_HISTORY_TURNS)) {
    messages.push({ role: 'user', content: turn.question }, { role: 'assistant', content: turn.answer });
  }
  messages.push({ role: 'user', content: question });
  return { instructions: SYSTEM_PROMPT, context: assistantContext(slice), messages };
}

/** Who wrote an AI reply, for its label: the model, and the service it was reached through when that is not its maker. */
export function replyLabel(provider: AiProviderId, model: AiModel): string {
  return provider === 'openrouter' ? `${model.label} (via ${AI_PROVIDERS.openrouter.label})` : model.label;
}

export interface AskCloudOptions {
  readonly provider: AiProviderId;
  readonly model: AiModel;
  readonly apiKey: string;
  readonly slice: DataSlice;
  readonly question: string;
  readonly history: readonly AssistantTurn[];
  /** Test seams: supply a client or `fetch` instead of the real ones. */
  readonly deps?: ChatDeps;
}

/** Ask the chosen provider; resolves to its prose answer or throws an `AiProviderError`. */
export function askCloud(options: AskCloudOptions): Promise<string> {
  return chat(
    { provider: options.provider, model: options.model, apiKey: options.apiKey, input: buildAssistantInput(options.slice, options.question, options.history) },
    options.deps,
  );
}
