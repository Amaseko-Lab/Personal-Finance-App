import { afterEach, expect, it, vi } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { LOCK_TIMEOUT_MS, SyncEngine, type SyncEngineOptions } from '../../sync/engine';
import { CONFLICT_FILE_PREFIX, LOCK_FILE_PREFIX, DriveError, VAULT_FILE_NAME } from '../../sync/drive';
import { deriveVaultKeys, openSnapshot, sealSnapshot } from '../../sync/envelope';
import { parseRecoveryCode } from '../../sync/recovery-code';
import { backupContentHash } from '../../sync/snapshot';
import { MemorySyncStateStorage } from '../../sync/state';
import { FakeDriveAccount } from './fake-drive';

const stores: Store[] = [];
const NOW = new Date('2026-10-25T12:00:00Z');
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(stores.splice(0).map((s) => s.close())); });

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}
async function device(account: FakeDriveAccount, options: Partial<SyncEngineOptions> = {}) {
  const store = await createMemoryStore();
  stores.push(store);
  const drive = account.client(), storage = new MemorySyncStateStorage();
  const config = {
    drive, storage, now: () => NOW, settle: async () => undefined,
    source: { exportSnapshot: () => store.backup.export(), restoreSnapshot: (b) => store.backup.restore(b) },
    ...options,
  } satisfies SyncEngineOptions;
  const engine = new SyncEngine(config);
  await engine.setToken({ accessToken: 'token', expiresAt: NOW.getTime() + 3_600_000 });
  return { store, engine, storage, drive, config };
}
type Device = Awaited<ReturnType<typeof device>>;
async function add(d: Device, name: string) { await d.store.accounts.create(createAccount({ id: name, name, type: 'checking' })); }
async function hash(d: Device) { return backupContentHash(await d.store.backup.export()); }
async function pair(options: Partial<SyncEngineOptions> = {}) {
  const account = new FakeDriveAccount();
  account.now = () => NOW;
  const a = await device(account, options);
  await add(a, 'Original');
  const key = await parseRecoveryCode(await a.engine.createVault());
  const b = await device(account);
  await b.engine.joinVault(key);
  return { account, a, b, key };
}
async function lock(account: FakeDriveAccount) {
  return account.client().createFile(`${LOCK_FILE_PREFIX}test.msync`, new Uint8Array(), { purpose: 'replace-key', holder: 'test' });
}
async function rawCopy(d: Device, key: Uint8Array) {
  const bytes = await sealSnapshot(await deriveVaultKeys(key), {
    kind: 'meridian-sync-snapshot', payloadVersion: 1, createdAt: NOW.toISOString(), sequence: 0, backup: await d.store.backup.export(),
  });
  return d.drive.createFile(`${CONFLICT_FILE_PREFIX}${crypto.randomUUID()}.msync`, bytes, { source: 'this-device' });
}
async function onlyNewKey(account: FakeDriveAccount, key: Uint8Array, old: Uint8Array) {
  const fresh = await deriveVaultKeys(key), revoked = await deriveVaultKeys(old);
  for (const f of account.files.values()) {
    expect(f.name.startsWith(LOCK_FILE_PREFIX)).toBe(false);
    const bytes = f.revisions.at(-1)!.bytes;
    await expect(openSnapshot(fresh, bytes)).resolves.toMatchObject({ kind: 'meridian-sync-snapshot' });
    await expect(openSnapshot(revoked, bytes)).rejects.toMatchObject({ code: 'wrong-key' });
  }
}

it('1. concurrent upload landing just before deletion stays pending and survives joining', async () => {
  const { account, a, b, key } = await pair();
  await add(b, 'Offline B');
  const entered = gate(), write = gate(), update = b.drive.updateFile.bind(b.drive);
  vi.spyOn(b.drive, 'updateFile').mockImplementation(async (...args) => { entered.release(); await write.promise; return update(...args); });
  const before = await b.storage.load(), upload = b.engine.sync();
  await entered.promise;
  account.before('deleteFile', async () => { write.release(); await upload; });
  const newKey = await parseRecoveryCode(await a.engine.replaceKey());
  expect(b.engine.status()).toMatchObject({ phase: 'waiting', pendingChanges: true });
  expect((await b.storage.load()).lastRevisionId).toBe(before.lastRevisionId);
  await onlyNewKey(account, newKey, key);
  await b.engine.sync();
  expect(b.engine.status().phase).toBe('key-changed');
  await b.engine.joinVault(newKey);
  const payload = await openSnapshot(await deriveVaultKeys(newKey), account.conflictCopies()[0]!.revisions[0]!.bytes);
  expect(payload.backup.accounts.map((x) => x.name)).toContain('Offline B');
});

