/**
 * A small in-memory stand-in for the origin-private file system, enough for
 * the DB worker's open path: nested directories, files with synchronous access
 * handles, `NotFoundError` on a missing entry, and a log of every deletion so
 * tests can prove nothing was removed.
 */

export function domError(name: string, message = `simulated ${name}`): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

export class FakeFile {
  readonly kind = 'file';
  /** Thrown by `createSyncAccessHandle` (e.g. a busy or unreadable file). */
  accessError: Error | null = null;
  bytes = new Uint8Array(0);
  constructor(readonly name: string) {}

  async createSyncAccessHandle(): Promise<unknown> {
    if (this.accessError !== null) throw this.accessError;
    return {
      truncate: (size: number) => {
        this.bytes = this.bytes.slice(0, size);
      },
      write: (buffer: Uint8Array) => {
        this.bytes = new Uint8Array(buffer);
        return buffer.byteLength;
      },
      flush: () => undefined,
      close: () => undefined,
    };
  }
}

export class FakeDirectory {
  readonly kind = 'directory';
  readonly entries = new Map<string, FakeDirectory | FakeFile>();
  /** Thrown by every lookup in this directory (e.g. a SecurityError). */
  lookupError: Error | null = null;
  constructor(
    readonly name: string,
    /** Paths passed to `removeEntry`, shared across the whole tree. */
    readonly removed: string[] = [],
  ) {}

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FakeDirectory> {
    if (this.lookupError !== null) throw this.lookupError;
    let entry = this.entries.get(name);
    if (entry === undefined) {
      if (options?.create !== true) throw domError('NotFoundError');
      entry = new FakeDirectory(name, this.removed);
      this.entries.set(name, entry);
    }
    if (!(entry instanceof FakeDirectory)) throw domError('TypeMismatchError');
    return entry;
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FakeFile> {
    if (this.lookupError !== null) throw this.lookupError;
    let entry = this.entries.get(name);
    if (entry === undefined) {
      if (options?.create !== true) throw domError('NotFoundError');
      entry = new FakeFile(name);
      this.entries.set(name, entry);
    }
    if (!(entry instanceof FakeFile)) throw domError('TypeMismatchError');
    return entry;
  }

  async removeEntry(name: string): Promise<void> {
    this.removed.push(`${this.name}/${name}`);
    this.entries.delete(name);
  }

  async *values(): AsyncIterableIterator<FakeDirectory | FakeFile> {
    for (const entry of [...this.entries.values()]) yield entry;
  }
}

/** An OPFS root holding an `opfs-sahpool` pool with one file per name. */
export function rootWithPool(fileNames: readonly string[] = ['ABCDEFGH']): FakeDirectory {
  const root = new FakeDirectory('');
  const pool = new FakeDirectory('.opfs-sahpool', root.removed);
  const files = new FakeDirectory('.opaque', root.removed);
  for (const name of fileNames) files.entries.set(name, new FakeFile(name));
  pool.entries.set('.opaque', files);
  root.entries.set('.opfs-sahpool', pool);
  return root;
}

export function poolFiles(root: FakeDirectory): FakeDirectory {
  const pool = root.entries.get('.opfs-sahpool') as FakeDirectory;
  return pool.entries.get('.opaque') as FakeDirectory;
}

export function asRoot(root: FakeDirectory): FileSystemDirectoryHandle {
  return root as unknown as FileSystemDirectoryHandle;
}
