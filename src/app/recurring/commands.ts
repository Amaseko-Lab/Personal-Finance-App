/**
 * Repeating bills (issue #130) — the commands that move a bill on.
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