it('2. upload before the lock makes R roll back with the old vault intact', async () => {
  const entered = gate(), write = gate();
  let upload!: Promise<void>;
  const { account, a, b, key } = await pair();
  await add(b, 'B');
  const update = b.drive.updateFile.bind(b.drive);
  vi.spyOn(b.drive, 'updateFile').mockImplementation(async (...args) => { entered.release(); await write.promise; return update(...args); });
  upload = b.engine.sync(); await entered.promise;
  const create = a.drive.createFile.bind(a.drive);
  vi.spyOn(a.drive, 'createFile').mockImplementation(async (...args) => {
    if (args[0].startsWith(LOCK_FILE_PREFIX)) { write.release(); await upload; }
    return create(...args);
  });
  const old = account.vault()!.id;
  await expect(a.engine.replaceKey()).rejects.toThrow(/Sync first/);
  expect([...account.files.keys()]).toEqual([old]);
  await expect(openSnapshot(await deriveVaultKeys(key), account.vault()!.revisions.at(-1)!.bytes)).resolves.toBeDefined();
});

// B pauses after its before-check. R's final head read releases the copy
// after the last sweep, before B can restore any local data.
async function lateCopy(deleteFails: boolean) {
  const p = await pair();
  const { a, b, account, key } = p;
  await add(b, 'Keep B');
  const entered = gate(), write = gate(), create = b.drive.createFile.bind(b.drive);
  let copyId = '';
  vi.spyOn(b.drive, 'createFile').mockImplementation(async (...args) => {
    entered.release(); await write.promise;
    const file = await create(...args); copyId = file.id; return file;
  });
  const remove = b.drive.deleteFile.bind(b.drive);
  vi.spyOn(b.drive, 'deleteFile').mockImplementation(async (id) => {
    if (deleteFails && id === copyId) throw new DriveError('offline', 'offline');
    return remove(id);
  });
  const localHash = await hash(b), join = b.engine.joinVault(key).catch((err: unknown) => err);
  await entered.promise;
  let writtenVault = false;
  const createR = a.drive.createFile.bind(a.drive), get = a.drive.getFile.bind(a.drive);
  vi.spyOn(a.drive, 'createFile').mockImplementation(async (...args) => {
    const file = await createR(...args);
    if (args[0] === VAULT_FILE_NAME) writtenVault = true;
    return file;
  });
  vi.spyOn(a.drive, 'getFile').mockImplementation(async (id) => {
    if (writtenVault && id === account.vault()!.id) { writtenVault = false; write.release(); await join; }
    return get(id);
  });
  const newKey = await parseRecoveryCode(await a.engine.replaceKey());
  expect(await join).toBeInstanceOf(Error);
  expect(b.engine.status().phase).toBe('waiting');
  expect(await hash(b)).toBe(localHash);
  return { ...p, newKey, copyId };
}
it('3. conflict copy after the last sweep is deleted before B restores anything', async () => {
  const { account, newKey, key } = await lateCopy(false);
  await onlyNewKey(account, newKey, key);
});
it('4. failed post-fence deletion is saved and retried on B next sync', async () => {
  const { account, b, copyId } = await lateCopy(true);
  expect((await b.storage.load()).pendingDeletes).toEqual([copyId]);
  expect(account.files.has(copyId)).toBe(true);
  vi.mocked(b.drive.deleteFile).mockRestore();
  await b.engine.sync();
  expect(account.files.has(copyId)).toBe(false);
  expect((await b.storage.load()).pendingDeletes).toBeUndefined();
  expect(b.engine.status().phase).toBe('key-changed');
});
it('5. copy landing between the initial list and sweep is re-encrypted', async () => {
  const { account, a, b, key } = await pair();
  await add(b, 'Swept B');
  let oldCopy = '';
  const create = a.drive.createFile.bind(a.drive);
  vi.spyOn(a.drive, 'createFile').mockImplementation(async (...args) => {
    const file = await create(...args);
    if (args[0] === VAULT_FILE_NAME) oldCopy = (await rawCopy(b, key)).id;
    return file;
  });
  const fresh = await parseRecoveryCode(await a.engine.replaceKey());
  expect(account.files.has(oldCopy)).toBe(false);
  expect(account.conflictCopies()).toHaveLength(1);
  const copy = await openSnapshot(await deriveVaultKeys(fresh), account.conflictCopies()[0]!.revisions[0]!.bytes);
  expect(copy.backup.accounts.map((x) => x.name)).toContain('Swept B');
  await onlyNewKey(account, fresh, key);
});
it('6. live lock blocks sync, resolve, restore and join without writes or local changes; each retries', async () => {
  for (const action of ['sync', 'resolve', 'restore', 'join', 'missing'] as const) {
    const { account, a, b, key } = await pair();
    await add(b, 'Local B');
    const copy = await rawCopy(a, key);
    if (action === 'resolve') {
      await add(a, 'Remote A'); await a.engine.sync(); await b.engine.sync();
      expect(b.engine.status().phase).toBe('conflict');
    }
    if (action === 'missing') account.files.delete(account.vault()!.id);
    const local = await hash(b), state = await b.storage.load(), held = await lock(account), start = account.calls.length;
    const run = () => action === 'resolve' ? b.engine.resolveConflict('other-device')
      : action === 'restore' ? b.engine.restoreConflictCopy(copy.id)
      : action === 'join' ? b.engine.joinVault(key) : b.engine.sync();
    await run().catch(() => undefined);
    expect(b.engine.status()).toMatchObject({ phase: 'waiting', message: 'Another device is replacing the recovery code. Sync will continue when it finishes.' });
    expect(account.calls.slice(start).filter((c) => ['createFile', 'updateFile'].includes(c))).toEqual([]);
    expect(await hash(b)).toBe(local);
    expect(await b.storage.load()).toEqual(state);
    await account.client().deleteFile(held.id);
    await run(); await b.engine.sync();
    expect(b.engine.status().phase).toBe('synced');
  }
});
it('7. abandoned locks are deleted; a lock just under ten minutes blocks', async () => {
  const { account, b } = await pair();
  await add(b, 'B');
  account.now = () => new Date(NOW.getTime() - LOCK_TIMEOUT_MS + 1);
  const held = await lock(account);
  await b.engine.sync();
  expect(b.engine.status().phase).toBe('waiting');
  account.files.get(held.id)!.createdTime = new Date(NOW.getTime() - LOCK_TIMEOUT_MS).toISOString();
  await b.engine.sync();
  expect(account.files.has(held.id)).toBe(false);
  expect(b.engine.status().phase).toBe('synced');
});
it('8. R refuses deletion after five minutes even with its lock still present', async () => {
  let elapsed = 0;
  const { account, a } = await pair({ elapsedNow: () => elapsed, settle: async () => { elapsed = LOCK_TIMEOUT_MS / 2; } });
  const old = account.vault()!.id;
  await expect(a.engine.replaceKey()).rejects.toThrow(/too long/);
  expect([...account.files.keys()]).toEqual([old]);
  expect((await a.storage.load()).replaceIntent).toBeUndefined();
});
it('9. two replacers concurrently creating locks select the older and remove the loser', async () => {
  const { account, a, b } = await pair();
  const bCreated = gate(), releaseB = gate(), createB = b.drive.createFile.bind(b.drive);
  vi.spyOn(b.drive, 'createFile').mockImplementation(async (...args) => {
    const file = await createB(...args);
    if (args[0].startsWith(LOCK_FILE_PREFIX)) { bCreated.release(); await releaseB.promise; }
    return file;
  });
  const createA = a.drive.createFile.bind(a.drive);
  let runB!: Promise<unknown>;
  vi.spyOn(a.drive, 'createFile').mockImplementation(async (...args) => {
    if (args[0].startsWith(LOCK_FILE_PREFIX)) {
      runB = b.engine.replaceKey().catch((err: unknown) => err);
      await bCreated.promise;
      const file = await createA(...args);
      releaseB.release(); return file;
    }
    return createA(...args);
  });
  await expect(a.engine.replaceKey()).rejects.toThrow(/Another device/);
  expect(await runB).toBeTypeOf('string');
  expect([...account.files.values()].filter((f) => f.name.startsWith(LOCK_FILE_PREFIX))).toEqual([]);
});
it('10. crashes around write-ahead deletion and final state save recover on reload', async () => {
  for (const step of ['before-delete', 'after-delete', 'state-save'] as const) {
    const { account, a, key } = await pair();
    const old = account.vault()!.id, remove = a.drive.deleteFile.bind(a.drive);
    if (step !== 'state-save') {
      vi.spyOn(a.drive, 'deleteFile').mockImplementation(async (id) => {
        if (id !== old) return remove(id);
        if (step === 'after-delete') await remove(id);
        throw new DriveError('offline', 'connection lost');
      });
    } else {
      const save = a.storage.save.bind(a.storage);
      vi.spyOn(a.storage, 'save').mockImplementation(async (state) => {
        if (state.replaceIntent === undefined && state.vaultFileId !== old) throw new Error('power lost');
        await save(state);
      });
    }
    await expect(a.engine.replaceKey()).rejects.toThrow();
    const intent = (await a.storage.load()).replaceIntent!;
    expect(intent).toBeDefined();
    expect(JSON.stringify(await a.store.backup.export())).not.toContain('replaceIntent');
    vi.restoreAllMocks();
    const reloaded = new SyncEngine(a.config);
    await reloaded.load();
    expect((await a.storage.load()).replaceIntent).toBeUndefined();
    expect(account.files.has(intent.lockId)).toBe(false);
    if (step === 'before-delete') {
      expect(await parseRecoveryCode(await reloaded.recoveryCode())).toEqual(key);
      expect([...account.files.keys()]).toEqual([old]);
    } else {
      expect(await parseRecoveryCode(await reloaded.recoveryCode())).toEqual(intent.newKey);
      await onlyNewKey(account, intent.newKey, key);
      await reloaded.sync(); expect(reloaded.status().phase).toBe('synced');
    }
  }
});
it('11. offline device retries pending deletes, reports key-changed, and preserves edits on join', async () => {
  const { account, a, b, key } = await pair();
  await add(b, 'Offline edits');
  const obsolete = await rawCopy(b, key);
  await b.storage.save({ ...await b.storage.load(), pendingDeletes: [obsolete.id] });
  const offline = new SyncEngine(b.config), fresh = await parseRecoveryCode(await a.engine.replaceKey());
  await offline.sync();
  expect((await b.storage.load()).pendingDeletes).toBeUndefined();
  expect(offline.status().phase).toBe('key-changed');
  expect((await b.store.accounts.list()).map((x) => x.name)).toContain('Offline edits');
  await offline.joinVault(fresh);
  const keys = await deriveVaultKeys(fresh);
  const copies = await Promise.all(account.conflictCopies().map((f) => openSnapshot(keys, f.revisions[0]!.bytes)));
  expect(copies.some((c) => c.backup.accounts.some((x) => x.name === 'Offline edits'))).toBe(true);
});

