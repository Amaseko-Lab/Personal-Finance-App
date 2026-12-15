/**
 * Delete everything (approved board: SettingsData.dc.html): remove all of the user's data from this
 * device, as if Meridian had just been installed.
 *
 * Order matters, and each step stops the next if it fails:
 *  1. When sync is set up, it is turned off first (`SyncEngine.turnOff`), which keeps the Google Drive
 *     copy. Otherwise the next sync could copy the empty database over the cloud copy.
 *  2. Every collection is replaced with an empty one through the Store's own atomic REPLACE restore
 *     (validated first), so there is no second way of writing the database.
 *  3. Meridian's own saved settings on this device (keys that start with "meridian.") are cleared.
 */
import type { BackupData, Store } from '../../store';

export const MERIDIAN_KEY_PREFIX = 'meridian.';

/** The same backup with every collection emptied; version fields and the currency are kept. */
export function emptiedBackup(current: BackupData): BackupData {
  const entries = Object.entries(current).map(([key, value]) => [key, Array.isArray(value) ? [] : value] as const);
  return Object.fromEntries(entries) as unknown as BackupData;
}

/** Remove Meridian's own keys from a Web Storage area. Other sites' and apps' keys are left alone. */
export function clearMeridianKeys(storage: Storage | null): void {
  if (storage === null) return;
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key !== null && key.startsWith(MERIDIAN_KEY_PREFIX)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

function safeStorage(read: () => Storage): Storage | null {
  try { return read(); } catch { return null; }
}

export interface DeleteEverythingOptions {
  /** Turns sync off on this device (keeping the cloud copy). Omitted when sync isn't set up. */
  readonly turnOffSync?: () => Promise<void>;
  /** For tests; defaults to this page's localStorage and sessionStorage. */
  readonly storages?: readonly (Storage | null)[];
}

export async function deleteEverything(store: Store, options: DeleteEverythingOptions = {}): Promise<void> {
  if (options.turnOffSync !== undefined) await options.turnOffSync();
  const current = await store.backup.export();
  await store.backup.restore(store.backup.validate(emptiedBackup(current)));
  const storages = options.storages ?? [safeStorage(() => window.localStorage), safeStorage(() => window.sessionStorage)];
  for (const storage of storages) clearMeridianKeys(storage);
}
