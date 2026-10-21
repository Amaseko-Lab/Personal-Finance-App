/**
 * A text conversation with whichever provider the person chose, for features
 * that answer in prose (the assistant). Counterpart of `receipt-reader.ts`,
 * on the same providers, keys and consent store.
 *
 * Anthropic goes through the official SDK (loaded lazily, called from the
 * browser with the person's own key); OpenRouter through plain `fetch`. Both
 * take the same {@link ChatInput}, so the caller never couples to a vendor.
 * Called only after the person has entered a key and agreed, in this session,
 * to send to that provider and model.
 */

import type Anthropic from '@anthropic-ai/sdk';
import { OPENROUTER_API, openRouterStatusMessage, type FetchLike } from './openrouter';
import { AiProviderError, type AiModel, type AiProviderId } from './providers';

export interface ChatMessage {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

export interface ChatInput {
  /** Fixed instructions for the model. */
  readonly instructions: string;
  /** The labelled data the model answers from. Stable within a conversation (Anthropic caches it). */
  readonly context: string;
  /** The conversation, oldest first, ending with the person's question. */
  readonly messages: readonly ChatMessage[];
}

/** The minimal client surface used here (lets tests inject a fake). */
export interface AnthropicChatClient {
  readonly beta: { readonly messages: { create(body: Anthropic.Beta.MessageCreateParamsNonStreaming): Promise<Anthropic.Beta.BetaMessage> } };
}

export interface ChatDeps {
  readonly anthropicClient?: AnthropicChatClient;
  readonly fetch?: FetchLike;
}

export interface ChatRequest {
  readonly provider: AiProviderId;
  readonly model: AiModel;
  readonly apiKey: string;
  readonly input: ChatInput;
}

/** The exact request body sent to Anthropic's Messages API. */
export function buildAnthropicChatRequest(model: string, input: ChatInput): Anthropic.Beta.MessageCreateParamsNonStreaming {
  const request: Anthropic.Beta.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: 16000,
    system: [
      { type: 'text', text: input.instructions },
      // Stable within a conversation, so later questions reuse the cached prefix.
      { type: 'text', text: input.context, cache_control: { type: 'ephemeral' } },
    ],
    messages: input.messages.map((message) => ({ role: message.role, content: message.content })),
  };
  if (model === 'claude-opus-5-5') {
    // Server-side refusal fallbacks: a declined request is re-run on a suitable model within the same call.
    return { ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: 'medium' } };
  }
  if (model === 'claude-sonnet-5-5') return { ...request, output_config: { effort: 'medium' } };
  return request;
}

/** The exact request body sent to OpenRouter's chat completions endpoint. */
export function buildOpenRouterChatRequest(model: AiModel, input: ChatInput): Record<string, unknown> {
  return {
    model: model.id,
    max_tokens: 8000,
    messages: [
      { role: 'system', content: `${input.instructions}\n\n${input.context}` },
      ...input.messages.map((message) => ({ role: message.role, content: message.content })),
    ],
  };
}

async function defaultAnthropicClient(apiKey: string): Promise<{ client: AnthropicChatClient; sdk: typeof Anthropic }> {
  const { default: SDK } = await import('@anthropic-ai/sdk');
  return { client: new SDK({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 }), sdk: SDK };
}

function describeAnthropicError(error: unknown, sdk: typeof Anthropic | null): string {
  if (sdk !== null) {
    if (error instanceof sdk.AuthenticationError) return 'Anthropic rejected the API key. Check it in Settings and try again.';
    if (error instanceof sdk.PermissionDeniedError) return 'This API key is not allowed to use that model.';
    if (error instanceof sdk.NotFoundError) return 'That model is not available to this API key.';
    if (error instanceof sdk.RateLimitError) return 'Anthropic is rate limiting this key. Wait a moment and try again.';
    if (error instanceof sdk.APIConnectionError) return 'Could not reach Anthropic. Check your connection.';
    if (error instanceof sdk.APIError) return `Anthropic returned an error (${String(error.status ?? 'unknown')}).`;
  }
  return error instanceof Error ? error.message : 'The request to Anthropic failed.';
}

const CUT_OFF_NOTE = '(The answer was cut off at the length limit.)';

async function chatWithAnthropic(request: ChatRequest, deps: ChatDeps): Promise<string> {
  let sdk: typeof Anthropic | null = null;
  let client = deps.anthropicClient;
  let response: Anthropic.Beta.BetaMessage;
  try {
    if (client === undefined) {
      const loaded = await defaultAnthropicClient(request.apiKey.trim());
      client = loaded.client;
      sdk = loaded.sdk;
    }
    response = await client.beta.messages.create(buildAnthropicChatRequest(request.model.id, request.input));
  } catch (error) {
    throw new AiProviderError(describeAnthropicError(error, sdk));
  }
  if (response.stop_reason === 'refusal') throw new AiProviderError('The model declined to answer this question.');
  const text = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim();
  if (text === '') throw new AiProviderError('The model returned an empty answer.');
  return response.stop_reason === 'max_tokens' ? `${text}\n\n${CUT_OFF_NOTE}` : text;
}

function openRouterReply(json: unknown): string {
  const record = json !== null && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  if (record.error !== undefined) throw new AiProviderError('OpenRouter could not complete the request. Try again or choose another model.');
  const choice = Array.isArray(record.choices) ? (record.choices[0] as Record<string, unknown> | undefined) : undefined;
  const message = choice?.message !== null && typeof choice?.message === 'object' ? (choice.message as Record<string, unknown>) : {};
  let text = '';
  if (typeof message.content === 'string') text = message.content;
  // Some providers return content as an array of text parts.
  else if (Array.isArray(message.content)) {
    text = message.content.map((part) => (part !== null && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).join('');
  }
  text = text.trim();
  if (text === '') throw new AiProviderError('The model returned an empty answer.');
  return choice?.finish_reason === 'length' ? `${text}\n\n${CUT_OFF_NOTE}` : text;
}

async function chatWithOpenRouter(request: ChatRequest, deps: ChatDeps): Promise<string> {
  const fetchImpl = deps.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  let response: Response;
  try {
    response = await fetchImpl(`${OPENROUTER_API}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${request.apiKey.trim()}`, 'Content-Type': 'application/json', 'X-Title': 'Meridian' },
      body: JSON.stringify(buildOpenRouterChatRequest(request.model, request.input)),
    });
  } catch {
    throw new AiProviderError('Could not reach OpenRouter. Check your connection.');
  }
  if (!response.ok) throw new AiProviderError(openRouterStatusMessage(response.status));
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new AiProviderError('OpenRouter returned an answer that could not be read.');
  }
  return openRouterReply(json);
}

/** Ask the chosen provider; resolves to its prose answer or throws {@link AiProviderError}. */
export function chat(request: ChatRequest, deps: ChatDeps = {}): Promise<string> {
  if (request.apiKey.trim() === '') return Promise.reject(new AiProviderError('Add your API key in Settings, under AI providers, first.'));
  return request.provider === 'anthropic' ? chatWithAnthropic(request, deps) : chatWithOpenRouter(request, deps);
}
