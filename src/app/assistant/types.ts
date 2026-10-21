/**
 * Assistant types (roadmap Stage 18).
 *
 * A reply has two strictly separate parts:
 *
 *   - `text`: prose. From the built-in engine it is deterministic; from an
 *     external model it is AI-generated and labelled as such.
 *   - `facts`: authoritative figures, always computed on this device from
 *     the app's read models (never from model output), each with its source
 *     and a link to the page that owns it.
 */

import type { Money } from '../../domain/money/money';

export type AssistantIntent =
  | 'summary'
  | 'net-worth'
  | 'spending'
  | 'income'
  | 'budget'
  | 'goals'
  | 'investments'
  | 'plan'
  | 'afford'
  | 'insights'
  | 'help';

export type AssistantFactValue =
  | { readonly kind: 'money'; readonly money: Money; readonly signed?: boolean }
  | { readonly kind: 'text'; readonly text: string };

export interface AssistantFact {
  readonly id: string;
  readonly label: string;
  readonly value: AssistantFactValue;
  /** Where the figure comes from, e.g. "Overview · cleared balances". */
  readonly source: string;
  /** In-app link to the owning page or a filtered ledger. */
  readonly href?: string;
}

export interface AssistantProviderInfo {
  readonly id: string;
  readonly label: string;
  /** True when `text` was written by a language model (not authoritative). */
  readonly generated: boolean;
}

export interface AssistantReply {
  readonly intent: AssistantIntent;
  readonly text: readonly string[];
  readonly facts: readonly AssistantFact[];
  readonly suggestions: readonly string[];
  readonly provider: AssistantProviderInfo;
}

export interface AssistantMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  /** The question (user messages). */
  readonly question?: string;
  readonly reply?: AssistantReply;
  /** Set when an external provider failed; `reply` then holds the built-in answer. */
  readonly error?: string;
  /** The provider that failed, as the person knows it (for example "OpenRouter"). */
  readonly errorFrom?: string;
}
