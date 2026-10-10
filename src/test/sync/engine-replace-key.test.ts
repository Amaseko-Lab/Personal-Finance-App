import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { SyncEngine } from '../../sync/engine';
import { deriveVaultKeys, openSnapshot } from '../../sync/envelope';
import { parseRecoveryCode } from '../../sync/recovery-code';
import { MemorySyncStateStorage } from '../../sync/state';
import { FakeDriveAccount } from './fake-drive';

const NOW = new Date('2026-10-08T09:00:00.000Z');

interface Device {
  readonly store: Store;
  readonly engine: SyncEngine;
}

const opened: Store[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((s) => s.close()));
});

async function device(account: FakeDriveAccount): Promise<Device> {
  const store = await createMemoryStore();
  opened.push(store);
  const engine = new SyncEngine({
    source: { exportSnapshot: () => store.backup.export(), restoreSnapshot: (backup) => store.backup.restore(backup) },
    drive: account.client(),
    storage: new MemorySyncStateStorage(),
    now: () => NOW,
  });
  await engine.setToken({ accessToken: 'token', expiresAt: NOW.getTime() + 3_600_000 }, 'me@example.com');
  return { store, engine };
}

async function addAccount(d: Device, id: string, name: string): Promise<void> {
  await d.store.accounts.create(createAccount({ id, name, type: 'checking' }));
}

async function names(d: Device): Promise<string[]> {
  return (await d.store.accounts.list()).map((a) => a.name);
}

async function pair(): Promise<{ account: FakeDriveAccount; a: Device; b: Device }> {
  const account = new FakeDriveAccount();
  const a = await device(account);
  await addAccount(a, 'acc-1', 'Checking');
  const code = await a.engine.createVault();
  const b = await device(account);
  await b.engine.joinVault(await parseRecoveryCode(code));
  return { account, a, b };
}

/** Both devices change data; B syncs first, then A syncs and meets a conflict. */
async function conflicted(): Promise<{ account: FakeDriveAccount; a: Device; b: Device }> {
  const p = await pair();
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

    const fresh = await a.engine.replaceKey();

    const copies = account.conflictCopies();
    expect(copies).toHaveLength(1);
    expect(oldIds).not.toContain(copies[0]!.id);
    expect(copies[0]!.appProperties).toEqual(props);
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
});
