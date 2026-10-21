// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import userEvent from '@testing-library/user-event';
import { CaptureNotificationNavigation } from '../../app/CaptureNotificationNavigation';
import { TransactionsRoute } from '../../app/transactions/TransactionsRoute';
import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { createMemoryStore } from '../../store';
import { createAccount } from '../../domain/ledger/account';
import { ToastProvider } from '../../components/ui';
const native = vi.hoisted(() => ({
  isNativeApp: vi.fn(() => true), onCaptureNotificationTap: vi.fn(),
  nativeCaptureQueue: {
    status: async () => ({ accessGranted: true, notificationsGranted: true, remindersEnabled: true, queued: 1 }),
    list: async () => [{ id: 'alert', source: 'wallet', packageName: 'com.google.android.apps.walletnfcrel', title: 'NTUC', text: 'SGD9.57 with DBS Visa', postedAt: 1 }],
    remove: vi.fn(), openAccessSettings: vi.fn(), requestNotifications: vi.fn(), setRemindersEnabled: vi.fn(),
  },
}));
vi.mock('../../capture/native', () => native);
afterEach(() => { cleanup(); vi.clearAllMocks(); });
function Location() {
  const location = useLocation();
  return <output>{location.pathname}:{String(location.state?.openCapturedSpending)}:{location.key}</output>;
}
describe('notification navigation', () => {
  it('keeps a retained cold-start tap through StrictMode effect cleanup', async () => {
    let retained = true;
    native.onCaptureNotificationTap.mockImplementation(async (callback) => {
      await Promise.resolve(); // Native bridge delivers after the first StrictMode cleanup.
      if (retained) { retained = false; callback(); }
      return { remove: vi.fn() };
    });
    render(<StrictMode><MemoryRouter initialEntries={['/budget']}><CaptureNotificationNavigation /><Location /></MemoryRouter></StrictMode>);
    expect(await screen.findByText(/^\/transactions:true:/)).toBeDefined();
  });

  it.each([false, true])('opens the actual capture panel from a tap, account exists: %s', async (hasAccount) => {
    const store = await createMemoryStore();
    if (hasAccount) await store.accounts.create(createAccount({ id: 'visa', name: 'Visa', type: 'credit', currency: 'SGD' }));
    let tap = () => {};
    native.onCaptureNotificationTap.mockImplementation(async (callback) => { tap = callback; callback(); return { remove: vi.fn() }; });
    const view = render(<StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/budget']}>
        <CaptureNotificationNavigation />
        <StoreReady loading={<div>Loading</div>} failed={(error) => <div>{error.message}</div>}>
          <ToastProvider><Routes><Route path="/transactions" element={<TransactionsRoute />} /></Routes></ToastProvider>
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>);
    try {
      expect(await screen.findByRole('dialog', { name: 'Captured spending' })).toBeDefined();
      expect(await screen.findByRole('button', { name: 'Review SGD 9.57 at NTUC' })).toBeDefined();
      await userEvent.setup().click(screen.getByRole('button', { name: 'Close' }));
      await act(async () => { tap(); });
      expect(await screen.findByRole('dialog', { name: 'Captured spending' })).toBeDefined();
    } finally { view.unmount(); await store.close(); }
  });

  it('shows no Captured spending panel or reminder switch in the web app', async () => {
    const store = await createMemoryStore();
    native.isNativeApp.mockReturnValue(false);
    const view = render(<StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/transactions']}>
        <StoreReady loading={<div>Loading</div>} failed={(error) => <div>{error.message}</div>}>
          <ToastProvider><Routes><Route path="/transactions" element={<TransactionsRoute />} /></Routes></ToastProvider>
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>);
    try {
      expect(await screen.findByRole('heading', { name: 'Transactions' })).toBeDefined();
      expect(screen.queryByRole('button', { name: /^Captured spending/ })).toBeNull();
      expect(screen.queryByRole('checkbox', { name: 'Remind me about purchases to confirm' })).toBeNull();
    } finally { native.isNativeApp.mockReturnValue(true); view.unmount(); await store.close(); }
  });

  it('routes cold and warm taps to Transactions with a fresh panel-open request', async () => {
    let tap = () => {};
    const remove = vi.fn();
    native.onCaptureNotificationTap.mockImplementation(async (callback) => { tap = callback; callback(); return { remove }; });
    const view = render(<MemoryRouter initialEntries={['/budget']}><CaptureNotificationNavigation /><Location /></MemoryRouter>);
    expect(await screen.findByText(/^\/transactions:true:/)).toBeDefined();
    const cold = screen.getByRole('status').textContent;
    await act(async () => { tap(); });
    expect(screen.getByRole('status').textContent).toMatch(/^\/transactions:true:/);
    expect(screen.getByRole('status').textContent).not.toBe(cold);
    view.unmount();
    expect(remove).toHaveBeenCalledOnce();
  });
  it('does not subscribe in the web app', () => {
    native.isNativeApp.mockReturnValueOnce(false);
    render(<MemoryRouter><CaptureNotificationNavigation /></MemoryRouter>);
    expect(native.onCaptureNotificationTap).not.toHaveBeenCalled();
  });
});