it.each(['upload', 'copy'] as const)('a failed %s post-write list is fenced conservatively', async (kind) => {
  const { account, b, key } = await pair();
  await add(b, 'Unsynced');
  const before = await b.storage.load(), local = await hash(b);
  const op = kind === 'upload' ? 'updateFile' : 'createFile';
  account.before(op, async () => {
    account.before('listLocks', async () => { throw new DriveError('offline', 'offline'); });
  });
  if (kind === 'upload') await b.engine.sync();
  else await expect(b.engine.joinVault(key)).rejects.toThrow(/Another device/);
  expect(b.engine.status().phase).toBe('waiting');
  expect((await b.storage.load()).lastRevisionId).toBe(before.lastRevisionId);
  expect(await hash(b)).toBe(local);
  if (kind === 'copy') expect(account.conflictCopies()).toHaveLength(0);
  else expect(b.engine.status().pendingChanges).toBe(true);
});

it('rolls back after three sweep passes that keep finding new copies', async () => {
  const { account, a, b, key } = await pair();
  const list = a.drive.listConflictCopies.bind(a.drive);
  let calls = 0;
  vi.spyOn(a.drive, 'listConflictCopies').mockImplementation(async () => {
    if (calls++ > 0) await rawCopy(b, key);
    return list();
  });
  const old = account.vault()!.id;
  await expect(a.engine.replaceKey()).rejects.toThrow(/still saving copies/);
  expect(calls).toBe(4); // initial list and three sweep passes
  expect(account.vault()!.id).toBe(old);
  expect([...account.files.values()].every((f) => f.appProperties?.replaceLock === undefined)).toBe(true);
  expect([...account.files.values()].some((f) => f.name.startsWith(LOCK_FILE_PREFIX))).toBe(false);
});

