// @vitest-environment jsdom
/** A notification tap (captureOpenRequest) opens Captured spending on a phone, where its trigger is hidden. */
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { filterSortButton, openMoreActions } from './activity-phone';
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
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); native.on = false; native.alerts = []; await store?.close(); });

async function mount(nativeApp: boolean): Promise<{ user: ReturnType<typeof userEvent.setup>; tap: (key: string) => void }> {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  native.on = nativeApp;
  native.alerts = [{ id: 'w1', source: 'wallet', packageName: 'com.google.android.apps.walletnfcrel', title: 'NTUC FairPrice App Payment', text: 'SGD9.57 with DBS Visa Plat', postedAt: Date.now() }];
  store = await createMemoryStore();
  await store.accounts.create(createAccount({ id: 'acc', name: 'Checking', type: 'checking' }));
  const boot = store;
  let setKey: (key: string) => void = () => undefined;
  function Harness(): React.ReactElement {
    const [key, set] = React.useState<string | undefined>(undefined);
    setKey = set;
    return <TransactionsPage captureOpenRequest={key} />;
  }
  render(<StoreProvider boot={() => Promise.resolve(boot)}>
    <MemoryRouter><StoreReady loading={<p>Loading</p>} failed={(e) => <p>{e.message}</p>}>
      <ToastProvider><Harness /></ToastProvider>
    </StoreReady></MemoryRouter>
  </StoreProvider>);
  await screen.findByRole('heading', { level: 1 });
  return { user: userEvent.setup(), tap: (k) => { act(() => setKey(k)); } };
}

describe('notification tap on a phone', () => {
  it('opens Captured spending, returns focus to Filter and sort, reopens on a new request, and counts waiting purchases', async () => {
    const { user, tap } = await mount(true);
    const more = filterSortButton();
    tap('k1');
    const panel = await screen.findByRole('dialog', { name: 'Captured spending' });
    await user.click(within(panel).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Captured spending' })).toBeNull());
    expect(document.activeElement).toBe(more);
    tap('k2');
    expect(await screen.findByRole('dialog', { name: 'Captured spending' })).toBeDefined();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Captured spending' })).toBeNull());
    const sheet = await openMoreActions(user);
    expect(await within(sheet).findByRole('button', { name: 'Captured spending (1)' })).toBeDefined();
  });

  it('opens an Activity purchase for review without saving and returns focus to the row', async () => {
    const { user } = await mount(true);
    const preview = await screen.findByRole('region', { name: 'To confirm' });
    const purchase = within(preview).getByRole('button', { name: /FairPrice.*9.57/i });
    await user.click(purchase);
    const dialog = await screen.findByRole('dialog', { name: 'Captured spending' });
    expect(await within(dialog).findByRole('region', { name: 'To confirm' })).toBeDefined();
    expect(within(dialog).getByText(/^The alert is in SGD\. Type what Checking was charged/)).toBeDefined();
    expect(await store!.transactions.list()).toHaveLength(0);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(purchase));
    await user.click(within(preview).getByRole('button', { name: 'Review all' }));
    expect(await screen.findByRole('list', { name: 'Captured purchases' })).toBeDefined();
  });

  it('opens nothing on the web', async () => {
    const { tap } = await mount(false);
    tap('k1');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('dialog', { name: 'Captured spending' })).toBeNull();
  });
});
