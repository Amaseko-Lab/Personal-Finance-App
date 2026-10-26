import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { SyncEngine } from '../../sync/engine';
import { CONFLICT_FILE_PREFIX, DriveError, type DriveApi } from '../../sync/drive';
import { deriveVaultKeys, openSnapshot, sealSnapshot } from '../../sync/envelope';
import { generateVaultKey, parseRecoveryCode } from '../../sync/recovery-code';
import { MemorySyncStateStorage } from '../../sync/state';
import { FakeDriveAccount } from './fake-drive';

const NOW = new Date('2026-10-08T09:00:00.000Z');

interface Device {
  readonly store: Store;
  readonly engine: SyncEngine;
  readonly storage: MemorySyncStateStorage;
}

const opened: Store[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((s) => s.close()));
});

async function device(account: FakeDriveAccount, wrap: (drive: DriveApi) => DriveApi = (d) => d): Promise<Device> {
  const store = await createMemoryStore();
  opened.push(store);
  const storage = new MemorySyncStateStorage();
  const engine = new SyncEngine({
    source: { exportSnapshot: () => store.backup.export(), restoreSnapshot: (backup) => store.backup.restore(backup) },
    drive: wrap(account.client()),
    storage,
    now: () => NOW,
    settle: async () => undefined,
  });
  await engine.setToken({ accessToken: 'token', expiresAt: NOW.getTime() + 3_600_000 }, 'me@example.com');
  return { store, engine, storage };
}

async function addAccount(d: Device, id: string, name: string): Promise<void> {
  await d.store.accounts.create(createAccount({ id, name, type: 'checking' }));
}

async function names(d: Device): Promise<string[]> {
  return (await d.store.accounts.list()).map((a) => a.name);
}

async function pair(wrap?: (drive: DriveApi) => DriveApi): Promise<{ account: FakeDriveAccount; a: Device; b: Device }> {
  const account = new FakeDriveAccount();
  const a = await device(account, wrap);
  await addAccount(a, 'acc-1', 'Checking');
  const code = await a.engine.createVault();
  const b = await device(account);
  await b.engine.joinVault(await parseRecoveryCode(code));
  return { account, a, b };
}

/** Both devices change data; B syncs first, then A syncs and meets a conflict. */
async function conflicted(wrap?: (drive: DriveApi) => DriveApi): Promise<{ account: FakeDriveAccount; a: Device; b: Device }> {
  const p = await pair(wrap);
  await addAccount(p.a, 'acc-a', 'From A');
  await addAccount(p.b, 'acc-b', 'From B');
  await p.b.engine.sync();
  await p.a.engine.sync();
  expect(p.a.engine.status().phase).toBe('conflict');
  return p;
}

function snapshot(account: FakeDriveAccount): string[] {
  return [...account.files.values()].map((f) => `${f.id}:${f.revisions.length}`).sort();
}

