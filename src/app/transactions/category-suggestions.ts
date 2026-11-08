/**
 * AI category suggestions for ledger rows (issue 133).
 *
 * What is sent is the minimal slice: each row's description (its memo, which
 * is the payee text), whether money came in or went out, and the names of the
 * active categories. No amounts, dates, balances, account names or ids. Rows
 * are numbered 1..n, so the reply can name a row without any id leaving the
 * device.
 *
 * The reply is untrusted: it is read strictly and anything that does not name
 * a sent row and an existing active category is dropped, never repaired. A
 * suggestion is only a proposal; the person accepts each one before it is
 * saved (as a manual edit), so no `ai_log` is kept (AI_ARCHITECTURE.md).
 */

import { AiProviderError, chat, type AiModel, type AiProviderId, type ChatDeps, type ChatInput } from '../../ai';
import type { Category } from '../../domain/categorization/category';
import type { Transaction } from '../../domain/ledger/transaction';
import { isCategorizable } from './categorization-commands';

/** At most this many rows go in one request, so the reply fits the model's answer length. */
export const MAX_SUGGESTION_ROWS = 100;

export const SUGGESTION_INSTRUCTIONS = [
  'You suggest a category for each bank transaction in the data.',
  'Each transaction has a number "n", its description "text" and "direction": "in" is money received, "out" is money spent.',
  'Use only category names from the "categories" list, spelled exactly as given. Never invent a category. If none fits, use null.',
  'Reply with JSON only, no other text, in this form: {"suggestions":[{"n":1,"category":"Groceries"}]}',
].join('\n');

const QUESTION = 'Suggest a category for each transaction.';

export interface SuggestionRequest {
  /** The rows that are sent, in order: row `n` is `rows[n - 1]`. */
  readonly rows: readonly Transaction[];
  /** Entries left out: transfers (once per pair), splits, opening balances and rows with no description. */
  readonly skipped: number;
  /** Rows left out only because of {@link MAX_SUGGESTION_ROWS}. */
  readonly overLimit: number;
  /** Exactly what goes to the provider. */
  readonly input: ChatInput;
}

function activeCategories(categories: readonly Category[]): readonly Category[] {
  return categories.filter((c) => !c.archived);
}

/** Pick the rows a suggestion can apply to and build the exact data sent. */
export function buildSuggestionRequest(candidates: readonly Transaction[], categories: readonly Category[]): SuggestionRequest {
  const usable = candidates.filter((t) => isCategorizable(t) && (t.memo ?? '').trim() !== '');
  const rows = usable.slice(0, MAX_SUGGESTION_ROWS);
  const data = {
    categories: activeCategories(categories).map((c) => c.name),
    transactions: rows.map((t, index) => ({ n: index + 1, text: (t.memo ?? '').trim(), direction: t.amount.isNegative() ? 'out' : 'in' })),
  };
  return {
    rows,
    // A transfer's two legs count once, as in the selection count.
    skipped: new Set(candidates.filter((t) => !usable.includes(t)).map((t) => t.transferId ?? t.id)).size,
    overLimit: usable.length - rows.length,
    input: { instructions: SUGGESTION_INSTRUCTIONS, context: JSON.stringify(data, null, 2), messages: [{ role: 'user', content: QUESTION }] },
  };
}

const UNREADABLE = 'The suggestions could not be read. Try again, or choose another model in Settings.';

/**
 * Read the provider's reply into row number → category id. Entries naming an
 * unknown row or category, a second entry for a row, and null answers are
 * dropped. A name shared by two active categories is ambiguous and dropped.
 */
export function parseSuggestions(reply: string, rowCount: number, categories: readonly Category[]): Map<number, string> {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  let json: unknown;
  try {
    json = start < 0 || end < start ? null : JSON.parse(reply.slice(start, end + 1));
  } catch {
    json = null;
  }
  const list = json !== null && typeof json === 'object' ? (json as { suggestions?: unknown }).suggestions : undefined;
  if (!Array.isArray(list)) throw new AiProviderError(UNREADABLE);

  const byName = new Map<string, string | null>();
  for (const c of activeCategories(categories)) {
    const key = c.name.trim().toLowerCase();
    byName.set(key, byName.has(key) ? null : c.id);
  }
  const result = new Map<number, string>();
  const seen = new Set<number>();
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') continue;
    const { n, category } = entry as { n?: unknown; category?: unknown };
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > rowCount || seen.has(n)) continue;
    seen.add(n);
    if (typeof category !== 'string') continue;
    const id = byName.get(category.trim().toLowerCase());
    if (id !== undefined && id !== null) result.set(n, id);
  }
  return result;
}

export interface SuggestCategoriesRequest {
  readonly provider: AiProviderId;
  readonly model: AiModel;
  readonly apiKey: string;
  readonly request: SuggestionRequest;
  readonly categories: readonly Category[];
}

/** Ask the chosen provider; resolves to transaction id → suggested category id. */
export async function suggestCategories(
  { provider, model, apiKey, request, categories }: SuggestCategoriesRequest,
  deps: ChatDeps = {},
): Promise<Map<string, string>> {
  const reply = await chat({ provider, model, apiKey, input: request.input }, deps);
  const byRow = parseSuggestions(reply, request.rows.length, categories);
  return new Map([...byRow].map(([n, categoryId]) => [request.rows[n - 1]!.id, categoryId]));
}
