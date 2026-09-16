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
  await store.transaction(async () => {
    await store.transactions.update(next);
    await store.categorizationProvenance.upsert(provenance);
  });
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
  await store.transaction(async () => {
    for (const proposal of proposals) {
      const next = nextTransactions.find((t) => t.id === proposal.transactionId);
      if (next === undefined) continue;
      const existing = await store.categorizationProvenance.get(proposal.transactionId);
      await store.transactions.update(next);
      await store.categorizationProvenance.upsert(
        provenanceForRuleApplication({ proposal, ...(existing !== undefined ? { existing } : {}) }),
      );
    }
  });
  return { proposals };
}
