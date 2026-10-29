// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEffect, useState, type ReactElement } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { SyncEngine, type SyncStatus } from '../../sync/engine';
import { MemorySyncStateStorage } from '../../sync/state';
import { SyncContext } from '../../app/sync/SyncProvider';
import { SyncPanel } from '../../app/sync/SyncPanel';
import { SyncConflictDialog } from '../../app/sync/SyncConflictDialog';
import { FakeDriveAccount } from '../sync/fake-drive';
import { DriveError } from '../../sync/drive';
import { parseRecoveryCode } from '../../sync/recovery-code';
import { DataRevisionProvider, useDataInvalidation, useDataRevision } from '../../app/store/data-revision';

const HOUR = 3_600_000;
const stores: Store[] = [];
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await Promise.all(stores.splice(0).map((s) => s.close()));
});

async function makeEngine(account: FakeDriveAccount, signedIn = true, onDataReplaced?: () => void): Promise<{ engine: SyncEngine; store: Store }> {
  const store = await createMemoryStore();
  stores.push(store);
  const engine = new SyncEngine({
    source: { exportSnapshot: () => store.backup.export(), restoreSnapshot: (b) => store.backup.restore(b) },
    drive: account.client(),
    storage: new MemorySyncStateStorage(),
    ...(onDataReplaced !== undefined ? { onDataReplaced } : {}),
  });
  if (signedIn) await engine.setToken({ accessToken: 't', expiresAt: Date.now() + HOUR }, 'me@example.com');
  return { engine, store };
}

function Harness({ engine, configured = true }: { readonly engine: SyncEngine | null; readonly configured?: boolean }): ReactElement {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  useEffect(() => (engine === null ? undefined : engine.subscribe(setStatus)), [engine]);
  return (
    <SyncContext.Provider value={{ configured, engine, status, signInError: null, clearSignInError: () => undefined }}>
      <SyncPanel />
      {engine !== null && status?.conflict != null && <SyncConflictDialog engine={engine} conflict={status.conflict} />}
    </SyncContext.Provider>
  );
}