it.each(['lock-gone', 'storage-delay'] as const)('does not delete the old vault after %s at the write-ahead save', async (kind) => {
  let elapsed = 0;
  const { account, a } = await pair({ elapsedNow: () => elapsed });
  const old = account.vault()!.id, save = a.storage.save.bind(a.storage);
  vi.spyOn(a.storage, 'save').mockImplementation(async (state) => {
    await save(state);
    if (state.replaceIntent !== undefined) {
      if (kind === 'lock-gone') account.files.delete(state.replaceIntent.lockId);
      else elapsed = LOCK_TIMEOUT_MS / 2;
    }
  });
  await expect(a.engine.replaceKey()).rejects.toThrow();
  expect(account.files.has(old)).toBe(true);
  vi.restoreAllMocks();
  await new SyncEngine(a.config).load();
  expect([...account.files.keys()]).toEqual([old]);
});

it('leaves orphaned tagged copies alone during ordinary pruning', async () => {
  const { account, a, b, key } = await pair();
  const orphan = await rawCopy(a, key);
  account.files.get(orphan.id)!.appProperties = { replaceLock: 'lost-device-lock' };
  for (let i = 0; i < 10; i += 1) await rawCopy(a, key);
  await add(b, 'B');
  await b.engine.joinVault(key);
  expect(account.files.has(orphan.id)).toBe(true);
});

