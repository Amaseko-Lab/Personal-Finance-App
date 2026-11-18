import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { createTransaction } from '../../domain/ledger/transaction';
import { DriveError } from '../../sync/drive';
import { EnvelopeError } from '../../sync/envelope';
import { SyncEngine, type SyncStatus } from '../../sync/engine';
import { parseRecoveryCode } from '../../sync/recovery-code';
import { MemorySyncStateStorage } from '../../sync/state';
import { FakeDriveAccount } from './fake-drive';
import { money } from '../store/fixtures';
import { createCategory } from '../../domain/categorization/category';
import { parseQif } from '../../import';
import { categorizeTransaction } from '../../app/transactions/categorization-commands';
import { commitImport, createQifImportPreview } from '../../app/transactions/import-commands';

const HOUR = 3_600_000;
const NOW = new Date('2026-10-08T09:00:00.000Z');

interface Device {
  readonly store: Store;
  readonly engine: SyncEngine;
  readonly storage: MemorySyncStateStorage;
  replaced: number;
}

const opened: Store[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(opened.splice(0).map((s) => s.close()));
});

async function device(account: FakeDriveAccount, signedIn = true): Promise<Device> {
  const store = await createMemoryStore();
  opened.push(store);
  const storage = new MemorySyncStateStorage();
  const self: Device = {
    store,
    storage,
    replaced: 0,
    engine: new SyncEngine({
      source: { exportSnapshot: () => store.backup.export(), restoreSnapshot: (backup) => store.backup.restore(backup) },
      drive: account.client(),
      storage,
      now: () => NOW,
      onDataReplaced: () => {
        self.replaced += 1;
      },
    }),
  };
  if (signedIn) await self.engine.setToken({ accessToken: 'token', expiresAt: NOW.getTime() + HOUR }, 'me@example.com');
  return self;
}

async function addAccount(d: Device, id: string, name = id): Promise<void> {
  await d.store.accounts.create(createAccount({ id, name, type: 'checking' }));
}

async function addSpend(d: Device, id: string, accountId: string, amount: string): Promise<void> {
  await d.store.transactions.create(createTransaction({ id, accountId, date: '2026-10-01', amount: money(amount), kind: 'expense', categoryId: 'c' }));
}

async function names(d: Device): Promise<string[]> {
  return (await d.store.accounts.list()).map((a) => a.name);
}

function phase(d: Device): SyncStatus['phase'] {
  return d.engine.status().phase;
}

/** Two devices sharing one synced vault: A created it, B joined. */
async function pair(): Promise<{ account: FakeDriveAccount; a: Device; b: Device }> {
  const account = new FakeDriveAccount();
  const a = await device(account);
  await addAccount(a, 'acc-1', 'Checking');
  const code = await a.engine.createVault();
  const b = await device(account);
  await b.engine.joinVault(await parseRecoveryCode(code));
  return { account, a, b };
}

describe('sync engine — setup', () => {
  it('starts off, then setup once signed in, with no network use', async () => {
    const account = new FakeDriveAccount();
    const d = await device(account, false);
    await d.engine.load();
    expect(phase(d)).toBe('off');
    await d.engine.setToken({ accessToken: 't', expiresAt: NOW.getTime() + HOUR });
    expect(phase(d)).toBe('setup');
    await d.engine.sync();
    expect(account.calls).toEqual([]);
  });

  it('creates a vault from this device and lets a second device join with the code', async () => {
    const { account, a, b } = await pair();
    expect(account.vault()).toBeDefined();
    expect(await names(b)).toEqual(['Checking']);
    expect(b.replaced).toBe(1);
    expect(phase(a)).toBe('synced');
    expect(phase(b)).toBe('synced');
    expect(await b.engine.recoveryCode()).toBe(await a.engine.recoveryCode());
  });

  it('refuses to create a second vault in the same account', async () => {
    const { account } = await pair();
    const c = await device(account);
    expect(await c.engine.hasCloudVault()).toBe(true);
    await expect(c.engine.createVault()).rejects.toThrow(/already has/);
  });

  it('rejects a code from another sync without changing local data', async () => {
    const { account } = await pair();
    const c = await device(account);
    await addAccount(c, 'mine', 'Mine');
    const other = new FakeDriveAccount();
    const stranger = await device(other);
    const wrong = await stranger.engine.createVault();
    await expect(c.engine.joinVault(await parseRecoveryCode(wrong))).rejects.toSatisfy(
      (err: unknown) => err instanceof EnvelopeError && err.code === 'wrong-key',
    );
    expect(await names(c)).toEqual(['Mine']);
    expect(c.engine.isSetUp).toBe(false);
  });

  it('keeps a joining device’s own data as a conflict copy', async () => {
    const { account, a } = await pair();
    const c = await device(account);
    await addAccount(c, 'mine', 'Mine');
    await c.engine.joinVault(await parseRecoveryCode(await a.engine.recoveryCode()));
    expect(await names(c)).toEqual(['Checking']);
    expect(account.conflictCopies()).toHaveLength(1);
    expect(account.conflictCopies()[0]!.appProperties).toMatchObject({ source: 'this-device' });
  });
});

