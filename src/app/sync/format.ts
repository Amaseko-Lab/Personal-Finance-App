/** Human wording for sync times. */

import type { SyncStatus } from '../../sync/engine';

export interface SyncStatusText {
  readonly text: string;
  /** Sync is paused or failing and needs the person. */
  readonly attention: boolean;
}

/** One plain-words line per sync phase, for Settings. Attention wording matches the banner. */
export function syncStatusText(status: SyncStatus, now: Date = new Date()): SyncStatusText {
  switch (status.phase) {
    case 'off':
      return { text: 'Off', attention: false };
    case 'setup':
      return { text: 'Not set up yet', attention: false };
    case 'syncing':
      return { text: 'Syncing…', attention: false };
    case 'synced': {
      const when = status.lastSyncedAt !== null ? ` ${formatSyncTime(status.lastSyncedAt, now)}` : '';
      const who = status.googleEmail !== null ? ` · ${status.googleEmail}` : '';
      return { text: `Synced${when}${who}${status.pendingChanges ? ' · changes waiting' : ''}`, attention: false };
    }
    case 'offline':
      return { text: 'Offline; it will sync when you are back online', attention: false };
    case 'waiting':
      return { text: 'Another device is replacing the recovery code. Sync will continue when it finishes.', attention: true };
    case 'needs-sign-in':
      return { text: 'Sync is paused — sign in to Google again to keep your devices in step.', attention: true };
    case 'conflict':
      return { text: 'Sync is paused — choose which copy of your data to keep.', attention: true };
    case 'key-changed':
      return { text: 'Sync is paused — the recovery code was changed on another device.', attention: true };
    case 'error':
      return { text: `Sync problem: ${status.message ?? 'unknown'}`, attention: true };
  }
}

/** "just now", "5 minutes ago", or a local date and time. */
export function formatSyncTime(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 'at an unknown time';
  const seconds = Math.round((now.getTime() - then.getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  return then.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
