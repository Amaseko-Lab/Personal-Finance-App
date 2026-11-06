// @vitest-environment jsdom
// Issue 139: Settings → Sync under 768px.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect, useState, type ReactElement } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { SyncEngine, type SyncStatus } from '../../sync/engine';
import { MemorySyncStateStorage } from '../../sync/state';
import { SyncContext } from '../../app/sync/SyncProvider';
import { SyncPanel } from '../../app/sync/SyncPanel';
import { FakeDriveAccount } from '../sync/fake-drive';
import { parseRecoveryCode } from '../../sync/recovery-code';

const stores: Store[] = [];
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await Promise.all(stores.splice(0).map((s) => s.close()));
});

async function makeEngine(account: FakeDriveAccount, signedIn = true): Promise<{ engine: SyncEngine; store: Store }> {
  const store = await createMemoryStore();
  stores.push(store);
  const engine = new SyncEngine({
    source: { exportSnapshot: () => store.backup.export(), restoreSnapshot: (b) => store.backup.restore(b) },
    drive: account.client(),
    storage: new MemorySyncStateStorage(),
  });
  if (signedIn) await engine.setToken({ accessToken: 't', expiresAt: Date.now() + 3_600_000 }, 'me@example.com');
  return { engine, store };
}

function Harness({ engine, configured = true }: { readonly engine: SyncEngine | null; readonly configured?: boolean }): ReactElement {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  useEffect(() => (engine === null ? undefined : engine.subscribe(setStatus)), [engine]);
  return (
    <SyncContext.Provider value={{ configured, engine, status, signInError: null, clearSignInError: () => undefined }}>
      <SyncPanel />
    </SyncContext.Provider>
  );
}

describe('Settings → Sync on a phone', () => {
  it('says less when sync is unavailable or off, and keeps the encryption note behind Info', async () => {
    render(<Harness engine={null} configured={false} />);
    expect(screen.getByText('Sync isn’t available in this build.')).toBeTruthy();
    cleanup();
    const { engine } = await makeEngine(new FakeDriveAccount(), false);
    render(<Harness engine={engine} />);
    expect(await screen.findByText('Syncs through your Google Drive. Encrypted on this device first.')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'About sync' }));
    expect(screen.getByRole('note').textContent).toMatch(/hidden app folder/);
  });

  it('shortens the set-up path', async () => {
    const account = new FakeDriveAccount();
    const { engine } = await makeEngine(account);
    const user = userEvent.setup();
    render(<Harness engine={engine} />);
    expect(await screen.findByText('No synced device found.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Switch account' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Start syncing' }));
    const reveal = await screen.findByRole('group', { name: 'Your recovery code' });
    expect(reveal.textContent).toContain('Meridian can’t recover it.');
    await user.click(screen.getByRole('button', { name: 'I’ve saved my recovery code' }));
    // One status line, with the account; no second Badge line.
    expect((await screen.findByTestId('sync-status-row')).textContent).toMatch(/Synced.*me@example\.com/);
    expect(screen.queryByTestId('sync-status-line')).toBeNull();
    expect(screen.queryByText(/Google account:/)).toBeNull();
  });

  it('uses icon buttons that keep their names, and shorter add-device and conflict copy text', async () => {
    const account = new FakeDriveAccount();
    const a = await makeEngine(account);
    await a.engine.createVault();
    const user = userEvent.setup();
    render(<Harness engine={a.engine} />);
    expect((await screen.findByRole('button', { name: 'Sync now' })).textContent).toBe('');
    const show = screen.getByRole('button', { name: 'Show recovery code' });
    await user.click(show);
    expect(screen.getByRole('button', { name: 'Hide recovery code' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(await a.engine.recoveryCode())).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add device' }));
    expect(await screen.findByText('Anyone with this code and your Google account can read your data.')).toBeTruthy();

    // Google access: one line, the full note behind Info.
    await user.click(screen.getByText('More sync options'));
    expect(screen.getByText('Sign out only signs out on this device.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'About Google access' }));
    expect(within(screen.getByRole('note')).getByTestId('sync-google-access-note').textContent).toMatch(/only sign out on this device/);
    // The Replace dialog is two sentences and keeps its meaning.
    await user.click(screen.getByRole('button', { name: 'Replace recovery code…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Replace the recovery code?' });
    expect(dialog.textContent).toMatch(/new recovery code.*other devices stop syncing.*sync first/s);
  });

  it('shows conflict copies with a Restore icon and a worded Delete', async () => {
    const account = new FakeDriveAccount();
    const a = await makeEngine(account);
    await a.store.accounts.create(createAccount({ id: 'current', name: 'Current', type: 'checking' }));
    const code = await a.engine.createVault();
    const b = await makeEngine(account);
    await b.store.accounts.create(createAccount({ id: 'copy', name: 'Copy', type: 'checking' }));
    await b.engine.joinVault(await parseRecoveryCode(code));
    render(<Harness engine={a.engine} />);
    const restore = await screen.findByRole('button', { name: 'Restore…' });
    expect(restore.textContent).toBe('');
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    expect(screen.queryByText(/Data set aside when/)).toBeNull();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Conflict copies' })).toBeTruthy());
  });
});
