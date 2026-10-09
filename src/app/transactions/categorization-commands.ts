import {
  applyProposals,
  previewRuleImpact,
  type CategorizationProposal,
} from '../../domain/categorization/rule';
import {
  provenanceForManualDecision,
  provenanceForRuleApplication,
} from '../../domain/categorization/provenance';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Store } from '../../store';

export async function categorizeTransaction(
  store: Store,
  transaction: Transaction,
  categoryId: string,
): Promise<void> {
  if (transaction.splits.length > 0 || transaction.kind === 'transfer' || transaction.kind === 'openingBalance') {
    throw new Error('Only unsplit income and expense transactions can be categorized here.');
  }
  const next = { ...transaction, categoryId };
  const existing = await store.categorizationProvenance.get(transaction.id);
  const provenance = provenanceForManualDecision({
    transactionId: transaction.id,
    categoryId,
    ...(existing !== undefined ? { existing } : {}),
  });
  await store.transaction(async (tx) => {
    await tx.transactions.update(next);
    await tx.categorizationProvenance.upsert(provenance);
  });
}

/** True for a row a single category can be written to: unsplit income or expense. */
export function isCategorizable(transaction: Transaction): boolean {
  return (
    transaction.splits.length === 0 &&
    transaction.transferId === undefined &&
    (transaction.kind === 'income' || transaction.kind === 'expense')
  );
}

/** A bulk selection sorted into what can be categorized and what is skipped (and why). */
export interface CategorizePlan {
  readonly ids: readonly string[];
  /** Whole transfers (either leg selects the pair) — never categorized. */
  readonly transfers: number;
  readonly splits: number;
  readonly openingBalances: number;
}

export function planBulkCategorize(transactions: readonly Transaction[]): CategorizePlan {
  const ids: string[] = [];
  const transferIds = new Set<string>();
  let splits = 0;
  let openingBalances = 0;
  for (const t of transactions) {
    if (t.transferId !== undefined) transferIds.add(t.transferId);
    else if (t.splits.length > 0) splits += 1;
    else if (t.kind === 'openingBalance') openingBalances += 1;
    else if (isCategorizable(t)) ids.push(t.id);
  }
  return { ids, transfers: transferIds.size, splits, openingBalances };
}

/**
 * Give many rows one category in a single write (bulk "Categorize").
 *
 * Every row is re-read from what is stored inside the write and must still be
 * unsplit income or expense; the category must exist and not be archived. Any
 * failure rolls back the whole batch — never "7 of 12 changed". Each row gets a
 * manual-decision provenance record, exactly as a single edit would.
 */
export async function categorizeTransactions(
  store: Store,
  ids: readonly string[],
  categoryId: string,
): Promise<number> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return 0;
  await store.transaction(async (tx) => {
    const category = await tx.categories.get(categoryId);
    if (category === undefined) throw new Error('That category no longer exists. Pick another one.');
    if (category.archived) throw new Error(`“${category.name}” is archived. Pick an active category.`);
    for (const id of unique) {
      const stored = await tx.transactions.get(id);
      if (stored === undefined) {
        throw new Error('One of the selected records was deleted elsewhere. Nothing was changed; reload and try again.');
      }
      if (!isCategorizable(stored)) {
        throw new Error('One of the selected records can no longer take a single category. Nothing was changed.');
      }
      const existing = await tx.categorizationProvenance.get(id);
      await tx.transactions.update({ ...stored, categoryId });
      await tx.categorizationProvenance.upsert(
        provenanceForManualDecision({
          transactionId: id,
          categoryId,
          ...(existing !== undefined ? { existing } : {}),
        }),
      );
    }
  });
  return unique.length;
}

export interface RuleApplicationResult {
  readonly proposals: readonly CategorizationProposal[];
}

export async function applyCategorizationRules(
  store: Store,
  rules: readonly import('../../domain/categorization/rule').CategorizationRule[],
  transactions: readonly Transaction[],
): Promise<RuleApplicationResult> {
  const proposals = previewRuleImpact(rules, transactions);
  const nextTransactions = applyProposals(transactions, proposals);
  await store.transaction(async (tx) => {
    for (const proposal of proposals) {
      const next = nextTransactions.find((t) => t.id === proposal.transactionId);
      if (next === undefined) continue;
      const existing = await tx.categorizationProvenance.get(proposal.transactionId);
      await tx.transactions.update(next);
      await tx.categorizationProvenance.upsert(
        provenanceForRuleApplication({ proposal, ...(existing !== undefined ? { existing } : {}) }),
      );
    }
  });
  return { proposals };
}
