/**
 * Read a receipt with an Anthropic model, using the person's own API key.
 *
 * The browser calls Anthropic directly (`dangerouslyAllowBrowser`: the key is
 * the person's own, typed into their own device). The reply is constrained to
 * {@link RECEIPT_JSON_SCHEMA} and then still checked field by field, because
 * it only ever pre-fills a form the person reviews. The SDK is loaded lazily.
 */

import type Anthropic from '@anthropic-ai/sdk';
import { RECEIPT_INSTRUCTIONS, RECEIPT_JSON_SCHEMA, parseReceiptReadingText, type ReceiptFile, type ReceiptReading } from '../receipts';
import { AiProviderError } from './providers';

/** The minimal client surface used here (lets tests inject a fake). */
export interface AnthropicReceiptClient {
  readonly beta: { readonly messages: { create(body: Anthropic.Beta.MessageCreateParamsNonStreaming): Promise<Anthropic.Beta.BetaMessage> } };
}

function fileBlock(file: ReceiptFile): Anthropic.Beta.BetaContentBlockParam {
  return file.kind === 'pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.base64 } }
    : { type: 'image', source: { type: 'base64', media_type: file.mediaType, data: file.base64 } };
}

/** The exact request body sent to the Messages API. */
export function buildAnthropicReceiptRequest(model: string, file: ReceiptFile): Anthropic.Beta.MessageCreateParamsNonStreaming {
  const request: Anthropic.Beta.MessageCreateParamsNonStreaming = {
    model,
    max_tokens: 16000,
    messages: [{ role: 'user', content: [fileBlock(file), { type: 'text', text: RECEIPT_INSTRUCTIONS }] }],
    // Reading one receipt is a simple extraction, so low effort is enough.
    output_config: { effort: 'low', format: { type: 'json_schema', schema: RECEIPT_JSON_SCHEMA as unknown as Record<string, unknown> } },
  };
  if (model === 'claude-opus-5-5' || model === 'claude-sonnet-5-5') {
    // Server-side refusal fallback: a declined request is re-run on a suitable model within the same call.
    return { ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
  }
  return request;
}

async function defaultClient(apiKey: string): Promise<{ client: AnthropicReceiptClient; sdk: typeof Anthropic }> {
  const { default: SDK } = await import('@anthropic-ai/sdk');
  return { client: new SDK({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 }), sdk: SDK };
}

function describeError(error: unknown, sdk: typeof Anthropic | null): string {
  if (sdk !== null) {
    if (error instanceof sdk.AuthenticationError) return 'Anthropic rejected the API key. Check it in Settings and try again.';
    if (error instanceof sdk.PermissionDeniedError) return 'This API key is not allowed to use that model.';
    if (error instanceof sdk.NotFoundError) return 'That model is not available to this API key.';
    if (error instanceof sdk.RateLimitError) return 'Anthropic is rate limiting this key. Wait a moment and try again.';
    if (error instanceof sdk.BadRequestError) return 'Anthropic could not read this file. Try a clearer photo.';
    if (error instanceof sdk.APIConnectionError) return 'Could not reach Anthropic. Check your connection.';
    if (error instanceof sdk.APIError) return `Anthropic returned an error (${String(error.status ?? 'unknown')}).`;
  }
  return error instanceof Error ? error.message : 'The request to Anthropic failed.';
}

export interface AnthropicReceiptOptions {
  readonly apiKey: string;
  readonly model: string;
  readonly file: ReceiptFile;
  /** Test seam: supply a client instead of loading the SDK. */
  readonly client?: AnthropicReceiptClient;
}

export async function readReceiptWithAnthropic(options: AnthropicReceiptOptions): Promise<ReceiptReading> {
  let sdk: typeof Anthropic | null = null;
  let client = options.client;
  let response: Anthropic.Beta.BetaMessage;
  try {
    if (client === undefined) {
      const loaded = await defaultClient(options.apiKey.trim());
      client = loaded.client;
      sdk = loaded.sdk;
    }
    response = await client.beta.messages.create(buildAnthropicReceiptRequest(options.model, options.file));
  } catch (error) {
    throw new AiProviderError(describeError(error, sdk));
  }
  if (response.stop_reason === 'refusal') throw new AiProviderError('The model declined to read this receipt.');
  if (response.stop_reason === 'max_tokens') throw new AiProviderError('The model stopped before finishing. Try again.');
  const text = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  return parseReceiptReadingText(text);
}
