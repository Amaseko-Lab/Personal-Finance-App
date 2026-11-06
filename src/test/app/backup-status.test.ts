import { describe, expect, it } from 'vitest';
import { backupStatus } from '../../app/settings/backup-status';
import { syncStatusText } from '../../app/sync/format';
import type { SyncPhase, SyncStatus } from '../../sync/engine';

const NOW = new Date('2026-10-29T12:00:00Z');
const daysAgo = (n: number): string => new Date(NOW.getTime() - n * 86_400_000).toISOString();

describe('backupStatus', () => {
  it('reminds at 31 days but not at 29 or 30 when sync is off', () => {
    expect(backupStatus(daysAgo(29), 'off', NOW)).toMatchObject({ attention: false });
    expect(backupStatus(daysAgo(30), 'off', NOW)).toMatchObject({ attention: false });
    expect(backupStatus(daysAgo(31), 'off', NOW)).toEqual({ text: 'Last backup 31 days ago', attention: true });
    expect(backupStatus(daysAgo(45), 'setup', NOW).text).toBe('Last backup 45 days ago');
  });

  it('reminds when nothing is recorded, off or setup only', () => {
    expect(backupStatus(null, 'off', NOW)).toEqual({ text: 'No backup yet', attention: true });
    expect(backupStatus(null, 'setup', NOW).attention).toBe(true);
    expect(backupStatus(null, null, NOW)).toEqual({ text: 'No backup yet', attention: false });
  });

  it('never reminds in any other sync phase', () => {
    const phases: SyncPhase[] = ['needs-sign-in', 'syncing', 'synced', 'offline', 'waiting', 'conflict', 'key-changed', 'error'];
    for (const phase of phases) {
      expect(backupStatus(daysAgo(90), phase, NOW).attention).toBe(false);
      expect(backupStatus(null, phase, NOW).text).toBe('No backup yet');
    }
  });

  it('shows the date of a recent download', () => {
    expect(backupStatus(daysAgo(3), 'synced', NOW).text).toMatch(/^Last backup: Oct \d+, 2026$/);
  });
});

describe('syncStatusText', () => {
  const base: SyncStatus = { phase: 'off', lastSyncedAt: null, googleEmail: null, pendingChanges: false, message: null, conflict: null, oldCopiesPending: false };
  const text = (over: Partial<SyncStatus>): string => syncStatusText({ ...base, ...over }, NOW).text;

  it('words every phase', () => {
    expect(text({ phase: 'off' })).toBe('Off');
    expect(text({ phase: 'setup' })).toBe('Not set up yet');
    expect(text({ phase: 'syncing' })).toBe('Syncing…');
    expect(text({ phase: 'offline' })).toBe('Offline');
    expect(text({ phase: 'error', message: 'boom' })).toBe('Sync problem: boom');
    for (const phase of ['waiting', 'needs-sign-in', 'conflict', 'key-changed', 'error'] as const) {
      expect(syncStatusText({ ...base, phase }, NOW).attention).toBe(true);
    }
  });

  it('words synced with and without waiting changes', () => {
    const synced = { phase: 'synced', lastSyncedAt: new Date(NOW.getTime() - 300_000).toISOString(), googleEmail: 'you@gmail.com' } as const;
    expect(text(synced)).toBe('Synced 5 min ago');
    expect(text({ ...synced, pendingChanges: true })).toBe('Synced 5 min ago · changes waiting');
    // The Sync page adds the account.
    expect(syncStatusText({ ...base, ...synced }, NOW, true).text).toBe('Synced 5 min ago · you@gmail.com');
    expect(text({ phase: 'needs-sign-in' })).toBe('Paused — sign in again');
  });
});
