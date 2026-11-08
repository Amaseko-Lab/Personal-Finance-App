/**
 * Stage 11 data-management commands (application layer).
 *
 * Thin composition over the **existing** Store contract — no second serializer,
 * no second validator, no SQL:
 *
 *  - export  → `store.backup.export()` (the authoritative format 2 payload),
 *              stringified once and handed to the injectable download boundary;
 *  - read    → `JSON.parse` wrapped so malformed text is a typed
 *              `BackupError` rather than a raw `SyntaxError`;
 *  - validate→ `store.backup.validate()` (the authoritative validator), called
 *              **before** anything can be written;
 *  - restore → `store.backup.restore()` (validate-before-write, atomic REPLACE).
 *
 * Invalidation of the mounted surfaces is deliberately *not* here: it belongs to
 * the caller that owns the UI lifecycle (`useDataManagement`).
 */

import { BackupError, type BackupData, type Store } from '../../store';
import { backupFilename } from './backup-summary';
import type { DownloadAction } from './download';

export interface ExportResult {
  /** The exact filename handed to the browser. */
  readonly filename: string;
  /** UTF-8 byte length of the exported JSON. */
  readonly bytes: number;
}

/**
 * Parse untrusted backup text. A raw `JSON.parse` failure becomes the same
 * `BackupError` vocabulary the Store's own restore path uses, so the user sees
 * one consistent message for "this is not a JSON backup".
 */
export function parseBackupText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new BackupError('backup JSON is not valid JSON');
  }
}

/**
 * Export the complete dataset and download it. Exactly one call to the Store's
 * export is made; the downloaded text is `JSON.stringify` of that payload (the
 * same serialization `exportJSON` performs), and the filename is derived from
 * the same `created` timestamp the payload carries.
 */
export async function exportBackupForDownload(
  store: Store,
  options: { readonly download: DownloadAction; readonly now: () => Date },
): Promise<ExportResult> {
  const created = options.now().toISOString();
  const backup = await store.backup.export({ created });
  const json = JSON.stringify(backup);
  const filename = backupFilename(created);
  await options.download(filename, json);
  return { filename, bytes: new TextEncoder().encode(json).length };
}

/**
 * Parse and fully validate a selected backup file's text. Throws
 * {@link BackupError} for malformed JSON, an unsupported format version, a
 * broken reference, an unreconciled split or an unpaired transfer — and writes
 * nothing.
 */
export function readValidatedBackup(store: Store, text: string): BackupData {
  return store.backup.validate(parseBackupText(text));
}

/** Restore a payload that already passed {@link readValidatedBackup}. */
export async function restoreValidatedBackup(store: Store, backup: BackupData): Promise<void> {
  await store.backup.restore(backup);
}

/** Message text for any thrown value, for display. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}