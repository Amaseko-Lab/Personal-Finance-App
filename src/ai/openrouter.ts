/**
 * OpenRouter: one key for many companies' models, called from the browser
 * with the person's own key (OpenRouter allows cross-origin requests).
 *
 * The model list is public and fetched without the key; only models that read
 * images are offered. A PDF goes only to a model that reads PDFs itself: the
 * request pins OpenRouter's `native` file engine, so OpenRouter never runs the
 * PDF through a separate (possibly paid) conversion service.
 */

import { RECEIPT_INSTRUCTIONS, RECEIPT_JSON_SCHEMA, RECEIPT_PDF_REQUEST_FILE_NAME, parseReceiptReadingText, type ReceiptFile, type ReceiptReading } from '../receipts';
import { AiProviderError, type AiModel } from './providers';

export const OPENROUTER_API = 'https://openrouter.ai/api/v1';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** Turn OpenRouter's (untrusted) model list into the models that read images. */
export function parseOpenRouterModels(json: unknown): AiModel[] {
  const data = json !== null && typeof json === 'object' ? (json as { data?: unknown }).data : undefined;
  if (!Array.isArray(data)) throw new AiProviderError('OpenRouter returned a model list in an unexpected form.');
  const models: AiModel[] = [];
  for (const entry of data) {
    if (entry === null || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.id !== 'string' || record.id === '' || record.id.length > 200) continue;
    const architecture = record.architecture !== null && typeof record.architecture === 'object' ? (record.architecture as Record<string, unknown>) : {};
    const inputs = stringList(architecture.input_modalities);
    if (!inputs.includes('image')) continue;
    const parameters = stringList(record.supported_parameters);
    models.push({
      id: record.id,
      label: typeof record.name === 'string' && record.name.trim() !== '' ? record.name.trim().slice(0, 120) : record.id,
      readsPdf: inputs.includes('file'),
      structuredOutput: parameters.includes('structured_outputs') || parameters.includes('response_format'),
    });
  }
  return models.sort((a, b) => a.label.localeCompare(b.label));
}

/** Fetch the models that read images. Sends no key and no personal data. */
export async function listOpenRouterVisionModels(fetchImpl: FetchLike = (input, init) => fetch(input, init)): Promise<AiModel[]> {
  let response: Response;
  try {
    response = await fetchImpl(`${OPENROUTER_API}/models?input_modalities=image`);
  } catch {
    throw new AiProviderError('Could not reach OpenRouter. Check your connection.');
  }
  if (!response.ok) throw new AiProviderError(`OpenRouter returned an error (${response.status}) for the model list.`);
  return parseOpenRouterModels(await response.json());
}

/** The exact request body sent to OpenRouter's chat completions endpoint. */
export function buildOpenRouterReceiptRequest(model: AiModel, file: ReceiptFile): Record<string, unknown> {
  const filePart = file.kind === 'pdf'
    ? { type: 'file', file: { filename: RECEIPT_PDF_REQUEST_FILE_NAME, file_data: `data:application/pdf;base64,${file.base64}` } }
    : { type: 'image_url', image_url: { url: `data:${file.mediaType};base64,${file.base64}` } };
  return {
    model: model.id,
    max_tokens: 8000,
    messages: [{ role: 'user', content: [{ type: 'text', text: RECEIPT_INSTRUCTIONS }, filePart] }],
    ...(model.structuredOutput
      ? { response_format: { type: 'json_schema', json_schema: { name: 'receipt', strict: true, schema: RECEIPT_JSON_SCHEMA } } }
      : {}),
    ...(file.kind === 'pdf' ? { plugins: [{ id: 'file-parser', pdf: { engine: 'native' } }] } : {}),
  };
}

/** What a failed OpenRouter response means for the person, shared by every OpenRouter call. */
export function openRouterStatusMessage(status: number): string {
  if (status === 401) return 'OpenRouter rejected the API key. Check it in Settings and try again.';
  if (status === 402) return 'OpenRouter says this account has no credit left for that model.';
  if (status === 403) return 'OpenRouter refused this request for that model.';
  if (status === 404) return 'That model is no longer available on OpenRouter. Choose another in Settings.';
  if (status === 408 || status === 429) return 'OpenRouter is busy or rate limiting this key. Wait a moment and try again.';
  return `OpenRouter returned an error (${status}).`;
}

function replyText(json: unknown): string {
  const record = json !== null && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  if (record.error !== undefined) throw new AiProviderError('OpenRouter could not complete the request. Try again or choose another model.');
  const choice = Array.isArray(record.choices) ? (record.choices[0] as Record<string, unknown> | undefined) : undefined;
  if (choice?.finish_reason === 'length') throw new AiProviderError('The model stopped before finishing. Try again.');
  const message = choice?.message !== null && typeof choice?.message === 'object' ? (choice.message as Record<string, unknown>) : {};
  if (typeof message.content === 'string') return message.content;
  // Some providers return content as an array of text parts.
  if (Array.isArray(message.content)) {
    return message.content.map((part) => (part !== null && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).join('');
  }
  throw new AiProviderError('The model returned an empty answer.');
}

export interface OpenRouterReceiptOptions {
  readonly apiKey: string;
  readonly model: AiModel;
  readonly file: ReceiptFile;
  readonly fetch?: FetchLike;
}

export async function readReceiptWithOpenRouter(options: OpenRouterReceiptOptions): Promise<ReceiptReading> {
  if (options.file.kind === 'pdf' && !options.model.readsPdf) {
    throw new AiProviderError(`${options.model.label} cannot read PDFs itself. Choose a model marked "reads PDFs" in Settings, or scan a photo instead.`);
  }
  const fetchImpl = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  let response: Response;
  try {
    response = await fetchImpl(`${OPENROUTER_API}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${options.apiKey.trim()}`, 'Content-Type': 'application/json', 'X-Title': 'Meridian' },
      body: JSON.stringify(buildOpenRouterReceiptRequest(options.model, options.file)),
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
  return parseReceiptReadingText(replyText(json));
}
