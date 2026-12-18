/**
 * Receipt scanning commands: everything a scanned receipt does to the ledger.
 *
 * The AI model only pre-fills a form; these commands run after the person has
 * reviewed it. The category is suggested by their own categorization rules on
 * this device (never by the model), and the categorization provenance records
 * which rule set it, or that the person chose it.
 */

import { matchPayeeText, orderRules } from '../../domain/categorization/rule';
import { provenanceForManualDecision, provenanceForRuleApplication } from '../../domain/categorization/provenance';
import type { Transaction } from '../../domain/ledger/transaction';
import { fillMissingDetails, findReceiptDuplicates, type ReceiptDetails, type ReceiptMatchTarget } from '../../receipts';
import { RecordNotFoundError } from '../../persistence/errors';
import type { Store } from '../../store';
import type { TransactionStore } from '../../store/store';
import { draftToTransaction, newTransactionId, type TransactionDraft } from './commands';

/** A category proposed by one of the person's rules for the receipt's merchant. */
export interface CategorySuggestion {
  readonly categoryId: string;
  readonly ruleId: string;
  /** The rule's payee pattern, to tell the person which rule suggested it. */
  readonly rulePattern: string;
}

export async function suggestReceiptCategory(store: Store, merchant: string | undefined): Promise<CategorySuggestion | undefined> {
  if (merchant === undefined || merchant.trim() === '') return undefined;
  const [rules, categories] = await Promise.all([store.categorizationRules.list(), store.categories.list()]);
  const rule = matchPayeeText(orderRules(rules), merchant);
  if (rule === undefined) return undefined;
  const category = categories.find((c) => c.id === rule.categoryId);
  if (category === undefined || category.archived) return undefined;
  return { categoryId: rule.categoryId, ruleId: rule.id, rulePattern: rule.payeePattern };
}

/** Transactions that may already record this receipt's purchase. */
export async function findReceiptDuplicatesInStore(store: Store, target: ReceiptMatchTarget): Promise<Transaction[]> {
  return findReceiptDuplicates(await store.transactions.list(), target);
}

async function recordCategory(
  tx: TransactionStore,
  transaction: Transaction,
  suggestion: CategorySuggestion | undefined,
): Promise<void> {
  const categoryId = transaction.categoryId;
  if (categoryId === undefined) return;
  const existing = await tx.categorizationProvenance.get(transaction.id);
  const provenance = suggestion !== undefined && suggestion.categoryId === categoryId
    ? provenanceForRuleApplication({ proposal: { transactionId: transaction.id, categoryId, ruleId: suggestion.ruleId }, ...(existing !== undefined ? { existing } : {}) })
    : provenanceForManualDecision({ transactionId: transaction.id, categoryId, ...(existing !== undefined ? { existing } : {}) });
  await tx.categorizationProvenance.upsert(provenance);
}

/** Save the reviewed receipt as a new transaction, with its category provenance and any note. */
export async function saveReceiptTransaction(
  store: Store,
  draft: TransactionDraft,
  suggestion?: CategorySuggestion,
  note?: string,
): Promise<Transaction> {
  const transaction = draftToTransaction(newTransactionId(), draft);
  const trimmed = note?.trim() ?? '';
  await store.transaction(async (tx) => {
    await tx.transactions.create(transaction);
    await recordCategory(tx, transaction, suggestion);
    if (trimmed !== '') await tx.transactionAttachments.save(transaction.id, { note: trimmed, receipt: null });
  });
  return transaction;
}

/**
 * Copy the receipt's memo and category into an existing transaction's empty
 * fields. Returns the updated transaction, or `undefined` when it had nothing
 * empty to fill.
 */
export async function fillMissingFromReceipt(
  store: Store,
  transactionId: string,
  details: ReceiptDetails,
  suggestion?: CategorySuggestion,
): Promise<Transaction | undefined> {
  const existing = await store.transactions.get(transactionId);
  if (existing === undefined) throw new RecordNotFoundError('transaction', transactionId);
  const filled = fillMissingDetails(existing, details);
  if (filled === undefined) return undefined;
  await store.transaction(async (tx) => {
    await tx.transactions.update(filled);
    if (filled.categoryId !== existing.categoryId) await recordCategory(tx, filled, suggestion);
  });
  return filled;
}
