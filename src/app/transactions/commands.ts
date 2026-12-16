/**
 * Transaction write path — the application's commands over the Store.
 *
 * Every mutation goes through here so four rules hold in one place:
 *
 *  1. **Domain validation is authoritative.** Records are built with the
 *     domain factories (`createTransaction`), never assembled as object
 *     literals. A bad amount, date, kind, or split reconciliation throws before
 *     anything is written.
 *  2. **Transfers keep their pair semantics.** A transfer is created, edited
 *     and deleted through the *transfer* operations only. The repository
 *     deliberately rejects a single-leg update/delete, so a transfer can never
 *     be silently corrupted into an ordinary transaction.
 *  3. **Guards are checked against what is stored, not what is passed.** The
 *     repository can only inspect the object it is handed; a caller that
 *     rebuilt a leg as an ordinary transaction would slip past it. The stored
 *     record is therefore re-read here before a mutating write.
 *  4. **No money math in the UI.** Amounts arrive as already-exact `Money`
 *     values parsed at the input boundary.
 */

import { createTransaction, type Transaction, type TransactionKind, type TransactionStatus } from '../../domain/ledger/transaction';
import { provenanceForManualDecision } from '../../domain/categorization/provenance';
import { Money } from '../../domain/money/money';
import { RecordNotFoundError, RestoreConflictError, TransferIntegrityError } from '../../persistence/errors';
import type { DeletionSelection, DeletionSnapshot, Store } from '../../store';
import type { ReceiptPhoto } from '../../domain/ledger/attachment';

/**
 * The note and receipt photo entered with a transaction. A field left
 * `undefined` keeps what is stored; `null` (or a blank note) clears it.
 */
export interface AttachmentDraft {
  readonly note?: string | null;
  readonly receipt?: ReceiptPhoto | null;
}

/** A non-transfer transaction as entered in the form. */
export interface TransactionDraft {
  readonly accountId: string;
  /** `YYYY-MM-DD`. */
  readonly date: string;
  /** Exact signed amount; sign follows the kind (income +, expense −). */
  readonly amount: Money;
  readonly kind: TransactionKind;
  readonly status: TransactionStatus;
  readonly categoryId?: string;
  readonly splits?: readonly import('../../domain/ledger/transaction').TransactionSplit[];
  readonly memo?: string;
  /** The note and receipt photo; omitted means "leave them as they are". */
  readonly attachment?: AttachmentDraft;
}

/** A transfer as entered in the form: one amount, two accounts. */
export interface TransferDraft {
  readonly fromAccountId: string;
  readonly toAccountId: string;
  readonly date: string;
  /** Non-negative magnitude; the command applies the signs. */
  readonly amount: Money;
  readonly status: TransactionStatus;
  readonly memo?: string;
}

