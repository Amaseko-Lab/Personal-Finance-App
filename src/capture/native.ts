/**
 * Bridge to the Android app's notification capture plugin
 * (android/app/src/main/java/app/meridian/finance/NotificationCapturePlugin.java).
 *
 * The queue lives in app-private storage on the phone. Nothing here touches the
 * network; unconfirmed alerts are never written to the ledger, backups or sync.
 */

import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { sourceForPackage, type CapturedAlert } from './alerts';

export interface CaptureStatus {
  /** Whether the person has granted notification access to the app. */
  readonly accessGranted: boolean;
  /** Whether Meridian can post its own purchase reminders (separate from capture access). */
  readonly notificationsGranted: boolean;
  /** Meridian's own on/off for those reminders (device-only, default on). Android's permission still applies on top. */
  readonly remindersEnabled: boolean;
  /** When the listener last kept an alert (epoch ms), if ever. */
  readonly lastCaptureAt?: number;
  /** When Android last connected the listener (epoch ms), if ever. */
  readonly listenerConnectedAt?: number;
  readonly queued: number;
}

interface RawAlert { id?: unknown; packageName?: unknown; title?: unknown; text?: unknown; postedAt?: unknown }

interface NotificationCapturePlugin {
  /** `remindersEnabled` is optional here so a missing value reads as the default, on. */
  status(): Promise<Omit<CaptureStatus, 'remindersEnabled'> & { remindersEnabled?: boolean }>;
  list(): Promise<{ alerts: RawAlert[] }>;
  remove(options: { ids: string[] }): Promise<void>;
  openAccessSettings(): Promise<void>;
  requestNotifications(): Promise<{ granted: boolean }>;
  setRemindersEnabled(options: { enabled: boolean }): Promise<void>;
  addListener(event: 'captureNotificationTap', listener: () => void): Promise<PluginListenerHandle>;
}

const plugin = registerPlugin<NotificationCapturePlugin>('NotificationCapture');

/** True inside the Android app (Capacitor), false in the browser or PWA. */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/** Native retains a cold-start tap until this listener is attached. No alert data crosses this event. */
export function onCaptureNotificationTap(listener: () => void): Promise<PluginListenerHandle> {
  return plugin.addListener('captureNotificationTap', listener);
}

/** The seam the capture panel uses, so tests can supply a fake queue. */
export interface CaptureQueue {
  status(): Promise<CaptureStatus>;
  list(): Promise<CapturedAlert[]>;
  remove(ids: readonly string[]): Promise<void>;
  openAccessSettings(): Promise<void>;
  requestNotifications(): Promise<void>;
  /** Turn Meridian's purchase reminders on or off. Capture into the queue is unaffected. */
  setRemindersEnabled(enabled: boolean): Promise<void>;
}

/** Keep only well-formed alerts from allowlisted apps. */
export function toCapturedAlerts(raw: readonly RawAlert[]): CapturedAlert[] {
  const alerts: CapturedAlert[] = [];
  for (const item of raw) {
    if (typeof item.id !== 'string' || typeof item.packageName !== 'string' || typeof item.postedAt !== 'number') continue;
    const source = sourceForPackage(item.packageName);
    if (source === undefined) continue;
    alerts.push({
      id: item.id,
      source,
      packageName: item.packageName,
      title: typeof item.title === 'string' ? item.title : '',
      text: typeof item.text === 'string' ? item.text : '',
      postedAt: item.postedAt,
    });
  }
  return alerts;
}

export const nativeCaptureQueue: CaptureQueue = {
  async status() {
    const s = await plugin.status();
    return {
      accessGranted: s.accessGranted,
      notificationsGranted: s.notificationsGranted,
      remindersEnabled: s.remindersEnabled !== false,
      queued: s.queued,
      ...(typeof s.lastCaptureAt === 'number' && s.lastCaptureAt > 0 ? { lastCaptureAt: s.lastCaptureAt } : {}),
      ...(typeof s.listenerConnectedAt === 'number' && s.listenerConnectedAt > 0 ? { listenerConnectedAt: s.listenerConnectedAt } : {}),
    };
  },
  async list() {
    return toCapturedAlerts((await plugin.list()).alerts);
  },
  async remove(ids) {
    await plugin.remove({ ids: [...ids] });
  },
  async openAccessSettings() {
    await plugin.openAccessSettings();
  },
  async requestNotifications() {
    await plugin.requestNotifications();
  },
  async setRemindersEnabled(enabled) {
    await plugin.setRemindersEnabled({ enabled });
  },
};
