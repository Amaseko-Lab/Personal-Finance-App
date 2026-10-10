/**
 * Opening the on-device database without ever losing or replacing it.
 *
 * Used by the DB worker (`db.worker.js`); kept apart from it, with the
 * origin-private file system passed in, so it can be tested with a fake one.
 *
 * Three refusals, each a named error the worker classifies into a stable code:
 *  - {@link DatabaseLockedError}: another tab or worker holds the pool's files
 *    (found before the install; the caller may retry briefly);
 *  - {@link DatabaseUnreadableError}: the files could not be looked up, or the
 *    `opfs-sahpool` install failed after the check found them free. Never
 *    retried: the files are left exactly as they are;
 *  - {@link DatabaseMissingError}: a database was recorded here (the presence
 *    marker) but its files are gone or empty. Never replaced by an empty one
 *    unless the person asks for a fresh start (`allowMissing`).
 *
 * The presence marker is a small file at the root of the origin-private file
 * system, beside (not inside) `.opfs-sahpool`. It lives in the same storage
 * bucket as the database, so the browser clears or evicts both together and
 * clearing site data on purpose is never mistaken for loss; and it is read and
 * written with the same API in the same worker step as the pool itself.
 */

/** Where `opfs-sahpool` keeps its files (sqlite-wasm's defaults; never change). */
export const SAHPOOL_DIR = '.opfs-sahpool';
export const SAHPOOL_FILES_DIR = '.opaque';

/** A worker-only synchronous access handle (not in the DOM lib types). */
interface SyncAccessHandle {
  truncate(size: number): void;
  write(buffer: Uint8Array, options?: { at: number }): number;
  flush(): void;
  close(): void;
}

function openSyncAccess(file: FileSystemHandle): Promise<SyncAccessHandle> {
  return (file as unknown as { createSyncAccessHandle(): Promise<SyncAccessHandle> }).createSyncAccessHandle();
}

/** Raised when another tab or worker holds the pool's files. */
export class DatabaseLockedError extends Error {
  constructor(detail: string) {
    super(`Database locked: its files are open in another tab or worker (${detail})`);
    this.name = 'DatabaseLockedError';
  }
}

/** Raised when the database files cannot be read; they are left untouched. */
export class DatabaseUnreadableError extends Error {
  /** Whether `.opfs-sahpool` was still there afterwards (`null`: could not tell). */
  readonly filesPresent: boolean | null;
  constructor(detail: string, filesPresent: boolean | null) {
    super(`Database files unreadable (${detail}; pool directory ${presenceText(filesPresent)})`);
    this.name = 'DatabaseUnreadableError';
    this.filesPresent = filesPresent;
  }
}

/** Raised when a database was recorded on this device but is missing or empty. */
export class DatabaseMissingError extends Error {
  constructor(detail: string) {
    super(`Database missing: one was recorded on this device, but ${detail}`);
    this.name = 'DatabaseMissingError';
  }
}

function presenceText(present: boolean | null): string {
  if (present === null) return 'state unknown';
  return present ? 'still present' : 'gone';
}

/** `Name: message` of a thrown value (DOMExceptions included). */
function describeError(err: unknown): string {
  if (typeof err !== 'object' || err === null) return String(err);
  const { name, message } = err as { name?: unknown; message?: unknown };
  return `${String(name)}: ${String(message ?? '')}`;
}

function isNotFound(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'NotFoundError';
}

/** The presence marker's file name for a database file name (`/meridian.db`). */
export function presenceMarkerName(filename: string): string {
  return `.${filename.replace(/^\/+/, '')}.exists`;
}

/**
 * The pool's file directory, or `null` when nothing has been stored yet. Only
 * `NotFoundError` means "nothing stored yet"; any other failure refuses.
 */
export async function findPoolFiles(root: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await (await root.getDirectoryHandle(SAHPOOL_DIR)).getDirectoryHandle(SAHPOOL_FILES_DIR);
  } catch (err) {
    if (isNotFound(err)) return null;
    throw new DatabaseUnreadableError(`looking up ${SAHPOOL_DIR} failed: ${describeError(err)}`, null);
  }
}

