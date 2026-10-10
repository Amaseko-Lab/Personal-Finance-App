/**
 * Read a receipt with whichever provider the person chose. Called only after
 * they have entered a key and agreed, in this session, to send to that
 * provider and model.
 */

import type { ReceiptFile, ReceiptReading } from '../receipts';
import { readReceiptWithAnthropic, type AnthropicReceiptClient } from './anthropic-receipt';
import { readReceiptWithOpenRouter, type FetchLike } from './openrouter';
import type { AiModel, AiProviderId } from './providers';

export interface ReceiptReaderDeps {
  readonly anthropicClient?: AnthropicReceiptClient;
  readonly fetch?: FetchLike;
}

export interface ReadReceiptRequest {
  readonly provider: AiProviderId;
  readonly model: AiModel;
  readonly apiKey: string;
  readonly file: ReceiptFile;
}

export function readReceipt(request: ReadReceiptRequest, deps: ReceiptReaderDeps = {}): Promise<ReceiptReading> {
  if (request.provider === 'anthropic') {
    return readReceiptWithAnthropic({
      apiKey: request.apiKey,
      model: request.model.id,
      file: request.file,
      ...(deps.anthropicClient !== undefined ? { client: deps.anthropicClient } : {}),
    });
  }
  return readReceiptWithOpenRouter({
    apiKey: request.apiKey,
    model: request.model,
    file: request.file,
    ...(deps.fetch !== undefined ? { fetch: deps.fetch } : {}),
  });
}