describe('sync engine — keeping devices in step', () => {
  it('uploads a change and the other device applies it', async () => {
    const { a, b } = await pair();
    await addAccount(a, 'acc-2', 'Savings');
    await a.engine.sync();
    await b.engine.sync();
    expect(await names(b)).toEqual(['Checking', 'Savings']);
    expect(b.replaced).toBe(2);
    expect(phase(b)).toBe('synced');
  });

  it('does not upload when nothing changed', async () => {
    const { account, a } = await pair();
    const before = account.vault()!.revisions.length;
    await a.engine.sync();
    await a.engine.sync();
    expect(account.vault()!.revisions.length).toBe(before);
  });

  it('a later change on the other device flows back', async () => {
    const { a, b } = await pair();
    await addSpend(b, 't-1', 'acc-1', '-12.50');
    await b.engine.sync();
    await a.engine.sync();
    expect((await a.store.transactions.list()).map((t) => t.id)).toEqual(['t-1']);
  });

  it('asks when both devices changed, and keeping this device saves the other as a conflict copy', async () => {
    const { account, a, b } = await pair();
    await addAccount(a, 'from-a', 'From A');
    await a.engine.sync();
    await addAccount(b, 'from-b', 'From B');
    await b.engine.sync();
    expect(phase(b)).toBe('conflict');
    expect(b.engine.status().conflict).toMatchObject({ kind: 'diverged', otherCounts: { accounts: 2 }, thisCounts: { accounts: 2 } });
    expect(await names(b)).toEqual(['Checking', 'From B']); // nothing replaced while asking

    await b.engine.resolveConflict('this-device');
    expect(phase(b)).toBe('synced');
    expect(account.conflictCopies()).toHaveLength(1);
    await a.engine.sync();
    expect(await names(a)).toEqual(['Checking', 'From B']);

    const copies = await a.engine.listConflictCopies();
    expect(copies).toEqual([expect.objectContaining({ source: 'other-device' })]);
    await a.engine.restoreConflictCopy(copies[0]!.id);
    expect(await names(a)).toEqual(['Checking', 'From A']);
    // Restore completion now precedes its background sync. Wait for that
    // upload before asking the other device to download it.
    await a.engine.sync();
    await b.engine.sync();
    expect(await names(b)).toEqual(['Checking', 'From A']);
  });

  it('keeping the other device’s data replaces this device and keeps its own as a copy', async () => {
    const { account, a, b } = await pair();
    await addAccount(a, 'from-a', 'From A');
    await a.engine.sync();
    await addAccount(b, 'from-b', 'From B');
    await b.engine.sync();
    await b.engine.resolveConflict('other-device');
    expect(await names(b)).toEqual(['Checking', 'From A']);
    expect(phase(b)).toBe('synced');
    expect(account.conflictCopies()[0]!.appProperties).toMatchObject({ source: 'this-device' });
  });

  it('keeping the other device’s copy works when it holds a categorized imported transaction', async () => {
    const { a, b } = await pair();
    await a.store.categories.create(createCategory({ id: 'food', name: 'Food' }));
    const preview = await createQifImportPreview(a.store, {
      parsed: parseQif('!Type:Bank\nD01/05/2026\nT-12.50\nPGrocer\n^\n'),
      accountId: 'acc-1',
      dateOrder: 'month-first',
    });
    const batch = await commitImport(a.store, preview, 'r.qif', { id: () => 'imp-1', now: () => 1_700_000_000_000 });
    const [row] = await a.store.importBatches.listRows(batch.id);
    await categorizeTransaction(a.store, (await a.store.transactions.get(row!.transactionId))!, 'food');
    await a.engine.sync();
    await addAccount(b, 'from-b', 'From B');
    await b.engine.sync();
    await b.engine.resolveConflict('other-device');
    expect(phase(b)).toBe('synced');
    expect((await b.store.transactions.get(row!.transactionId))!.categoryId).toBe('food');
  });

  it.each(['this-device', 'other-device'] as const)(
    'keeps sequences rising after a conflict is resolved (%s), so the other device sees no false conflict',
    async (keep) => {
      const { a, b } = await pair();
      // B uploads several times, so its sequence runs ahead of A's.
      for (const id of ['b-1', 'b-2', 'b-3']) {
        await addAccount(b, id, `From ${id}`);
        await b.engine.sync();
      }
      await addAccount(a, 'from-a', 'From A');
      await a.engine.sync();
      expect(phase(a)).toBe('conflict');
      const otherSequence = (await b.storage.load()).lastSequence ?? 0;
      expect(otherSequence).toBeGreaterThan((await a.storage.load()).lastSequence ?? 0);

      await a.engine.resolveConflict(keep);
      expect(phase(a)).toBe('synced');
      expect((await a.storage.load()).lastSequence ?? 0).toBeGreaterThanOrEqual(otherSequence);

      // A makes another change and uploads; B syncs and must not see a conflict.
      await addAccount(a, 'after', 'After');
      await a.engine.sync();
      await b.engine.sync();
      expect(phase(b)).toBe('synced');
      expect(await names(b)).toEqual(await names(a));
    },
  );

  it('notices an upload that crossed another device’s upload', async () => {
    const { account, a, b } = await pair();
    await addAccount(a, 'from-a', 'From A');
    await addAccount(b, 'from-b', 'From B');
    account.beforeNextUpdate = () => b.engine.sync();
    await a.engine.sync();
    expect(phase(b)).toBe('synced');
    expect(phase(a)).toBe('conflict');
    expect(a.engine.status().conflict?.kind).toBe('raced');
    await a.engine.resolveConflict('other-device');
    expect(await names(a)).toEqual(['Checking', 'From B']);
    await b.engine.sync();
    expect(await names(b)).toEqual(['Checking', 'From B']);
    expect(account.conflictCopies()).toHaveLength(1);
  });

  it('never applies an older cloud copy over a newer one', async () => {
    const { account, a, b } = await pair();
    await addAccount(a, 'acc-2', 'Savings');
    await a.engine.sync();
    await b.engine.sync();
    expect(await names(b)).toEqual(['Checking', 'Savings']);
    // Someone puts the first snapshot back as the newest revision.
    const vault = account.vault()!;
    vault.revisions.push({ ...vault.revisions[0]!, id: account.nextId('rev') });
    await b.engine.sync();
    expect(phase(b)).toBe('conflict');
    expect(b.engine.status().conflict?.kind).toBe('older-cloud');
    expect(await names(b)).toEqual(['Checking', 'Savings']);
    await b.engine.resolveConflict('this-device');
    await a.engine.sync();
    expect(await names(a)).toEqual(['Checking', 'Savings']);
    expect(phase(a)).toBe('synced');
  });

  it('re-creates the cloud copy when it was deleted', async () => {
    const { account, a } = await pair();
    account.files.delete(account.vault()!.id);
    await a.engine.sync();
    expect(account.vault()).toBeDefined();
    expect(phase(a)).toBe('synced');
  });
});

