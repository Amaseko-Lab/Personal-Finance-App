import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { SyncEngine } from '../../sync/engine';
import { MemorySyncStateStorage } from '../../sync/state';
import { FakeDriveAccount } from './fake-drive';

/**
 * A tab that handed the database over aborts its sync engine. An in-flight
 * sync must stop between steps and must not record sync state: the shared
 * IndexedDB state now belongs to the tab that took over.
 */

const NOW = new Date('2026-10-08T09:00:00.000Z');
const opened: Store[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((s) => s.close()));
});

async function setup(abortAfter?: 'export' | 'upload') {
  const store = await createMemoryStore();
  opened.push(store);
  const account = new FakeDriveAccount();
  const storage = new MemorySyncStateStorage();
  const abort = new AbortController();
  const drive = account.client();
  let armed = false;
  const engine = new SyncEngine({
    source: {
      exportSnapshot: async () => {
        const snapshot = await store.backup.export();
        if (armed && abortAfter === 'export') abort.abort();
        return snapshot;
      },
      restoreSnapshot: (backup) => store.backup.restore(backup),
    },
    drive: Object.create(drive, {
      updateFile: {
        value: async (...args: Parameters<typeof drive.updateFile>) => {
          const result = await drive.updateFile(...args);
          if (armed && abortAfter === 'upload') abort.abort();
          return result;
        },
      },
    }) as typeof drive,
    storage,
    now: () => NOW,
    signal: abort.signal,
  });
  await engine.setToken({ accessToken: 'token', expiresAt: NOW.getTime() + 3_600_000 }, 'me@example.com');
  await store.accounts.create(createAccount({ id: 'a1', name: 'Checking', type: 'checking' }));
  await engine.createVault();
  await store.accounts.create(createAccount({ id: 'a2', name: 'Savings', type: 'checking' }));
  const before = await storage.load();
  armed = true;
  return { engine, storage, account, abort, before };
}

describe('sync engine — abort after a handover', () => {
  it('stops after the export and leaves the stored sync state untouched', async () => {
    const { engine, storage, account, before } = await setup('export');
    const calls = account.calls.length;
    await engine.sync();
    expect(await storage.load()).toEqual(before);
    expect(account.calls.length).toBe(calls); // nothing was sent to Drive
    expect(engine.status().phase).not.toBe('error');
  });

  it('skips markSynced when aborted while an upload is in flight', async () => {
    const { engine, storage, before } = await setup('upload');
    await engine.sync();
    const after = await storage.load();
    expect(after.lastRevisionId).toBe(before.lastRevisionId);
    expect(after.lastSyncedHash).toBe(before.lastSyncedHash);
    expect(after.lastSequence).toBe(before.lastSequence);
  });

  it('does nothing at all once aborted before a sync starts', async () => {
    const { engine, storage, account, abort, before } = await setup();
    abort.abort();
    const calls = account.calls.length;
    await engine.sync();
    expect(account.calls.length).toBe(calls);
    expect(await storage.load()).toEqual(before);
  });

  it('an engine whose signal is never aborted syncs as before', async () => {
    const { engine, storage, before } = await setup();
    await engine.sync();
    expect((await storage.load()).lastRevisionId).not.toBe(before.lastRevisionId);
  });
});