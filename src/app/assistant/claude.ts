/**
 * Optional Claude provider (roadmap Stage 18): bring your own Anthropic API key.
 *
 * Off by default, and only reachable after the person has entered a key and
 * ticked consent for this session. The key is held in `sessionStorage` by
 * the page (never the database, backups or code) and is sent only to
 * Anthropic's API, directly from the browser (`dangerouslyAllowBrowser`: the
 * key is the person's own, typed into their own device).
 *
 * What Claude receives is exactly the {@link DataSlice} JSON the page
 * previews, plus the question and recent turns. Claude's reply is shown as
 * AI-generated prose; the authoritative figures beside it still come from the
 * built-in engine on this device.
 *
 * The SDK is loaded lazily so the app does not pay for it until it is used.
 */

import type Anthropic from '@anthropic-ai/sdk';
import { dataSliceJson, type DataSlice } from './data-slice';

export const CLAUDE_MODELS = [
  { id: 'claude-opus-5', label: 'Claude Opus 5' },
  { id: 'claude-sonnet-5', label: 'Claude Sonnet 5' },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
] as const;
export type ClaudeModelId = (typeof CLAUDE_MODELS)[number]['id'];
export const DEFAULT_CLAUDE_MODEL: ClaudeModelId = 'claude-opus-5';

export function isClaudeModel(value: string | null): value is ClaudeModelId {
  return CLAUDE_MODELS.some((m) => m.id === value);
}

/** Recent turns sent for context (question and the prose answer shown). */
export interface ClaudeTurn {
  readonly question: string;
  readonly answer: string;
}

export const MAX_HISTORY_TURNS = 6;

export class AssistantProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AssistantProviderError';
  }
}

export const SYSTEM_PROMPT = `You are the assistant inside Meridian, a personal finance app that keeps all data on the user's device. You answer questions about the user's own finances using only the JSON data provided below, which the app computed from their ledger. Amounts are decimal strings in the stated currency; spending values are positive amounts spent.

- Use figures exactly as given. Do not estimate or invent numbers. If the data does not answer the question, say so and name the page of the app that would help (Overview, Transactions, Budget, Goals, Plan, Reports, Investments).
- You may do simple arithmetic on the given figures; when you do, name the figures you used.
- Offer observations and budgeting ideas grounded in the data. Do not give individualized investment, tax or legal advice; say when a question needs a qualified professional.
- Reply in plain text without markdown headings or tables, in at most a few short paragraphs. The app shows the authoritative figures next to your reply.`;

/** The exact request body sent to the Messages API (exported so the page and tests can show and check it). */
export function buildClaudeRequest(
  model: ClaudeModelId,
  slice: DataSlice,
  question: string,
  history: readonly ClaudeTurn[],
): Anthropic.Beta.MessageCreateParamsNonStreaming {
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const turn of history.slice(-MAX_HISTORY_TURNS)) {
    messages.push({ role: 'user', content: turn.question }, { role: 'assistant', content: turn.answer });
  }
  messages.push({ role: 'user', content: question });
  const request: Anthropic.Beta.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: 16000,
    system: [
      { type: 'text', text: SYSTEM_PROMPT },
      // Stable within a session, so later questions reuse the cached prefix.
      { type: 'text', text: `Financial data (JSON):\n${dataSliceJson(slice)}`, cache_control: { type: 'ephemeral' } },
    ],
    messages,
  };
  if (model === 'claude-opus-5') {
    // Server-side refusal fallbacks: a declined request is re-run on a suitable model within the same call.
    return { ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: 'medium' } };
  }
  if (model === 'claude-sonnet-5') return { ...request, output_config: { effort: 'medium' } };
  return request;
}

/** The minimal client surface used here (lets tests inject a fake). */
export interface ClaudeClient {
  readonly beta: { readonly messages: { create(body: Anthropic.Beta.MessageCreateParamsNonStreaming): Promise<Anthropic.Beta.BetaMessage> } };
}

async function defaultClient(apiKey: string): Promise<{ client: ClaudeClient; sdk: typeof Anthropic }> {
  const { default: SDK } = await import('@anthropic-ai/sdk');
  return { client: new SDK({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 }), sdk: SDK };
}

function describeError(error: unknown, sdk: typeof Anthropic | null): string {
  if (sdk !== null) {
    if (error instanceof sdk.AuthenticationError) return 'Anthropic rejected the API key. Check it and try again.';
    if (error instanceof sdk.PermissionDeniedError) return 'This API key is not allowed to use that model.';
    if (error instanceof sdk.NotFoundError) return 'That model is not available to this API key.';
    if (error instanceof sdk.RateLimitError) return 'Anthropic is rate limiting this key. Wait a moment and try again.';
    if (error instanceof sdk.APIConnectionError) return 'Could not reach Anthropic. Check your connection.';
    if (error instanceof sdk.APIError) return `Anthropic returned an error (${String(error.status ?? 'unknown')}).`;
  }
  return error instanceof Error ? error.message : 'The request to Anthropic failed.';
}

export interface AskClaudeOptions {
  readonly apiKey: string;
  readonly model: ClaudeModelId;
  readonly slice: DataSlice;
  readonly question: string;
  readonly history: readonly ClaudeTurn[];
  /** Test seam: supply a client instead of loading the SDK. */
  readonly client?: ClaudeClient;
}

/** Ask Claude; resolves to its prose answer or throws {@link AssistantProviderError}. */
export async function askClaude(options: AskClaudeOptions): Promise<string> {
  if (options.apiKey.trim() === '') throw new AssistantProviderError('Enter your Anthropic API key first.');
  let sdk: typeof Anthropic | null = null;
  let client = options.client;
  let response: Anthropic.Beta.BetaMessage;
  try {
    if (client === undefined) {
      const loaded = await defaultClient(options.apiKey.trim());
      client = loaded.client;
      sdk = loaded.sdk;
    }
    response = await client.beta.messages.create(buildClaudeRequest(options.model, options.slice, options.question, options.history));
  } catch (error) {
    throw new AssistantProviderError(describeError(error, sdk));
  }
  if (response.stop_reason === 'refusal') {
    throw new AssistantProviderError('Claude declined to answer this question. The built-in answer is shown instead.');
  }
  const text = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim();
  if (text === '') throw new AssistantProviderError('Claude returned an empty answer.');
  if (response.stop_reason === 'max_tokens') return `${text}\n\n(The answer was cut off at the length limit.)`;
  return text;
}
