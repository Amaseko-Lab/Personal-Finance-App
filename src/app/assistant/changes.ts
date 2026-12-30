/**
 * Saving (and undoing) a change the assistant proposed, once the person has
 * confirmed it on its "Check before I do this" card.
 *
 * Every write goes through the same rules as a manual edit: a moved
 * transaction gets a manual-decision provenance record (the person chose the
 * category by confirming it), and an added transaction is saved exactly as
 * the Add screen would save it. Each change is one database write, so it
 * either happens in full or not at all.
 *
 * Undo puts things back only while they are still as the assistant left
 * them: if a row was edited or deleted since, nothing is undone and the
 * person is told why.
 */

import { provenanceForManualDecision, type CategorizationProvenance } from '../../domain/categorization/provenance';
import type { Transaction } from '../../domain/ledger/transaction';
import type { Store } from '../../store';
import { isCategorizable } from '../transactions/categorization-commands';
import { removeTransaction, saveTransaction } from '../transactions/commands';
import type { AssistantProposal } from './proposals';

/** What a confirmed move replaced, row by row, so it can be undone. */
export interface MoveSnapshot {
  readonly categoryId: string;
  readonly rows: readonly { readonly before: Transaction; readonly provenance: CategorizationProvenance | undefined }[];
}

/** Move the chosen rows to one category in a single write. Throws (and changes nothing) if any row changed meanwhile. */
export async function moveToCategory(store: Store, ids: readonly string[], categoryId: string): Promise<MoveSnapshot> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) throw new Error('Pick at least one transaction to move.');
  const rows: { before: Transaction; provenance: CategorizationProvenance | undefined }[] = [];
  await store.transaction(async (tx) => {
    const category = await tx.categories.get(categoryId);
    if (category === undefined) throw new Error('That category no longer exists. Nothing was changed.');
    if (category.archived) throw new Error(`“${category.name}” is archived. Nothing was changed.`);
    for (const id of unique) {
      const stored = await tx.transactions.get(id);
      if (stored === undefined) throw new Error('One of these transactions was deleted. Nothing was changed.');
      if (!isCategorizable(stored)) throw new Error('One of these transactions can no longer take a single category. Nothing was changed.');
      const existing = await tx.categorizationProvenance.get(id);
      rows.push({ before: stored, provenance: existing });
      await tx.transactions.update({ ...stored, categoryId });
      await tx.categorizationProvenance.upsert(provenanceForManualDecision({ transactionId: id, categoryId, ...(existing !== undefined ? { existing } : {}) }));
    }
  });
  return { categoryId, rows };
}

/** Put moved rows back as they were. Throws (and changes nothing) if any was edited or deleted since. */
export async function undoMove(store: Store, snapshot: MoveSnapshot): Promise<void> {
  await store.transaction(async (tx) => {
    for (const { before, provenance } of snapshot.rows) {
      const stored = await tx.transactions.get(before.id);
      if (stored === undefined || stored.categoryId !== snapshot.categoryId || stored.date !== before.date || !stored.amount.equals(before.amount) || stored.memo !== before.memo) {
        throw new Error('One of these transactions was changed since, so nothing was undone.');
      }
      const { categoryId: _moved, ...rest } = stored;
      await tx.transactions.update(before.categoryId === undefined ? rest : { ...rest, categoryId: before.categoryId });
      if (provenance === undefined) await tx.categorizationProvenance.delete(before.id);
      else await tx.categorizationProvenance.upsert(provenance);
    }
  });
}

/** Save a proposed new transaction in the chosen account, as the Add screen does. */
export async function addProposed(store: Store, proposal: Extract<AssistantProposal, { kind: 'add' }>, accountId: string): Promise<Transaction> {
  const account = await store.accounts.get(accountId);
  if (account === undefined || account.archived === true) throw new Error('Pick an account to add it to.');
  if (account.currency !== proposal.amount.currency) throw new Error(`That account is in ${account.currency}. Pick a ${proposal.amount.currency} account.`);
  return saveTransaction(store, null, {
    accountId,
    date: proposal.date,
    amount: proposal.direction === 'out' ? proposal.amount.negated() : proposal.amount,
    kind: proposal.direction === 'out' ? 'expense' : 'income',
    status: 'cleared',
    categoryId: proposal.categoryId,
    memo: proposal.shop,
  });
}

/** Remove a transaction the assistant added, unless it was edited since. */
export async function undoAdd(store: Store, added: Transaction): Promise<void> {
  const stored = await store.transactions.get(added.id);
  if (stored === undefined) return;
  if (stored.categoryId !== added.categoryId || stored.date !== added.date || !stored.amount.equals(added.amount) || stored.memo !== added.memo || stored.accountId !== added.accountId) {
    throw new Error('That transaction was changed since, so it was not removed.');
  }
  await removeTransaction(store, added.id);
}