/** Generate a stable, collision-resistant id. */
export function newTransactionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Deterministic-enough fallback for non-secure contexts / older runtimes.
  return `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Generate a shared id linking the two legs of a transfer. */
export function newTransferId(): string {
  return `tr-${newTransactionId()}`;
}

export function draftToTransaction(id: string, draft: TransactionDraft): Transaction {
  return createTransaction({
    id,
    accountId: draft.accountId,
    date: draft.date,
    amount: draft.amount,
    kind: draft.kind,
    status: draft.status,
    ...(draft.splits !== undefined ? { splits: draft.splits } : {}),
    ...(draft.categoryId !== undefined && draft.categoryId !== ''
      ? { categoryId: draft.categoryId }
      : {}),
    ...(draft.memo !== undefined && draft.memo !== '' ? { memo: draft.memo } : {}),
  });
}

/**
 * Build both legs of a transfer from one entered amount.
 *
 * The source leg is negated and the target leg keeps the magnitude, so the two
 * always sum to exactly zero — the invariant the repository re-validates before
 * writing the pair atomically. Both legs share `date`, `status`, `memo` and the
 * given `transferId`; the caller supplies the ids so an edit can preserve the
 * identity of each leg.
 */
function transferPair(
  draft: TransferDraft,
  transferId: string,
  sourceId: string,
  targetId: string,
): readonly [Transaction, Transaction] {
  const magnitude = draft.amount.abs();
  const shared = {
    date: draft.date,
    kind: 'transfer' as const,
    status: draft.status,
    transferId,
    ...(draft.memo !== undefined && draft.memo !== '' ? { memo: draft.memo } : {}),
  };
  const out = createTransaction({
    id: sourceId,
    accountId: draft.fromAccountId,
    amount: magnitude.negated(),
    ...shared,
  });
  const into = createTransaction({
    id: targetId,
    accountId: draft.toAccountId,
    amount: magnitude,
    ...shared,
  });
  return [out, into];
}

/** The two legs of a new transfer, with freshly generated ids. */
export function transferLegs(
  draft: TransferDraft,
  transferId: string = newTransferId(),
): readonly [Transaction, Transaction] {
  return transferPair(draft, transferId, newTransactionId(), newTransactionId());
}

/** Create a non-transfer transaction. */
export async function addTransaction(store: Store, draft: TransactionDraft): Promise<Transaction> {
  const transaction = draftToTransaction(newTransactionId(), draft);
  await store.transactions.create(transaction);
  return transaction;
}

/**
 * Replace an existing non-transfer transaction, preserving its id.
 *
 * The **stored** record is checked for a `transferId` before anything is
 * written. The repository's own guard only inspects the object it is handed, so
 * a caller that rebuilt a leg as an ordinary transaction would slip past it and
 * null out `transfer_id` — silently converting one half of a transfer into an
 * unrelated expense. That check therefore has to happen here, against what is
 * actually persisted.
 */
export async function editTransaction(
  store: Store,
  id: string,
  draft: TransactionDraft,
): Promise<Transaction> {
  const existing = await store.transactions.get(id);
  if (existing === undefined) throw new RecordNotFoundError('transaction', id);
  if (existing.transferId !== undefined) {
    throw new TransferIntegrityError(
      `transaction '${id}' is a transfer leg; use editTransfer() so both legs stay consistent`,
    );
  }
  const transaction = draftToTransaction(id, draft);
  await store.transactions.update(transaction);
  return transaction;
}

/**
 * Create (`editingId` null) or replace a non-transfer transaction together with
 * its categorization provenance, in ONE write.
 *
 * The form's save used to be two store calls: the transaction, then its
 * provenance. A tab handover between them left a category with missing or
 * stale provenance. Here both go through the `tx`-bound repositories of one
 * transaction, so they commit or roll back together. Unsplit rows with a
 * category get a manual-decision record (keeping any existing history); unsplit
 * rows without one drop their record; split rows keep theirs, as before.
 */
export async function saveTransaction(
  store: Store,
  editingId: string | null,
  draft: TransactionDraft,
): Promise<Transaction> {
  return store.transaction(async (tx) => {
    let transaction: Transaction;
    if (editingId === null) {
      transaction = draftToTransaction(newTransactionId(), draft);
      await tx.transactions.create(transaction);
    } else {
      const existing = await tx.transactions.get(editingId);
      if (existing === undefined) throw new RecordNotFoundError('transaction', editingId);
      if (existing.transferId !== undefined) {
        throw new TransferIntegrityError(
          `transaction '${editingId}' is a transfer leg; use editTransfer() so both legs stay consistent`,
        );
      }
      transaction = draftToTransaction(editingId, draft);
      await tx.transactions.update(transaction);
    }
    if (draft.attachment !== undefined) {
      // A field left out keeps what is stored, so changing only the Note never drops the photo.
      const { note, receipt } = draft.attachment;
      const stored = note === undefined || receipt === undefined ? await tx.transactionAttachments.get(transaction.id) : undefined;
      await tx.transactionAttachments.save(transaction.id, {
        note: note !== undefined ? note : (stored?.note ?? null),
        receipt: receipt !== undefined ? receipt : (stored?.receipt ?? null),
      });
    }
    if (transaction.splits.length === 0) {
      if (transaction.categoryId !== undefined) {
        if (transaction.kind === 'transfer' || transaction.kind === 'openingBalance') {
          throw new Error('Only unsplit income and expense transactions can be categorized here.');
        }
        const existingProvenance = await tx.categorizationProvenance.get(transaction.id);
        await tx.categorizationProvenance.upsert(
          provenanceForManualDecision({
            transactionId: transaction.id,
            categoryId: transaction.categoryId,
            ...(existingProvenance !== undefined ? { existing: existingProvenance } : {}),
          }),
        );
      } else {
        await tx.categorizationProvenance.delete(transaction.id);
      }
    }
    return transaction;
  });
}

/** Create a transfer (both legs atomically). */
export async function addTransfer(
  store: Store,
  draft: TransferDraft,
): Promise<readonly [Transaction, Transaction]> {
  const pair = transferLegs(draft);
  await store.transactions.createTransfer(pair);
  return pair;
}

/**
 * Rewrite a whole transfer from the single amount and two accounts the user
 * entered, keeping both leg ids.
 *
 * A transfer has one amount, not two: the entered magnitude applies to both
 * legs with opposite signs. Writing only the leg the user happened to click
 * would leave the pair no longer summing to zero, which the repository rejects
 * outright — so the pair is always rebuilt and written together. The legs keep
 * their existing ids, so the rows do not change identity.
 */
export async function editTransfer(
  store: Store,
  transferId: string,
  draft: TransferDraft,
): Promise<readonly [Transaction, Transaction]> {
  const legs = (await store.transactions.list()).filter((t) => t.transferId === transferId);
  if (legs.length !== 2) {
    throw new TransferIntegrityError(
      `transfer '${transferId}' has ${legs.length} leg(s); expected exactly 2 — refusing to edit a broken transfer`,
    );
  }
  const source = legs.find((t) => t.amount.isNegative()) ?? legs[0]!;
  const target = legs.find((t) => t !== source) ?? legs[1]!;
  const pair = transferPair(draft, transferId, source.id, target.id);
  await store.transactions.updateTransfer(pair);
  return pair;
}

/**
 * Change only the separate Note of a transaction (Transaction details' "Add a
 * note"). The receipt photo and the row itself stay exactly as they are. A blank
 * note clears it.
 */
export async function saveTransactionNote(store: Store, transactionId: string, note: string): Promise<void> {
  await store.transaction(async (tx) => {
    const stored = await tx.transactionAttachments.get(transactionId);
    const trimmed = note.trim();
    await tx.transactionAttachments.save(transactionId, { note: trimmed === '' ? null : trimmed, receipt: stored?.receipt ?? null });
  });
}

/** Delete a non-transfer transaction. */
export async function removeTransaction(store: Store, id: string): Promise<void> {
  await store.transactions.delete(id);
}

/** Delete a transfer and both of its legs atomically. */
export async function removeTransfer(store: Store, transferId: string): Promise<void> {
  await store.transactions.deleteTransfer(transferId);
}

/**
 * Delete ledger rows so they can be put back with {@link restoreEntries}.
 *
 * The rows are really gone once this resolves — balances, reports and sync see
 * the truth straight away; the returned snapshot lives only in memory and is
 * the only way back. Transfers are named by `transferId` so both legs always
 * go (and come back) together; the whole call is one write.
 */
export async function deleteEntries(store: Store, selection: DeletionSelection): Promise<DeletionSnapshot> {
  return store.transactions.deleteEntries(selection);
}

/**
 * Undo a {@link deleteEntries}: everything comes back with the same ids, or —
 * when that is no longer possible — nothing does, and the error says why in
 * plain language.
 */
export async function restoreEntries(store: Store, snapshot: DeletionSnapshot): Promise<void> {
  try {
    await store.transactions.restoreEntries(snapshot);
  } catch (err) {
    const reason =
      err instanceof RestoreConflictError ? err.message : 'the ledger could not take the records back';
    throw new Error(`Undo didn’t go through: ${reason}. Nothing was restored.`, { cause: err });
  }
}