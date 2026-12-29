/**
 * Changes the AI assistant may propose, and how its reply is checked.
 *
 * The model can only *propose*. Its reply may end with one fenced block
 * marked `meridian-changes` holding JSON; this module takes that block out of
 * the prose, checks every field, and resolves it against the person's own
 * data on this device into {@link AssistantProposal}s. Each one is shown as a
 * "Check before I do this" card listing every transaction it would touch;
 * nothing is written until the person confirms that card (AI_ARCHITECTURE:
 * review is the gate, so no `ai_log` is needed).
 *
 * The reply is untrusted. Anything malformed, any category that is not one of
 * the person's active categories, any reference that was not sent, or any
 * row that cannot take a single category is dropped, never repaired. A
 * category or account is never created. Changes are limited to the month
 * the data slice covers.
 */

import { monthEndDate, monthStartDate, type Month } from '../../domain/budget/month';
import { calendarDate } from '../../domain/ledger/calendar-date';
import type { Category } from '../../domain/categorization/category';
import { Money } from '../../domain/money/money';
import type { Transaction } from '../../domain/ledger/transaction';
import { isCategorizable } from '../transactions/categorization-commands';
import { NO_DESCRIPTION, shopKey, type MonthDetail } from './month-detail';

/** At most this many proposals are read from one reply. */
export const MAX_PROPOSALS = 5;
/** At most this many transactions are moved by one proposal. */
export const MAX_ROWS_PER_PROPOSAL = 50;
/** The fence the model puts its proposals in. */
export const CHANGES_FENCE = 'meridian-changes';

export interface ProposedRow {
  readonly transactionId: string;
  readonly date: string;
  readonly shop: string;
  /** The amount as recorded (signed: money out is negative). */
  readonly amount: Money;
  /** The category it has now. */
  readonly from: string;
}

export type AssistantProposal =
  | {
    readonly kind: 'recategorise';
    readonly id: string;
    readonly categoryId: string;
    readonly categoryName: string;
    readonly rows: readonly ProposedRow[];
  }
  | {
    readonly kind: 'add';
    readonly id: string;
    readonly date: string;
    /** Positive amount; `direction` says whether it is money out or in. */
    readonly amount: Money;
    readonly direction: 'out' | 'in';
    readonly shop: string;
    readonly categoryId: string;
    readonly categoryName: string;
  };

export interface ProposalContext {
  readonly detail: MonthDetail;
  readonly transactions: readonly Transaction[];
  readonly categories: readonly Category[];
  readonly month: Month;
  readonly currency: string;
}

export interface ParsedReply {
  /** The reply with the changes block taken out. */
  readonly prose: string;
  readonly proposals: readonly AssistantProposal[];
  /** How many proposed changes were dropped as invalid. */
  readonly dropped: number;
}

const FENCE = new RegExp('```' + CHANGES_FENCE + '[ \\t]*\\r?\\n([\\s\\S]*?)```', 'g');
const AMOUNT = /^\d{1,9}(?:\.\d{1,2})?$/;

let nextId = 0;
const newProposalId = (): string => `p${(nextId += 1)}`;

/** The person's active category with exactly this name (case and spacing ignored), if there is only one. */
export function categoryByName(name: unknown, categories: readonly Category[]): Category | null {
  if (typeof name !== 'string') return null;
  const key = shopKey(name);
  if (key === '') return null;
  const found = categories.filter((c) => !c.archived && shopKey(c.name) === key);
  return found.length === 1 ? found[0]! : null;
}

function categoryLabel(t: Transaction, categories: readonly Category[]): string {
  if (t.categoryId === undefined) return 'Uncategorized';
  return categories.find((c) => c.id === t.categoryId)?.name ?? 'Uncategorized';
}