/** Whether `.opfs-sahpool` exists, `null` if that cannot be told. */
export async function poolDirectoryPresent(root: FileSystemDirectoryHandle): Promise<boolean | null> {
  try {
    await root.getDirectoryHandle(SAHPOOL_DIR);
    return true;
  } catch (err) {
    return isNotFound(err) ? false : null;
  }
}

/** Whether a database was recorded on this device (`NotFoundError`: no). */
export async function hasPresenceMarker(root: FileSystemDirectoryHandle, filename: string): Promise<boolean> {
  try {
    await root.getFileHandle(presenceMarkerName(filename));
    return true;
  } catch (err) {
    if (isNotFound(err)) return false;
    throw new DatabaseUnreadableError(`reading the database marker failed: ${describeError(err)}`, null);
  }
}

/** Durably record that a migrated database exists here (flushed before resolving). */
export async function writePresenceMarker(root: FileSystemDirectoryHandle, filename: string): Promise<void> {
  const file = await root.getFileHandle(presenceMarkerName(filename), { create: true });
  const access = await openSyncAccess(file);
  try {
    const bytes = new TextEncoder().encode(JSON.stringify({ database: filename, recordedAt: new Date().toISOString() }));
    access.truncate(0);
    access.write(bytes, { at: 0 });
    access.flush();
  } finally {
    access.close();
  }
}

/**
 * Check that no other tab or worker holds the pool's files before installing
 * `opfs-sahpool`, so a busy file is reported as locked (and retried) rather
 * than failing the install. The app's Web Lock (`tab-lock.ts`) normally keeps a
 * second tab from getting this far; this covers a holder outside that protocol.
 */
export async function assertSahPoolFree(files: FileSystemDirectoryHandle): Promise<void> {
  for await (const handle of (files as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
    if (handle.kind !== 'file') continue;
    let access: SyncAccessHandle;
    try {
      access = await openSyncAccess(handle);
    } catch (err) {
      throw new DatabaseLockedError(typeof err === 'object' && err !== null ? String((err as { name?: unknown }).name) : String(err));
    }
    access.close();
  }
}

/** The part of sqlite-wasm's SAH pool utility this module relies on. */
export interface SahPool {
  getFileNames(): string[];
  pauseVfs(): unknown;
}

export interface OpenSahPoolOptions<P extends SahPool> {
  readonly root: FileSystemDirectoryHandle;
  /** `sqlite3.installOpfsSAHPoolVfs` (guarded at build time: it never deletes the pool). */
  readonly install: () => Promise<P>;
  readonly filename: string;
  /** The person chose a fresh start: open even though the recorded database is gone. */
  readonly allowMissing: boolean;
}

export interface OpenedSahPool<P extends SahPool> {
  readonly pool: P;
  /** A database was recorded here: an empty one must be refused, not created. */
  readonly expectExisting: boolean;
  /** The presence marker is already written (no need to record it again). */
  readonly recorded: boolean;
}

/**
 * Look up, check and install the pool. Refuses (see the module comment) rather
 * than install over a busy, unreadable or missing database.
 */
export async function openSahPool<P extends SahPool>(options: OpenSahPoolOptions<P>): Promise<OpenedSahPool<P>> {
  const { root, install, filename, allowMissing } = options;
  const files = await findPoolFiles(root);
  const recorded = await hasPresenceMarker(root, filename);
  const expectExisting = recorded && !allowMissing;
  if (expectExisting && files === null) throw new DatabaseMissingError(`the ${SAHPOOL_DIR} directory is gone`);
  if (files !== null) await assertSahPoolFree(files);

  let pool: P;
  try {
    pool = await install();
  } catch (err) {
    // No usable OPFS at all is its own, environment-level refusal.
    if (/Missing required OPFS APIs/.test(describeError(err))) throw err;
    throw new DatabaseUnreadableError(`opfs-sahpool install failed: ${describeError(err)}`, await poolDirectoryPresent(root));
  }
  if (expectExisting && !pool.getFileNames().includes(filename)) {
    releasePool(pool);
    throw new DatabaseMissingError(`${filename} is no longer in the pool`);
  }
  return { pool, expectExisting, recorded };
}

/** Hand the pool's access handles back without touching its files. */
export function releasePool(pool: SahPool): void {
  try {
    pool.pauseVfs();
  } catch {
    /* the handles are released when the worker is terminated */
  }
}
