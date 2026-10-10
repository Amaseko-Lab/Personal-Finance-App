import type { Transaction } from '../ledger/transaction';
import { createTransaction } from '../ledger/transaction';
import { InvalidCategorizationRuleError } from './errors';

/**
 * A deterministic categorization rule.
 *
 * A rule matches a transaction's payee/memo **text** — a literal
 * case-insensitive substring (deliberately NOT a regex: user-authored,
 * predictable, injection-free) — and assigns a category. A rule never changes
 * an amount, kind, date, memo, transfer link or split structure; it decides
 * `categoryId` on un-split income/expense transactions only (the transaction
 * domain model forbids a category on splits, transfers and opening balances,
 * and split children own their categories).
 *
 * ## Deterministic ordering
 *
 * Evaluation order is the explicit `order` field, ascending; ties break on the
 * rule id (lexicographic) so the total order is total, stable and
 * serialization-independent. {@link orderRules} is the single authority for
 * that order — preview and apply both go through it, so they can never
 * disagree.
 */
export interface CategorizationRule {
  readonly id: string;
  /** Literal, case-insensitive substring matched against payee/memo text. */
  readonly payeePattern: string;
  /** The category a matching transaction is proposed for. */
  readonly categoryId: string;
  /** Disabled rules are skipped by the evaluator but retained (no deletion churn). */
  readonly enabled: boolean;
  /** Explicit evaluation priority; lower runs first. Ties break on rule id. */
  readonly order: number;
}

export interface CreateCategorizationRuleInput {
  readonly id: string;
  readonly payeePattern: string;
  readonly categoryId: string;
  readonly enabled?: boolean;
  readonly order: number;
}

/**
 * Constructs a {@link CategorizationRule}, enforcing intra-record invariants:
 * non-empty id/pattern/categoryId and a finite integer `order`.
 */
export function createCategorizationRule(input: CreateCategorizationRuleInput): CategorizationRule {
  if (typeof input.id !== 'string' || input.id.length === 0) {
    throw new InvalidCategorizationRuleError('a categorization rule requires a non-empty id');
  }
  if (typeof input.payeePattern !== 'string' || input.payeePattern.length === 0) {
    throw new InvalidCategorizationRuleError(
      `categorization rule '${input.id}' requires a non-empty payeePattern`,
    );
  }
  if (typeof input.categoryId !== 'string' || input.categoryId.length === 0) {
    throw new InvalidCategorizationRuleError(
      `categorization rule '${input.id}' requires a non-empty categoryId`,
    );
  }
  if (typeof input.order !== 'number' || !Number.isSafeInteger(input.order)) {
    throw new InvalidCategorizationRuleError(
      `categorization rule '${input.id}' order must be a safe integer`,
    );
  }
  const enabled = input.enabled ?? true;
  if (typeof enabled !== 'boolean') {
    throw new InvalidCategorizationRuleError(
      `categorization rule '${input.id}' enabled flag must be a boolean`,
    );
  }
  return {
    id: input.id,
    payeePattern: input.payeePattern,
    categoryId: input.categoryId,
    enabled,
    order: input.order,
  };
}

/**
 * The one authoritative ordering. Rules sort by `order` ascending, then id
 * ascending. Returns a new array; the input is not mutated.
 */
