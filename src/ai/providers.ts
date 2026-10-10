/**
 * AI providers a person can connect with their own API key.
 *
 * Shared by every feature that sends something to a cloud model (receipt
 * scanning first; the assistant moves onto it later). Nothing here is sent
 * anywhere: it describes the providers, their models and who sees the data.
 */

export type AiProviderId = 'anthropic' | 'openrouter';

export const AI_PROVIDER_IDS: readonly AiProviderId[] = ['anthropic', 'openrouter'];

export interface AiProviderInfo {
  readonly id: AiProviderId;
  readonly label: string;
  /** Where the person creates a key. */
  readonly keyUrl: string;
  /** Who receives what is sent, for the consent text. */
  readonly recipients: string;
}

export const AI_PROVIDERS: Readonly<Record<AiProviderId, AiProviderInfo>> = {
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    recipients: 'Anthropic, the company that makes the model.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    keyUrl: 'https://openrouter.ai/settings/keys',
    recipients: 'OpenRouter, which passes it on to the company that runs the chosen model. Two companies see it.',
  },
};

export function isAiProviderId(value: unknown): value is AiProviderId {
  return value === 'anthropic' || value === 'openrouter';
}

/** A model the person can pick for reading receipts. */
export interface AiModel {
  readonly id: string;
  readonly label: string;
  /** Reads a PDF itself (no separate conversion service). */
  readonly readsPdf: boolean;
  /** Accepts a JSON schema for its reply. */
  readonly structuredOutput: boolean;
}

/** Anthropic's current models; all read images and PDFs and accept a schema. */
export const ANTHROPIC_MODELS: readonly AiModel[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', readsPdf: true, structuredOutput: true },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', readsPdf: true, structuredOutput: true },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', readsPdf: true, structuredOutput: true },
];

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

export class AiProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiProviderError';
  }
}
