/**
 * Money owed: the writes. Each one hands the phone the new reminder list
 * afterwards, so a settled or deleted item never reminds again.
 */

import { settle, reopen, type OwedItem } from '../../domain/owed';
import type { Store } from '../../store';
import { syncOwedReminders } from './reminders';

export async function saveOwedItem(store: Store, item: OwedItem): Promise<void> {
  await store.owedItems.save(item);
  await syncOwedReminders(store);
}

/**
 * Mark an item settled on `date`, linked to `transactionId` when given.
 * Returns the item as it was, for Undo. Nothing changes when it was already settled.
 */
export async function settleOwedItem(store: Store, id: string, date: string, transactionId?: string): Promise<OwedItem> {
  const before = await store.transaction(async (tx) => {
    const item = await tx.owedItems.get(id);
    if (item === undefined || item.settledOn !== undefined) {
      throw new Error('This was already settled or removed, so nothing changed.');
    }
    await tx.owedItems.save(settle(item, date, transactionId));
    return item;
  });
  await syncOwedReminders(store);
  return before;
}

/** Open a settled item again (Undo, or "Not settled yet"). */
export async function reopenOwedItem(store: Store, id: string): Promise<void> {
  await store.transaction(async (tx) => {
    const item = await tx.owedItems.get(id);
    if (item === undefined) throw new Error('This was removed, so nothing changed.');
    await tx.owedItems.save(reopen(item));
  });
  await syncOwedReminders(store);
}

export async function deleteOwedItem(store: Store, id: string): Promise<void> {
  await store.owedItems.delete(id);
  await syncOwedReminders(store);
}
