import { describe, expect, it, vi, type Mock } from 'vitest';
import {
  DatabaseLockedError,
  DatabaseMissingError,
  DatabaseUnreadableError,
  findPoolFiles,
  hasPresenceMarker,
  openSahPool,
  presenceMarkerName,
  writePresenceMarker,
  type SahPool,
} from '../../persistence/browser/sahpool-open';
import { FakeDirectory, asRoot, domError, poolFiles, rootWithPool } from './fake-opfs';

/**
 * Opening the on-device database never loses or replaces it (security audit
 * 2026-10): only `NotFoundError` means "nothing stored yet", a busy file is
 * "locked" (retryable) only when found before the install, an install failure
 * is "unreadable" and leaves the files alone, and a database recorded here is
 * never silently replaced by an empty one.
 */

const FILENAME = '/meridian.db';

function fakePool(fileNames: readonly string[] = [FILENAME]): SahPool & { pauseVfs: Mock<() => unknown> } {
  return { getFileNames: () => [...fileNames], pauseVfs: vi.fn<() => unknown>() };
}

function open(root: FakeDirectory, install: () => Promise<SahPool>, allowMissing = false) {
  return openSahPool({ root: asRoot(root), install, filename: FILENAME, allowMissing });
}

async function recorded(root: FakeDirectory): Promise<FakeDirectory> {
  await writePresenceMarker(asRoot(root), FILENAME);
  return root;
}

describe('pool lookup', () => {
  it('treats only NotFoundError as "nothing stored yet"', async () => {
    expect(await findPoolFiles(asRoot(new FakeDirectory('')))).toBeNull();
    const root = new FakeDirectory('');
    root.lookupError = domError('SecurityError');
    await expect(findPoolFiles(asRoot(root))).rejects.toBeInstanceOf(DatabaseUnreadableError);
    root.lookupError = domError('UnknownError');
    await expect(hasPresenceMarker(asRoot(root), FILENAME)).rejects.toBeInstanceOf(DatabaseUnreadableError);
  });

  it('refuses before installing when the lookup fails for another reason', async () => {
    const root = rootWithPool();
    root.lookupError = domError('InvalidStateError');
    const install = vi.fn(async () => fakePool());
    await expect(open(root, install)).rejects.toBeInstanceOf(DatabaseUnreadableError);
    expect(install).not.toHaveBeenCalled();
  });
});

describe('presence marker', () => {
  it('is a file beside the pool, not inside it, and reads back as present', async () => {
    const root = rootWithPool();
    expect(await hasPresenceMarker(asRoot(root), FILENAME)).toBe(false);
    await writePresenceMarker(asRoot(root), FILENAME);
    expect(presenceMarkerName(FILENAME)).toBe('.meridian.db.exists');
    expect(root.entries.has('.meridian.db.exists')).toBe(true);
    expect(poolFiles(root).entries.has('.meridian.db.exists')).toBe(false);
    expect(await hasPresenceMarker(asRoot(root), FILENAME)).toBe(true);
  });
});

describe('openSahPool', () => {
  it('a first open (no marker, no pool) installs and expects nothing', async () => {
    const pool = fakePool([]);
    const opened = await open(new FakeDirectory(''), async () => pool);
    expect(opened).toEqual({ pool, expectExisting: false, recorded: false });
  });

  it('a recorded database whose pool directory is gone is refused before the install creates one', async () => {
    const root = await recorded(new FakeDirectory(''));
    const install = vi.fn(async () => fakePool());
    await expect(open(root, install)).rejects.toBeInstanceOf(DatabaseMissingError);
    expect(install).not.toHaveBeenCalled();
  });

  it('a recorded database missing from the pool is refused, and the pool is released untouched', async () => {
    const root = await recorded(rootWithPool());
    const pool = fakePool(['/other.db']);
    await expect(open(root, async () => pool)).rejects.toBeInstanceOf(DatabaseMissingError);
    expect(pool.pauseVfs).toHaveBeenCalledTimes(1);
    expect(root.removed).toEqual([]);
  });

  it('a recorded database that is there opens, and asks the caller to refuse it if empty', async () => {
    const root = await recorded(rootWithPool());
    const opened = await open(root, async () => fakePool());
    expect(opened.expectExisting).toBe(true);
    expect(opened.recorded).toBe(true);
  });

  it('a deliberate fresh start opens although the recorded database is gone', async () => {
    const root = await recorded(new FakeDirectory(''));
    const opened = await open(root, async () => fakePool([]), true);
    expect(opened.expectExisting).toBe(false);
  });

  it('a busy file found before the install is "locked", and the install never runs', async () => {
    const root = rootWithPool(['A', 'B']);
    (poolFiles(root).entries.get('B') as { accessError: Error | null }).accessError = domError('NoModificationAllowedError');
    const install = vi.fn(async () => fakePool());
    await expect(open(root, install)).rejects.toBeInstanceOf(DatabaseLockedError);
    expect(install).not.toHaveBeenCalled();
  });

  it.each(['UnknownError', 'InvalidStateError', 'QuotaExceededError', 'NoModificationAllowedError'])(
    'an install failure after the check (%s) is "unreadable", not "locked", and deletes nothing',
    async (name) => {
      const root = await recorded(rootWithPool());
      const error = await open(root, () => Promise.reject(domError(name))).then(() => null, (e: unknown) => e);
      expect(error).toBeInstanceOf(DatabaseUnreadableError);
      expect(error).not.toBeInstanceOf(DatabaseLockedError);
      expect((error as DatabaseUnreadableError).message).toContain(name);
      expect((error as DatabaseUnreadableError).filesPresent).toBe(true);
      expect(root.removed).toEqual([]);
      expect(root.entries.has('.opfs-sahpool')).toBe(true);
    },
  );

  it('reports when the pool directory is gone after a failed install', async () => {
    const root = rootWithPool();
    const install = async (): Promise<SahPool> => {
      root.entries.delete('.opfs-sahpool'); // what an unguarded sqlite-wasm would do
      throw domError('UnknownError');
    };
    const error = (await open(root, install).catch((e: unknown) => e)) as DatabaseUnreadableError;
    expect(error).toBeInstanceOf(DatabaseUnreadableError);
    expect(error.filesPresent).toBe(false);
  });

  it('leaves "no usable OPFS" to the environment check', async () => {
    const error = await open(new FakeDirectory(''), () => Promise.reject(new Error('Missing required OPFS APIs.'))).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(DatabaseUnreadableError);
    expect((error as Error).message).toBe('Missing required OPFS APIs.');
  });
});