describe('sync engine — failures', () => {
  it('resolves a completed conflict-copy restore even if the follow-up sync rejects', async () => {
    const { account, a } = await pair();
    const c = await device(account);
    await addAccount(c, 'saved', 'Saved copy');
    await c.engine.joinVault(await parseRecoveryCode(await a.engine.recoveryCode()));
    const copy = (await a.engine.listConflictCopies())[0]!;
    const sync = vi.spyOn(a.engine, 'sync').mockRejectedValue(new Error('Sync state could not be saved.'));
    await expect(a.engine.restoreConflictCopy(copy.id)).resolves.toBeUndefined();
    expect(sync).toHaveBeenCalledOnce();
    expect(await names(a)).toEqual(['Saved copy']);
    expect(a.replaced).toBe(1);
    expect(account.conflictCopies()).toHaveLength(2);
    expect(a.engine.status()).toMatchObject({ phase: 'error', message: 'Sync state could not be saved.' });
  });

  it('needs sign-in when the token expired, without calling Google', async () => {
    const { account, a } = await pair();
    await a.engine.setToken({ accessToken: 'old', expiresAt: NOW.getTime() + 30_000 });
    const calls = account.calls.length;
    await a.engine.sync();
    expect(phase(a)).toBe('needs-sign-in');
    expect(account.calls.length).toBe(calls);
  });

  it('forgets a token Google rejects', async () => {
    const { account, a } = await pair();
    account.failure = new DriveError('auth', 'expired', 401);
    await a.engine.sync();
    expect(phase(a)).toBe('needs-sign-in');
    expect((await a.storage.load()).token).toBeUndefined();
  });

  it('reports offline with pending changes and catches up later', async () => {
    const { account, a, b } = await pair();
    await addAccount(a, 'acc-2', 'Savings');
    account.failure = new DriveError('offline', 'offline');
    await a.engine.sync();
    expect(a.engine.status()).toMatchObject({ phase: 'offline', pendingChanges: true });
    account.failure = null;
    await a.engine.sync();
    expect(phase(a)).toBe('synced');
    await b.engine.sync();
    expect(await names(b)).toEqual(['Checking', 'Savings']);
  });

  it('tells other devices when the recovery code was replaced', async () => {
    const { a, b } = await pair();
    const fresh = await a.engine.replaceKey();
    expect(fresh).not.toBe(await b.engine.recoveryCode());
    await b.engine.sync();
    expect(phase(b)).toBe('key-changed');
    await b.engine.joinVault(await parseRecoveryCode(fresh));
    expect(phase(b)).toBe('synced');
  });

  it('turning off keeps local data and the cloud copy', async () => {
    const { account, a } = await pair();
    await a.engine.turnOff();
    expect(phase(a)).toBe('off');
    expect(await names(a)).toEqual(['Checking']);
    expect(account.vault()).toBeDefined();
  });
});
