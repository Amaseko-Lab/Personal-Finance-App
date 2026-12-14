/**
 * Repeating bills (issue 130) — the commands that move a bill on.
 *
 * Confirming a due bill is the only path from a repeating item to the
 * ledger: one write adds the expense (with a manual category decision, as
 * the transaction form records one) and moves the item to its next date, so
 * a bill is never added without moving on, or moved on twice. Both commands
 * take the date the person saw; when the stored item has moved on since (a
 * second click, another tab), nothing is written.
 */

import { createTransaction, type Transaction } from '../../domain/ledger/transaction';
import { provenanceForManualDecision } from '../../domain/categorization/provenance';
import { advance, type RecurringItem } from '../../domain/recurring';
import type { RecurringItemRepository, Store } from '../../store';
import { newTransactionId } from '../transactions/commands';

async function itemDueOn(items: RecurringItemRepository, id: string, dueDate: string): Promise<RecurringItem> {
  const item = await items.get(id);
  if (item === undefined || item.nextDate !== dueDate) {
    throw new Error('This bill was already confirmed, skipped or stopped, so nothing changed.');
  }
  return item;
}

/** Add the bill due on `dueDate` to the ledger and move the item to its next date. */
export async function confirmBill(store: Store, id: string, dueDate: string): Promise<Transaction> {
  return store.transaction(async (tx) => {
    const item = await itemDueOn(tx.recurringItems, id, dueDate);
    const transaction = createTransaction({
      id: newTransactionId(),
      accountId: item.accountId,
      date: item.nextDate,
      amount: item.amount,
      kind: 'expense',
      status: 'cleared',
      ...(item.categoryId !== undefined ? { categoryId: item.categoryId } : {}),
      memo: item.payee,
    });
    await tx.transactions.create(transaction);
    if (item.categoryId !== undefined) {
      await tx.categorizationProvenance.upsert(provenanceForManualDecision({ transactionId: transaction.id, categoryId: item.categoryId }));
    }
    await tx.recurringItems.save(advance(item));
    return transaction;
  });
}

/** Move the item past `dueDate` without adding anything to the ledger. */
export async function skipBill(store: Store, id: string, dueDate: string): Promise<void> {
  await store.transaction(async (tx) => {
    await tx.recurringItems.save(advance(await itemDueOn(tx.recurringItems, id, dueDate)));
  });
}

/**
 * Undo a bill just marked as paid (Upcoming bills' toast): remove the expense it added and put the item
 * back on that date. Nothing changes when the item has moved on again since (another tab, a second undo).
 */
export async function undoConfirmBill(store: Store, before: RecurringItem, transactionId: string): Promise<void> {
  await store.transaction(async (tx) => {
    const now = await tx.recurringItems.get(before.id);
    if (now === undefined || now.nextDate !== advance(before).nextDate) {
      throw new Error('This bill changed again since, so nothing was undone.');
    }
    await tx.transactions.delete(transactionId);
    await tx.recurringItems.save(before);
  });
}
