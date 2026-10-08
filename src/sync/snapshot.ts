/**
 * Content identity of a backup, for "has this device changed since it last
 * synced?".
 *
 * The hash ignores the backup's `created` time and the order of each
 * top-level record list, so two exports of the same facts hash equally even
 * when row order differs after a restore (lists are sorted by each record's
 * own JSON). Order inside a record — split lines, plan events — is kept,
 * because there it is meaningful.
 */

import type { BackupData } from '../store';

function canonicalize(backup: BackupData): string {
  const entries = Object.entries(backup as unknown as Record<string, unknown>)
    .filter(([key]) => key !== 'created')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => {
      if (!Array.isArray(value)) return [key, value] as const;
      const sorted = value.map((item) => JSON.stringify(item)).sort();
      return [key, sorted] as const;
    });
  return JSON.stringify(entries);
}

/** Hex SHA-256 of the backup's canonical content. */
export async function backupContentHash(backup: BackupData): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalize(backup)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** True when the backup holds no records at all (a fresh device). */
export function backupIsEmpty(backup: BackupData): boolean {
  return Object.values(backup as unknown as Record<string, unknown>).every(
    (value) => !Array.isArray(value) || value.length === 0,
  );
}