function row(t: Transaction, categories: readonly Category[]): ProposedRow {
  return {
    transactionId: t.id,
    date: String(t.date),
    shop: t.memo === undefined || t.memo.trim() === '' ? NO_DESCRIPTION : t.memo.trim(),
    amount: t.amount,
    from: categoryLabel(t, categories),
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function resolveRecategorise(change: Record<string, unknown>, ctx: ProposalContext): AssistantProposal | null {
  const category = categoryByName(change.category, ctx.categories);
  if (category === null) return null;
  const from = String(monthStartDate(ctx.month));
  const to = String(monthEndDate(ctx.month));
  const byId = new Map(ctx.transactions.map((t) => [t.id, t] as const));
  let matches: Transaction[];
  if (Array.isArray(change.refs)) {
    if (change.refs.length === 0 || change.shop !== undefined) return null;
    const refs = new Map(ctx.detail.biggest.map((s) => [s.ref, s.transactionId] as const));
    matches = [];
    for (const ref of change.refs) {
      const id = typeof ref === 'string' ? refs.get(ref.trim()) : undefined;
      const t = id === undefined ? undefined : byId.get(id);
      if (t === undefined) return null;
      if (!matches.includes(t)) matches.push(t);
    }
  } else if (typeof change.shop === 'string' && shopKey(change.shop) !== '') {
    const key = shopKey(change.shop);
    matches = ctx.transactions
      .filter((t) => t.memo !== undefined && shopKey(t.memo) === key && String(t.date) >= from && String(t.date) <= to)
      .sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date > b.date ? -1 : 1));
  } else {
    return null;
  }
  const rows = matches
    .filter((t) => isCategorizable(t) && t.categoryId !== category.id)
    .slice(0, MAX_ROWS_PER_PROPOSAL)
    .map((t) => row(t, ctx.categories));
  if (rows.length === 0) return null;
  return { kind: 'recategorise', id: newProposalId(), categoryId: category.id, categoryName: category.name, rows };
}

function resolveAdd(change: Record<string, unknown>, ctx: ProposalContext): AssistantProposal | null {
  const category = categoryByName(change.category, ctx.categories);
  if (category === null) return null;
  if (typeof change.date !== 'string') return null;
  let date: string;
  try {
    date = String(calendarDate(change.date.trim()));
  } catch {
    return null;
  }
  if (typeof change.amount !== 'string' || !AMOUNT.test(change.amount.trim())) return null;
  const amount = Money.fromDecimalString(change.amount.trim(), ctx.currency);
  if (!amount.isPositive()) return null;
  const direction = change.direction === 'in' ? 'in' : change.direction === 'out' || change.direction === undefined ? 'out' : null;
  if (direction === null) return null;
  if (typeof change.shop !== 'string') return null;
  const shop = change.shop.trim().replace(/\s+/g, ' ');
  if (shop === '' || shop.length > 80) return null;
  return { kind: 'add', id: newProposalId(), date, amount, direction, shop, categoryId: category.id, categoryName: category.name };
}

/** Resolve one proposed change, or null when anything about it does not check out. */
export function resolveChange(change: unknown, ctx: ProposalContext): AssistantProposal | null {
  const r = record(change);
  if (r === null) return null;
  if (r.type === 'recategorise' || r.type === 'recategorize') return resolveRecategorise(r, ctx);
  if (r.type === 'add') return resolveAdd(r, ctx);
  return null;
}

/** Take the changes block out of a reply and check what it proposes. A reply without one is just prose. */
export function parseReply(text: string, ctx: ProposalContext | null): ParsedReply {
  const blocks: string[] = [];
  const prose = text.replace(FENCE, (_match, body: string) => {
    blocks.push(body);
    return '';
  }).trim();
  if (blocks.length === 0) return { prose, proposals: [], dropped: 0 };
  const changes: unknown[] = [];
  let dropped = 0;
  for (const body of blocks) {
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      dropped += 1;
      continue;
    }
    const list = record(json)?.changes;
    if (!Array.isArray(list)) {
      dropped += 1;
      continue;
    }
    changes.push(...list);
  }
  const proposals: AssistantProposal[] = [];
  for (const change of changes) {
    const resolved = ctx === null || proposals.length >= MAX_PROPOSALS ? null : resolveChange(change, ctx);
    if (resolved === null) dropped += 1;
    else proposals.push(resolved);
  }
  return { prose, proposals, dropped };
}