describe('Settings → Sync', () => {
  it('starts with a plain-words status row', async () => {
    const { engine } = await makeEngine(new FakeDriveAccount());
    render(<Harness engine={engine} />);
    expect((await screen.findByTestId('sync-status-row')).textContent).toContain('Not set up yet');
  });

  it('shows the waiting message in the live status and retries with Sync now', async () => {
    const account = new FakeDriveAccount();
    const { engine, store } = await makeEngine(account);
    await engine.createVault();
    await store.accounts.create(createAccount({ id: 'pending', name: 'Pending', type: 'checking' }));
    const held = await account.client().createFile('meridian-lock-test.msync', new Uint8Array(), { purpose: 'replace-key', holder: 'test' });
    await engine.sync();
    render(<Harness engine={engine} />);
    const line = await screen.findByTestId('sync-status-line');
    expect(line.getAttribute('role')).toBe('status');
    expect(line.textContent).toContain('Another device is replacing the recovery code. Sync will continue when it finishes.');
    expect(line.textContent).not.toContain('Problem:');
    await account.client().deleteFile(held.id);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(line.textContent).toContain('Up to date'));
    expect(engine.status().pendingChanges).toBe(false);
  });

  it.each(['success', 'offline'] as const)('closes after restoring while the follow-up upload is paused (%s)', async (outcome) => {
    const account = new FakeDriveAccount();
    let invalidateData = (): void => undefined;
    const a = await makeEngine(account, true, () => invalidateData());
    await a.store.accounts.create(createAccount({ id: 'current', name: 'Current data', type: 'checking' }));
    const code = await a.engine.createVault();
    const b = await makeEngine(account);
    await b.store.accounts.create(createAccount({ id: 'copy', name: 'Saved copy', type: 'checking' }));
    await b.engine.joinVault(await parseRecoveryCode(code));
    const sync = vi.spyOn(a.engine, 'sync');
    let release!: () => void;
    const paused = new Promise<void>((resolve) => { release = resolve; });
    let uploading = false;
    account.beforeNextUpdate = async () => {
      uploading = true;
      await paused;
      if (outcome === 'offline') throw new DriveError('offline', 'offline');
    };
    const user = userEvent.setup();
    function InvalidationHarness(): ReactElement {
      const invalidate = useDataInvalidation();
      const revision = useDataRevision();
      useEffect(() => { invalidateData = invalidate; }, [invalidate]);
      return <><span data-testid="data-revision">{revision}</span><Harness engine={a.engine} /></>;
    }
    render(<DataRevisionProvider><InvalidationHarness /></DataRevisionProvider>);
    const opener = await screen.findByRole('button', { name: 'Restore…' });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Restore copy' }));
    try {
      await waitFor(() => expect(uploading).toBe(true));
      expect((await a.store.accounts.list()).map((x) => x.name)).toEqual(['Saved copy']);
      expect(account.conflictCopies()).toHaveLength(2);
      expect(screen.getByTestId('data-revision').textContent).toBe('1');
      await waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Restore this conflict copy?' })).toBeNull());
      expect(document.activeElement).toBe(opener);
    } finally {
      release();
      await sync.mock.results[0]?.value;
    }
    expect(a.engine.status().phase).toBe(outcome === 'offline' ? 'offline' : 'synced');
    expect(screen.queryByRole('alertdialog', { name: 'Restore this conflict copy?' })).toBeNull();
  });

  it('keeps a failed restore in the dialog, then allows Cancel without changing data', async () => {
    const account = new FakeDriveAccount();
    const a = await makeEngine(account);
    await a.store.accounts.create(createAccount({ id: 'current', name: 'Current data', type: 'checking' }));
    const code = await a.engine.createVault();
    const b = await makeEngine(account);
    await b.store.accounts.create(createAccount({ id: 'copy', name: 'Saved copy', type: 'checking' }));
    await b.engine.joinVault(await parseRecoveryCode(code));
    const sync = vi.spyOn(a.engine, 'sync');
    const user = userEvent.setup();
    render(<Harness engine={a.engine} />);
    const opener = await screen.findByRole('button', { name: 'Restore…' });
    await user.click(opener);
    // Cancel before starting also closes without writing.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await user.click(opener);
    account.failure = new DriveError('offline', 'Cannot download this copy while offline.');
    await user.click(screen.getByRole('button', { name: 'Restore copy' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Cannot download this copy while offline.');
    expect((await a.store.accounts.list()).map((x) => x.name)).toEqual(['Current data']);
    expect(sync).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('explains when this build has no Google client id', () => {
    render(<Harness engine={null} configured={false} />);
    expect(screen.getByText(/not set up for this copy of Meridian/)).toBeTruthy();
  });

  it('offers Google sign-in when sync is off', async () => {
    const { engine } = await makeEngine(new FakeDriveAccount(), false);
    render(<Harness engine={engine} />);
    expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeTruthy();
    expect(screen.getByText(/Google cannot read it/)).toBeTruthy();
  });

  it('starts a sync from this device and shows the recovery code until it is saved', async () => {
    const account = new FakeDriveAccount();
    const { engine } = await makeEngine(account);
    const user = userEvent.setup();
    render(<Harness engine={engine} />);
    await user.click(await screen.findByRole('button', { name: 'Start syncing from this device' }));
    const reveal = await screen.findByRole('group', { name: 'Your recovery code' });
    const code = await engine.recoveryCode();
    expect(within(reveal).getByText(code)).toBeTruthy();
    expect(account.vault()).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'I’ve saved my recovery code' }));
    expect(await screen.findByTestId('sync-status-line')).toBeTruthy();
    expect(screen.getByTestId('sync-status-line').textContent).toContain('Up to date');
    expect(screen.queryByText(code)).toBeNull();
  });

  it('joins an existing sync with a typed code, and reports a typo', async () => {
    const account = new FakeDriveAccount();
    const first = await makeEngine(account);
    await first.store.accounts.create(createAccount({ id: 'a', name: 'Checking', type: 'checking' }));
    const code = await first.engine.createVault();
    const second = await makeEngine(account);
    const user = userEvent.setup();
    render(<Harness engine={second.engine} />);
    const field = await screen.findByLabelText('Recovery code');
    // The code is 55 characters (272 bits), so the last character carries only 2 data
    // bits and its low 3 bits are ignored padding: changing it can leave a valid code.
    // Character 52 lies wholly inside the 16-bit checksum (bits 260-264) and the key
    // is untouched, so changing it always yields a checksum mismatch, never another error.
    const plain = code.replace(/-/g, '');
    const typo = plain.slice(0, 52) + (plain[52] === 'A' ? 'B' : 'A') + plain.slice(53);
    await user.type(field, typo);
    await user.click(screen.getByRole('button', { name: 'Join sync' }));
    expect(await screen.findByText(/typo/)).toBeTruthy();
    await user.clear(field);
    await user.type(field, code.toLowerCase());
    await user.click(screen.getByRole('button', { name: 'Join sync' }));
    await waitFor(() => expect(screen.getByTestId('sync-status-line').textContent).toContain('Up to date'));
    expect((await second.store.accounts.list()).map((a) => a.name)).toEqual(['Checking']);
  });

  it('shows a QR code and the code for adding a device', async () => {
    const account = new FakeDriveAccount();
    const { engine } = await makeEngine(account);
    await engine.createVault();
    const user = userEvent.setup();
    render(<Harness engine={engine} />);
    await user.click(await screen.findByRole('button', { name: 'Add another device' }));
    expect(await screen.findByRole('img', { name: 'QR code containing your sync recovery code' })).toBeTruthy();
    expect(screen.getByText(await engine.recoveryCode())).toBeTruthy();
  });

  // S-04: the web build cannot revoke the Google grant, so the wording must not imply it does.
  it('says web sign-out is local only, and where to remove Meridian from the Google Account', async () => {
    const { engine } = await makeEngine(new FakeDriveAccount());
    await engine.createVault();
    const user = userEvent.setup();
    render(<Harness engine={engine} />);
    const note = await screen.findByTestId('sync-google-access-note');
    expect(note.textContent).toMatch(/Sign out and Turn off sync only sign out on this device/);
    expect(note.textContent).toMatch(/stays on the list of apps with access to your Google Account/);
    expect(note.textContent).toMatch(/within about an hour/);
    expect(note.textContent).not.toMatch(/ask Google/);
    const link = within(note).getByRole('link', { name: 'your Google Account permissions' });
    expect(link.getAttribute('href')).toBe('https://myaccount.google.com/permissions');
    expect(link.getAttribute('rel')).toBe('noreferrer noopener');

    await user.click(screen.getByRole('button', { name: 'Turn off sync on this device…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Turn off sync on this device?' });
    const dialogNote = within(dialog).getByTestId('sync-off-google-access-note');
    expect(dialogNote.textContent).toMatch(/only sign out on this device/);
    expect(dialogNote.textContent).not.toMatch(/ask Google/);
    expect(within(dialogNote).getByRole('link', { name: 'your Google Account permissions' })).toBeTruthy();
    // The existing promises stay true: the ledger and the cloud copy are kept.
    expect(dialog.textContent).toMatch(/Your data stays on this device/);
    expect(dialog.textContent).toMatch(/synced copy stays in Google Drive/);
  });

  it('asks which copy to keep when both devices changed, and applies the choice', async () => {
    const account = new FakeDriveAccount();
    const a = await makeEngine(account);
    const code = await a.engine.createVault();
    const b = await makeEngine(account);
    const { parseRecoveryCode } = await import('../../sync/recovery-code');
    await b.engine.joinVault(await parseRecoveryCode(code));
    await a.store.accounts.create(createAccount({ id: 'x', name: 'From A', type: 'checking' }));
    await a.engine.sync();
    await b.store.accounts.create(createAccount({ id: 'y', name: 'From B', type: 'checking' }));
    const user = userEvent.setup();
    render(<Harness engine={b.engine} />);
    await b.engine.sync();
    const dialog = await screen.findByRole('alertdialog', { name: 'Both devices changed your data' });
    expect(within(dialog).getByText(/This device: 1 account/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Keep other device’s data' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect((await b.store.accounts.list()).map((x) => x.name)).toEqual(['From A']);
    expect(await screen.findByText('This device’s data', { exact: false })).toBeTruthy();
  });
});
