// @vitest-environment jsdom
/**
 * Transactions header on a phone (under 768px): Import, Scan receipt, Captured
 * spending (Android app only) and Shortcuts sit behind one More control, and focus
 * returns to More after each dialog they open. Export is its own icon beside More.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { TransactionsPage } from '../../app/transactions/TransactionsPage';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { ToastProvider } from '../../components/ui';

const native = vi.hoisted(() => ({ on: false, alerts: [] as unknown[] }));
vi.mock('../../capture/native', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../capture/native')>()),
  isNativeApp: () => native.on,
  nativeCaptureQueue: {
    status: async () => ({ accessGranted: true, notificationsGranted: true, remindersEnabled: true, queued: 0 }),
    list: async () => native.alerts,
    remove: async () => undefined, openAccessSettings: async () => undefined,
    requestNotifications: async () => undefined, setRemindersEnabled: async () => undefined,
  },
}));

let store: Store | undefined;
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  native.on = false;
  native.alerts = [];
  await store?.close();
});

async function renderPhone(nativeApp: boolean): Promise<ReturnType<typeof userEvent.setup>> {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  native.on = nativeApp;
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'acc', name: 'Checking', type: 'checking' }));
  const boot = store;
  render(
    <StoreProvider boot={() => Promise.resolve(boot)}>
      <MemoryRouter initialEntries={['/transactions']}>
        <StoreReady loading={<div>loading</div>} failed={(error) => <div>{error.message}</div>}>
          <ToastProvider><TransactionsPage /></ToastProvider>
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByLabelText('Search');
  await waitFor(() => expect(screen.queryByText('Loading transactions…')).toBeNull());
  return userEvent.setup();
}

describe('phone header', () => {
  it('shows Export and More, as on the board; every other action is inside More (no Captured spending on the web)', async () => {
    const user = await renderPhone(false);
    expect(screen.getByRole('button', { name: 'Export transactions' })).toBeDefined();
    for (const name of ['Import', 'Scan receipt', 'Export', 'Export CSV', 'Add transaction']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    await user.click(screen.getByRole('button', { name: 'More' }));
    const more = screen.getByRole('dialog', { name: 'More actions' });
    expect(within(more).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Import', 'Scan receipt', 'Suggest categories', 'Shortcuts', 'Close',
    ]);
    // Close is an icon (no words); the dialog's own heading is visually hidden.
    expect(within(more).getByRole('button', { name: 'Close' }).textContent).toBe('');
    expect(within(more).getByRole('heading', { name: 'More actions' }).className).toContain('meridian-visually-hidden');
  });

  it('lists Captured spending in More in the native app', async () => {
    const user = await renderPhone(true);
    await user.click(screen.getByRole('button', { name: 'More' }));
    const more = screen.getByRole('dialog', { name: 'More actions' });
    expect(within(more).getByRole('button', { name: 'Captured spending' })).toBeDefined();
    await user.click(within(more).getByRole('button', { name: 'Captured spending' }));
    const panel = await screen.findByRole('dialog', { name: 'Captured spending' });
    await user.click(within(panel).getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'More' }));
  });

  it('shows the waiting purchase count on Captured spending in More', async () => {
    native.alerts = [{ id: 'w1', source: 'wallet', packageName: 'com.google.android.apps.walletnfcrel', title: 'NTUC FairPrice App Payment', text: 'SGD9.57 with DBS Visa Plat', postedAt: Date.now() }];
    const user = await renderPhone(true);
    await user.click(screen.getByRole('button', { name: 'More' }));
    const more = screen.getByRole('dialog', { name: 'More actions' });
    expect(await within(more).findByRole('button', { name: 'Captured spending (1)' })).toBeDefined();
  });

  it.each([
    ['Import', 'Import transactions'],
    ['Scan receipt', 'Scan a receipt'],
  ])('returns focus to More after %s closes', async (item, dialogName) => {
    const user = await renderPhone(false);
    const more = screen.getByRole('button', { name: 'More' });
    await user.click(more);
    await user.click(within(screen.getByRole('dialog', { name: 'More actions' })).getByRole('button', { name: item }));
    expect(screen.getByRole('dialog', { name: dialogName })).toBeDefined();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(more));
  });

  it('the Import chooser has no hints; the statement button keeps its full name and Cancel is an icon', async () => {
    const user = await renderPhone(false);
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('button', { name: 'Import' }));
    const chooser = screen.getByRole('dialog', { name: 'Import transactions' });
    expect(within(chooser).getByRole('button', { name: 'CSV' }).getAttribute('aria-describedby')).toBeNull();
    expect(chooser.textContent).not.toContain('A spreadsheet export');
    // The chooser is where the CSV path says the file stays on the device.
    expect(chooser.textContent).toContain('The file is read on this device and is not uploaded.');
    const statement = within(chooser).getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' });
    expect(statement.textContent).toBe('Bank statement');
    expect(within(chooser).getByRole('button', { name: 'Cancel' }).textContent).toBe('');
  });
});
