// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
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

const HOUR = 3_600_000;
const stores: Store[] = [];
afterEach(async () => {
  cleanup();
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
