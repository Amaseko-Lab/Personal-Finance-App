/**
 * Run sqlite-wasm's browser build in a plain Node process against an
 * in-memory fake of the origin-private file system, make the opfs-sahpool
 * install fail inside the pool directory, and report what was deleted.
 *
 *   node sahpool-install-sim.mjs <index.mjs> <sqlite3.wasm> <existing-file|add-capacity>
 *
 * Prints one JSON line: { outcome, errorName, removed, poolPresent, filesPresent }.
 * Run as a child process so the fake globals never leak into the test runner.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const [libPath, wasmPath, scenario] = process.argv.slice(2);
const removed = [];

function domError(name) {
  const e = new Error(`simulated ${name}`);
  e.name = name;
  return e;
}

class FakeAccessHandle {
  close() {}
  read() { return 0; }
  write(buffer) { return buffer.byteLength; }
  truncate() {}
  flush() {}
  getSize() { return 0; }
}

class FakeFile {
  constructor(name, failAccess) {
    this.kind = 'file';
    this.name = name;
    this.failAccess = failAccess;
  }
  async createSyncAccessHandle() {
    if (this.failAccess) throw domError('UnknownError');
    return new FakeAccessHandle();
  }
}

class FakeDir {
  constructor(name, failNewFiles = false) {
    this.kind = 'directory';
    this.name = name;
    this.entries = new Map();
    this.failNewFiles = failNewFiles;
  }
  async getDirectoryHandle(name, options) {
    let dir = this.entries.get(name);
    if (!dir) {
      if (!options?.create) throw domError('NotFoundError');
      dir = new FakeDir(name);
      this.entries.set(name, dir);
    }
    return dir;
  }
  async getFileHandle(name, options) {
    let file = this.entries.get(name);
    if (!file) {
      if (!options?.create) throw domError('NotFoundError');
      file = new FakeFile(name, this.failNewFiles);
      this.entries.set(name, file);
    }
    return file;
  }
  async removeEntry(name) {
    removed.push(`${this.name}/${name}`);
    this.entries.delete(name);
  }
  async *[Symbol.asyncIterator]() {
    for (const entry of [...this.entries]) yield entry;
  }
}

const root = new FakeDir('');
const pool = await root.getDirectoryHandle('.opfs-sahpool', { create: true });
const opaque = await pool.getDirectoryHandle('.opaque', { create: true });
if (scenario === 'existing-file') opaque.entries.set('ABCDEFGH', new FakeFile('ABCDEFGH', true));
else opaque.failNewFiles = true; // `addCapacity` cannot create its first file

globalThis.FileSystemHandle = class {};
globalThis.FileSystemDirectoryHandle = class {};
globalThis.FileSystemFileHandle = class {};
globalThis.FileSystemFileHandle.prototype.createSyncAccessHandle = () => undefined;
Object.defineProperty(globalThis, 'navigator', {
  value: { storage: { getDirectory: async () => root } },
  configurable: true,
});

const { default: sqlite3InitModule } = await import(pathToFileURL(libPath).href);
const sqlite3 = await sqlite3InitModule({ wasmBinary: readFileSync(wasmPath), print() {}, printErr() {} });
let outcome = 'installed';
let errorName = null;
try {
  await sqlite3.installOpfsSAHPoolVfs({ verbosity: 0 });
} catch (err) {
  outcome = 'rejected';
  errorName = err && err.name;
}
const poolNow = root.entries.get('.opfs-sahpool');
console.log(
  JSON.stringify({
    outcome,
    errorName,
    removed,
    poolPresent: poolNow !== undefined,
    filesPresent: poolNow !== undefined && poolNow.entries.has('.opaque'),
  }),
);
