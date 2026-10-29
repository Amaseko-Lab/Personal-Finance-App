/** When a backup was last downloaded on this device, and the 30-day reminder. Timestamp only; nothing else is stored. */

import type { SyncPhase } from '../../sync/engine';
import { formatDate } from '../format/dates';

export const LAST_DOWNLOAD_KEY = 'meridian.backup.lastDownloadedAt.v1';
export const REMINDER_AFTER_DAYS = 30;

export function readLastDownloadedAt(): string | null {
  try {
    const value = window.localStorage.getItem(LAST_DOWNLOAD_KEY);
    return value !== null && !Number.isNaN(new Date(value).getTime()) ? value : null;
  } catch {
    return null;
  }
}

/** Returns the ISO time (kept for this session even when storage is unavailable). */
export function recordBackupDownloaded(at: Date): string {
  const iso = at.toISOString();
  try {
    window.localStorage.setItem(LAST_DOWNLOAD_KEY, iso);
  } catch {
    // Storage blocked: the date is only remembered until the page closes.
  }
  return iso;
}

export interface BackupStatus {
  readonly text: string;
  readonly attention: boolean;
}

function localDate(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The Data status line. The reminder applies only while sync is off or being set up
 * (`phase` null means sync is still loading: no reminder yet), and only when no download
 * is recorded or the last one is more than 30 whole days old.
 */
export function backupStatus(lastIso: string | null, phase: SyncPhase | null, now: Date = new Date()): BackupStatus {
  const then = lastIso === null ? null : new Date(lastIso);
  const recorded = then !== null && !Number.isNaN(then.getTime()) ? then : null;
  const days = recorded === null ? null : Math.floor((now.getTime() - recorded.getTime()) / 86_400_000);
  const reminder = (phase === 'off' || phase === 'setup') && (days === null || days > REMINDER_AFTER_DAYS);
  if (reminder) {
    return { text: days === null ? 'No backup yet' : `Last backup ${days} days ago`, attention: true };
  }
  return {
    text: recorded === null
      ? 'No backup downloaded on this device yet'
      : `Last backup downloaded on this device: ${formatDate(localDate(recorded))}`,
    attention: false,
  };
}
