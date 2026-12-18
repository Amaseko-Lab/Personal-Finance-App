/**
 * Money owed reminders on the phone.
 *
 * The Android app schedules each open item's reminder with the system alarm
 * (android/app/src/main/java/app/meridian/finance/OwedReminders.java), so it
 * fires even when Meridian is closed and comes back after a restart. This side
 * only works out the full list and hands it over: the native side replaces
 * whatever it had. In the browser there is nothing to schedule.
 *
 * A notification shows only the person, the amount and which way it goes, and
 * Android hides it on the lock screen (private visibility).
 */

import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { formatMoney } from '../../components/ui/MoneyText';
import { isNativeApp } from '../../capture/native';
import type { OwedItem } from '../../domain/owed';
import type { Store } from '../../store';

export interface ScheduledReminder {
  readonly id: string;
  /** When to fire, epoch ms, read in the phone's own time zone. */
  readonly at: number;
  readonly title: string;
  readonly body: string;
}

interface OwedRemindersPlugin {
  sync(options: { reminders: ScheduledReminder[] }): Promise<void>;
  status(): Promise<{ notificationsGranted: boolean }>;
  requestNotifications(): Promise<{ granted: boolean }>;
  addListener(event: 'owedReminderTap', listener: () => void): Promise<PluginListenerHandle>;
}

const plugin = registerPlugin<OwedRemindersPlugin>('OwedReminders');

/** `YYYY-MM-DDTHH:MM` as a local wall-clock time, in epoch ms. */
export function localReminderMs(remindAt: string): number {
  const [date = '', time = ''] = remindAt.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1, h ?? 0, min ?? 0).getTime();
}

/** "Sam owes you $20.00" or "You owe Sam $20.00". */
export function owedSentence(item: OwedItem): string {
  const amount = formatMoney(item.amount);
  return item.direction === 'owed_to_me' ? `${item.person} owes you ${amount}` : `You owe ${item.person} ${amount}`;
}

/** Every open item's reminder still to come, soonest first. A passed reminder is not scheduled again. */
export function remindersToSchedule(items: readonly OwedItem[], nowMs: number): ScheduledReminder[] {
  return items
    .filter((item) => item.settledOn === undefined && item.remindAt !== undefined)
    .map((item) => ({
      id: item.id,
      at: localReminderMs(item.remindAt ?? ''),
      title: owedSentence(item),
      body: item.note ?? 'Tap to open Money owed.',
    }))
    .filter((reminder) => reminder.at > nowMs)
    .sort((a, b) => a.at - b.at);
}

/** Hand the phone the current list. Does nothing in the browser; a failure never blocks a save. */
export async function syncOwedReminders(store: Store, nowMs: number = Date.now()): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await plugin.sync({ reminders: remindersToSchedule(await store.owedItems.list(), nowMs) });
  } catch {
    /* An older app build without the plugin, or a closed store: the next sync tries again. */
  }
}

/** Ask Android for permission to post reminders (Android 13+). Resolves false in the browser. */
export async function requestReminderPermission(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    return (await plugin.requestNotifications()).granted;
  } catch {
    return false;
  }
}

/** Whether Meridian may post notifications. True in the browser, where nothing is posted. */
export async function remindersAllowed(): Promise<boolean> {
  if (!isNativeApp()) return true;
  try {
    return (await plugin.status()).notificationsGranted;
  } catch {
    return false;
  }
}

/** Native retains a cold-start tap until this listener is attached. */
export function onOwedReminderTap(listener: () => void): Promise<PluginListenerHandle> {
  return plugin.addListener('owedReminderTap', listener);
}