describe('replaceKey safety', () => {
  it('refuses while a conflict is pending and changes nothing', async () => {
    const { account, a } = await conflicted();
    const before = snapshot(account);
    const code = await a.engine.recoveryCode();
    await expect(a.engine.replaceKey()).rejects.toThrow(/conflict waiting/);
    expect(snapshot(account)).toEqual(before);
    expect(await a.engine.recoveryCode()).toBe(code);
    expect(a.engine.status().phase).toBe('conflict');
  });

  it('refuses when another device uploaded since the last sync and changes nothing', async () => {
    const { account, a, b } = await pair();
    await addAccount(b, 'acc-b', 'From B');
    await b.engine.sync();
    const before = snapshot(account);
    const code = await a.engine.recoveryCode();
    await expect(a.engine.replaceKey()).rejects.toThrow(/Sync first/);
    expect(snapshot(account)).toEqual(before);
    expect(await a.engine.recoveryCode()).toBe(code);
    // After syncing, the replace goes through and the other device's data is kept.
    await a.engine.sync();
    expect(await names(a)).toEqual(['Checking', 'From B']);
    await expect(a.engine.replaceKey()).resolves.toBeTypeOf('string');
  });

  it('re-creates conflict copies under the new key before deleting the old files', async () => {
    const { account, a } = await conflicted();
    await a.engine.resolveConflict('this-device');
    const oldIds = account.conflictCopies().map((f) => f.id);
    expect(oldIds).toHaveLength(1);
    const props = { ...account.conflictCopies()[0]!.appProperties };

    const callsBefore = account.calls.length;
    const fresh = await a.engine.replaceKey();

    // Everything is created under the new key before anything is deleted.
    const writes = account.calls.slice(callsBefore).filter((c) => c === 'createFile' || c === 'deleteFile');
    // Lock first, then new vault and copy; lock is deleted last.
    expect(writes).toEqual(['createFile', 'createFile', 'createFile', 'deleteFile', 'deleteFile', 'deleteFile']);

    const copies = account.conflictCopies();
    expect(copies).toHaveLength(1);
    expect(oldIds).not.toContain(copies[0]!.id);
    expect(copies[0]!.appProperties).toEqual({ ...props, replaceLock: expect.any(String) });
    const keys = await deriveVaultKeys(await parseRecoveryCode(fresh));
    const payload = await openSnapshot(keys, copies[0]!.revisions[0]!.bytes);
    expect(payload.backup.accounts.map((x) => x.name)).toContain('From B');
    expect((await a.engine.listConflictCopies())).toHaveLength(1);
  });

  it('replaces the key normally when nothing else has changed', async () => {
    const { account, a, b } = await pair();
    const oldVault = account.vault()!.id;
    const fresh = await a.engine.replaceKey();
    expect(account.vault()!.id).not.toBe(oldVault);
    expect(await a.engine.recoveryCode()).toBe(fresh);
    await b.engine.joinVault(await parseRecoveryCode(fresh));
    expect(await names(b)).toEqual(['Checking']);
  });

  it('leaves a conflict copy that cannot be opened with the current key in place', async () => {
    const { account, a } = await conflicted();
    await a.engine.resolveConflict('this-device');
    const foreign = await deriveVaultKeys(generateVaultKey());
    const bytes = await sealSnapshot(foreign, {
      kind: 'meridian-sync-snapshot',
      payloadVersion: 1,
      createdAt: NOW.toISOString(),
      sequence: 0,
      backup: await a.store.backup.export(),
    });
    const alien = await account.client().createFile(`${CONFLICT_FILE_PREFIX}alien.msync`, bytes, { savedAt: NOW.toISOString(), source: 'this-device' });

    await a.engine.replaceKey();

    const ids = account.conflictCopies().map((f) => f.id);
    expect(ids).toContain(alien.id);
    expect(ids).toHaveLength(2);
  });

  it('removes what it created and keeps the old vault when another device uploads mid-replace', async () => {
    let armed = false;
    let created = false;
    let late: (() => Promise<void>) | null = null;
    const wrap = (drive: DriveApi): DriveApi => ({
      findVault: () => drive.findVault(),
      download: (id) => drive.download(id),
      updateFile: (id, bytes) => drive.updateFile(id, bytes),
      listRevisions: (id) => drive.listRevisions(id),
      downloadRevision: (id, rev) => drive.downloadRevision(id, rev),
      listConflictCopies: () => drive.listConflictCopies(),
      listLocks: () => drive.listLocks(),
      deleteFile: (id) => drive.deleteFile(id),
      createFile: async (...args) => {
        const file = await drive.createFile(...args);
        if (armed && args[0] === 'meridian-vault.msync') created = true;
        return file;
      },
      // The first head read after replaceKey created its files is the re-check before deleting.
      getFile: async (id) => {
        if (created && late !== null) {
          const run = late;
          late = null;
          await run();
        }
        return drive.getFile(id);
      },
    });
    const { account, a, b } = await conflicted(wrap);
    await a.engine.resolveConflict('this-device');
    await a.engine.sync();
    await b.engine.sync(); // B catches up, so its next sync is a plain upload
    const filesBefore = [...account.files.keys()].sort();
    const code = await a.engine.recoveryCode();
    late = async () => {
      await addAccount(b, 'acc-late', 'Late from B');
      // Model an older build, which ignores the replacement lock.
      const bytes = await sealSnapshot(await deriveVaultKeys(await parseRecoveryCode(code)), {
        kind: 'meridian-sync-snapshot', payloadVersion: 1, createdAt: NOW.toISOString(), sequence: 99,
        backup: await b.store.backup.export(),
      });
      await account.client().updateFile(account.vault()!.id, bytes);
    };
    armed = true;

    await expect(a.engine.replaceKey()).rejects.toThrow(/Sync first/);

    expect([...account.files.keys()].sort()).toEqual(filesBefore);
    expect(account.vault()!.revisions.length).toBeGreaterThan(1);
    expect(await a.engine.recoveryCode()).toBe(code);
  });

  it('removes what it created when a write fails before the old files are deleted', async () => {
    let fail = false;
    let creates = 0;
    const wrap = (drive: DriveApi): DriveApi => ({
      findVault: () => drive.findVault(),
      getFile: (id) => drive.getFile(id),
      download: (id) => drive.download(id),
      updateFile: (id, bytes) => drive.updateFile(id, bytes),
      listRevisions: (id) => drive.listRevisions(id),
      downloadRevision: (id, rev) => drive.downloadRevision(id, rev),
      listConflictCopies: () => drive.listConflictCopies(),
      listLocks: () => drive.listLocks(),
      deleteFile: (id) => drive.deleteFile(id),
      createFile: async (...args) => {
        if (fail) {
          creates += 1;
          if (creates === 2) throw new Error('disk full');
        }
        return drive.createFile(...args);
      },
    });
    const { account, a } = await conflicted(wrap);
    await a.engine.resolveConflict('this-device');
    const before = snapshot(account);
    const code = await a.engine.recoveryCode();
    fail = true;
    await expect(a.engine.replaceKey()).rejects.toThrow(/disk full/);
    expect(snapshot(account)).toEqual(before);
    expect(await a.engine.recoveryCode()).toBe(code);
  });

  describe('old conflict copies under the revoked key', () => {
    /** A drive whose deletes fail offline for any id in `failing`. */
    function failingDeletes(failing: Set<string>): (drive: DriveApi) => DriveApi {
      return (drive) => ({
        findVault: () => drive.findVault(),
        getFile: (id) => drive.getFile(id),
        download: (id) => drive.download(id),
        createFile: (...args) => drive.createFile(...args),
        updateFile: (id, bytes) => drive.updateFile(id, bytes),
        listRevisions: (id) => drive.listRevisions(id),
        downloadRevision: (id, rev) => drive.downloadRevision(id, rev),
        listConflictCopies: () => drive.listConflictCopies(),
        listLocks: () => drive.listLocks(),
        deleteFile: async (id) => {
          if (failing.has(id)) throw new DriveError('offline', 'delete failed');
          return drive.deleteFile(id);
        },
      });
    }

    it('keeps the ids when a delete fails, still returns the code, and removes them on the next sync', async () => {
      const failing = new Set<string>();
      const { account, a } = await conflicted(failingDeletes(failing));
      await a.engine.resolveConflict('this-device');
      const oldCopy = account.conflictCopies()[0]!.id;
      failing.add(oldCopy);

      const fresh = await a.engine.replaceKey();

      expect(fresh).toBeTypeOf('string');
      expect(account.files.has(oldCopy)).toBe(true);
      expect(a.engine.status().oldCopiesPending).toBe(true);
      expect((await a.storage.load()).pendingDeletes).toEqual([oldCopy]);

      failing.clear();
      await a.engine.sync();

      expect(account.files.has(oldCopy)).toBe(false);
      expect(a.engine.status().oldCopiesPending).toBe(false);
      expect((await a.storage.load()).pendingDeletes).toBeUndefined();
    });

    it('treats a not-found answer as done', async () => {
      const failing = new Set<string>();
      const { account, a } = await conflicted(failingDeletes(failing));
      await a.engine.resolveConflict('this-device');
      const oldCopy = account.conflictCopies()[0]!.id;
      failing.add(oldCopy);
      await a.engine.replaceKey();
      expect((await a.storage.load()).pendingDeletes).toEqual([oldCopy]);

      // Another device (or Drive) already removed it; the next delete says not-found.
      account.files.delete(oldCopy);
      failing.clear();
      await a.engine.sync();

      expect(a.engine.status().oldCopiesPending).toBe(false);
      expect((await a.storage.load()).pendingDeletes).toBeUndefined();
    });

    it('keeps an id that still fails on retry', async () => {
      const failing = new Set<string>();
      const { account, a } = await conflicted(failingDeletes(failing));
      await a.engine.resolveConflict('this-device');
      const oldCopy = account.conflictCopies()[0]!.id;
      failing.add(oldCopy);
      await a.engine.replaceKey();
      await a.engine.sync();
      expect(a.engine.status().oldCopiesPending).toBe(true);
      expect((await a.storage.load()).pendingDeletes).toEqual([oldCopy]);
    });

    it('refuses to turn off sync while an old copy still fails to delete, and keeps its id', async () => {
      const failing = new Set<string>();
      const { account, a } = await conflicted(failingDeletes(failing));
      await a.engine.resolveConflict('this-device');
      const oldCopy = account.conflictCopies()[0]!.id;
      failing.add(oldCopy);
      await a.engine.replaceKey();

      await expect(a.engine.turnOff()).rejects.toThrow(/still being removed/);

      expect((await a.storage.load()).pendingDeletes).toEqual([oldCopy]);
      expect((await a.storage.load()).vaultKey).toBeDefined();
      expect(a.engine.status().oldCopiesPending).toBe(true);
    });

    it('finishes the pending deletes when turning off sync, then turns off', async () => {
      const failing = new Set<string>();
      const { account, a } = await conflicted(failingDeletes(failing));
      await a.engine.resolveConflict('this-device');
      const oldCopy = account.conflictCopies()[0]!.id;
      failing.add(oldCopy);
      await a.engine.replaceKey();
      failing.clear();

      await a.engine.turnOff();

      expect(account.files.has(oldCopy)).toBe(false);
      expect((await a.storage.load()).vaultKey).toBeUndefined();
      expect((await a.storage.load()).pendingDeletes).toBeUndefined();
    });
  });
});