export function orderRules(rules: readonly CategorizationRule[]): readonly CategorizationRule[] {
  return [...rules].sort((a, b) => (a.order - b.order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Does `rule` match the transaction's rule text (memo, lower-cased literal
 * substring)? Only un-split income/expense transactions are rule-eligible —
 * the same records the transaction model allows to carry a `categoryId`.
 */
export function ruleMatches(rule: CategorizationRule, transaction: Transaction): boolean {
  if (!rule.enabled) return false;
  if (transaction.splits.length > 0) return false;
  if (transaction.kind !== 'income' && transaction.kind !== 'expense') return false;
  if (transaction.memo === undefined) return false;
  return transaction.memo.toLowerCase().includes(rule.payeePattern.toLowerCase());
}

/**
 * The winning rule for payee text that is not a saved transaction yet (the
 * merchant read from a scanned receipt), under the same order and the same
 * literal, case-insensitive match as {@link matchTransaction}.
 */
export function matchPayeeText(
  orderedRules: readonly CategorizationRule[],
  text: string,
): CategorizationRule | undefined {
  const lower = text.toLowerCase();
  return orderedRules.find((rule) => rule.enabled && lower.includes(rule.payeePattern.toLowerCase()));
}

/**
 * The winning rule for `transaction` under the authoritative order — the
 * *first* matching enabled rule (lower `order` first, id as tie-break).
 * Returns `undefined` when nothing matches.
 */
export function matchTransaction(
  orderedRules: readonly CategorizationRule[],
  transaction: Transaction,
): CategorizationRule | undefined {
  return orderedRules.find((rule) => ruleMatches(rule, transaction));
}

/** A proposed categorization for one transaction, produced by the evaluator. */
export interface CategorizationProposal {
  readonly transactionId: string;
  readonly categoryId: string;
  readonly ruleId: string;
  /** The transaction's current category, when it already had one. */
  readonly previousCategoryId?: string;
}

/**
 * Preview the impact of a rule set against a set of transactions: which
 * transactions would get a *different* category than they currently have.
 * This is exactly the set {@link applyProposals} will mutate — both read the
 * same evaluator (`orderRules` + `matchTransaction`), so preview and apply can
 * never disagree.
 *
 * A transaction whose current category already equals the matched rule's
 * category produces no proposal (idempotence: reapplying the same rule set to
 * already-conformed data is a no-op).
 */
export function previewRuleImpact(
  rules: readonly CategorizationRule[],
  transactions: readonly Transaction[],
): readonly CategorizationProposal[] {
  const ordered = orderRules(rules);
  const proposals: CategorizationProposal[] = [];
  for (const t of transactions) {
    const rule = matchTransaction(ordered, t);
    if (rule === undefined) continue;
    if (t.categoryId === rule.categoryId) continue;
    proposals.push({
      transactionId: t.id,
      categoryId: rule.categoryId,
      ruleId: rule.id,
      ...(t.categoryId !== undefined ? { previousCategoryId: t.categoryId } : {}),
    });
  }
  return proposals;
}

/**
 * Apply proposals produced by {@link previewRuleImpact} (or any caller-supplied
 * proposal list) to a set of transactions. **Only** the `categoryId` changes;
 * amount, kind, date, status, memo, transferId and splits are reconstructed
 * bit-for-bit through `createTransaction`, which itself rejects any forbidden
 * combination. Transactions not targeted pass through unchanged; the input is
 * never mutated.
 *
 * Proposals for unknown transactions are ignored (the caller may pass a wider
 * list than this batch); duplicate proposals for one transaction throw.
 */
export function applyProposals(
  transactions: readonly Transaction[],
  proposals: readonly CategorizationProposal[],
): readonly Transaction[] {
  const byId = new Map<string, CategorizationProposal>();
  for (const p of proposals) {
    if (byId.has(p.transactionId)) {
      throw new InvalidCategorizationRuleError(
        `duplicate categorization proposal for transaction '${p.transactionId}'`,
      );
    }
    byId.set(p.transactionId, p);
  }
  return transactions.map((t) => {
    const proposal = byId.get(t.id);
    if (proposal === undefined) return t;
    try {
      return createTransaction({
        id: t.id,
        accountId: t.accountId,
        date: t.date,
        amount: t.amount,
        status: t.status,
        kind: t.kind,
        splits: t.splits,
        categoryId: proposal.categoryId,
        ...(t.transferId !== undefined ? { transferId: t.transferId } : {}),
        ...(t.memo !== undefined ? { memo: t.memo } : {}),
      });
    } catch (err) {
      throw new InvalidCategorizationRuleError(
        `proposal for transaction '${t.id}' violates the transaction model: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  });
}