it('fences a copy whose response arrives after replacement and lock removal', async () => {
  const { account, a, b, key } = await pair();
  await add(b, 'Keep B');
  const entering = gate(), write = gate(), landed = gate(), response = gate();
  const create = b.drive.createFile.bind(b.drive);
  vi.spyOn(b.drive, 'createFile').mockImplementation(async (...args) => {
    entering.release(); await write.promise;
    const file = await create(...args); landed.release(); await response.promise; return file;
  });
  const before = await hash(b), join = b.engine.joinVault(key).catch((err: unknown) => err);
  await entering.promise;
  account.before('deleteFile', async () => { write.release(); await landed.promise; });
  const fresh = await parseRecoveryCode(await a.engine.replaceKey());
  response.release();
  expect(await join).toBeInstanceOf(Error);
  expect(b.engine.status().phase).toBe('waiting');
  expect(await hash(b)).toBe(before);
  await onlyNewKey(account, fresh, key);
});

it('loads an interrupted replacement with an expired token, then accepts sign-in and recovers', async () => {
  const { account, a } = await pair();
  const old = account.vault()!.id, remove = a.drive.deleteFile.bind(a.drive);
  vi.spyOn(a.drive, 'deleteFile').mockImplementation(async (id) => {
    await remove(id);
    if (id === old) throw new DriveError('offline', 'lost response');
  });
  await expect(a.engine.replaceKey()).rejects.toThrow();
  vi.restoreAllMocks();
  const state = await a.storage.load(), newKey = state.replaceIntent!.newKey;
  await a.storage.save({ ...state, token: { accessToken: 'expired', expiresAt: 0 } });
  const get = a.drive.getFile.bind(a.drive);
  vi.spyOn(a.drive, 'getFile').mockImplementation(async (id) => {
    if ((await a.storage.load()).token?.accessToken !== 'fresh') throw new DriveError('auth', 'sign in');
    return get(id);
  });
  const reloaded = new SyncEngine(a.config);
  await expect(reloaded.load()).resolves.toBeUndefined();
  expect(reloaded.status().phase).toBe('needs-sign-in');
  await reloaded.setToken({ accessToken: 'fresh', expiresAt: NOW.getTime() + 3_600_000 });
  await reloaded.sync();
  expect((await a.storage.load()).replaceIntent).toBeUndefined();
  expect(await parseRecoveryCode(await reloaded.recoveryCode())).toEqual(newKey);
});
