// @vitest-environment jsdom
// App lock (board: SettingsSecurity.dc.html): turn it on with the phone's fingerprint or PIN, pick
// when it locks again, and the lock screen in front of Meridian.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { act, render, screen, waitFor, within, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const phone = vi.hoisted(() => ({ available: true, verify: true, created: 'cred-1' }));
vi.mock('../../app/security/app-lock', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/security/app-lock')>();
  return {
    ...actual,
    appLockAvailable: vi.fn(() => Promise.resolve(phone.available)),
    createLockCredential: vi.fn(() => Promise.resolve(phone.created)),
    verifyOwner: vi.fn(() => Promise.resolve(phone.verify)),
  };
});

import { StoreProvider, StoreReady } from '../../app/store/StoreProvider';
import { SettingsPage } from '../../app/sections/SettingsPage';
import { ToastProvider } from '../../components/ui';
import { createMemoryStore, type Store } from '../../store';
import { APP_LOCK_KEY, readAppLock, verifyOwner, writeAppLock } from '../../app/security/app-lock';
import { AppLockGate } from '../../app/security/AppLockGate';

let store: Store | undefined;
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  phone.available = true; phone.verify = true;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(verifyOwner).mockClear();
  localStorage.clear(); sessionStorage.clear();
  if (store !== undefined) { await store.close(); store = undefined; }
});

async function mountSecurity(): Promise<void> {
  store = await createMemoryStore();
  render(<ToastProvider><StoreProvider boot={() => Promise.resolve(store!)}><MemoryRouter initialEntries={['/settings/security']}>
    <Routes><Route path="/settings/:section?" element={<StoreReady loading={<div>loading</div>} failed={(e) => <div>{e.message}</div>}><SettingsPage /></StoreReady>} /></Routes>
  </MemoryRouter></StoreProvider></ToastProvider>);
}

describe('App lock on the Security page', () => {
  it('turns on after the phone confirms, offers when to lock again, and turns off', async () => {
    await mountSecurity();
    const user = userEvent.setup();
    const toggle = await screen.findByRole('switch', { name: 'App lock' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText('App lock with your fingerprint or phone PIN is not in Meridian yet.')).toBeNull();
    await waitFor(() => expect(toggle.getAttribute('aria-disabled')).toBe('false'));

    await user.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(readAppLock()).toEqual({ credentialId: 'cred-1', afterMs: 0 });
    const chips = screen.getByRole('group', { name: 'Lock again after' });
    expect(within(chips).getByRole('button', { name: 'Right away' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(within(chips).getByRole('button', { name: '1 minute' }));
    expect(readAppLock()?.afterMs).toBe(60_000);

    await user.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(localStorage.getItem(APP_LOCK_KEY)).toBeNull();
  });

  it('stays off and says why when the phone does not confirm', async () => {
    phone.verify = false;
    await mountSecurity();
    const toggle = await screen.findByRole('switch', { name: 'App lock' });
    await waitFor(() => expect(toggle.getAttribute('aria-disabled')).toBe('false'));
    await userEvent.setup().click(toggle);
    expect((await screen.findByRole('alert')).textContent).toMatch(/App lock is still off/);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(readAppLock()).toBeNull();
  });

  it('says so when this browser cannot use a fingerprint or PIN', async () => {
    phone.available = false;
    await mountSecurity();
    expect(await screen.findByText('This browser can’t use your fingerprint or PIN')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'App lock' }).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('The lock screen', () => {
  it('shows nothing extra when App lock is off', () => {
    render(<AppLockGate><p>Home</p></AppLockGate>);
    expect(screen.getByText('Home')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Meridian is locked' })).toBeNull();
  });

  it('opens locked, hides the app, and opens once the phone confirms', async () => {
    writeAppLock({ credentialId: 'cred-1', afterMs: 0 });
    phone.verify = false;
    render(<AppLockGate><p>Home</p></AppLockGate>);
    const dialog = screen.getByRole('dialog', { name: 'Meridian is locked' });
    expect(screen.getByText('Home').closest('.app-lock__app')?.getAttribute('aria-hidden')).toBe('true');
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    phone.verify = true;
    await userEvent.setup().click(within(dialog).getByRole('button', { name: /Unlock/ }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Meridian is locked' })).toBeNull());
    expect(verifyOwner).toHaveBeenCalledWith('cred-1');
  });

  it('sits above a dialog that was already open, and stays above one opened later', async () => {
    // jsdom has no top layer, so model it: showModal appends, close removes, last is on top.
    const topLayer: HTMLDialogElement[] = [];
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    const saved = { showModal: proto.showModal, close: proto.close };
    proto.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); topLayer.push(this); };
    proto.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
      const at = topLayer.indexOf(this);
      if (at >= 0) topLayer.splice(at, 1);
    };
    try {
      phone.verify = false;
      render(<AppLockGate><dialog aria-label="Transaction details" /><dialog aria-label="Later" /></AppLockGate>);
      const details = document.querySelector<HTMLDialogElement>('dialog[aria-label="Transaction details"]')!;
      details.showModal();
      act(() => writeAppLock({ credentialId: 'cred-1', afterMs: 0 }));
      // Out of sight with "Right away" locks at once.
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      act(() => { document.dispatchEvent(new Event('visibilitychange')); });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      const lock = await screen.findByRole('dialog', { name: 'Meridian is locked' });
      expect(topLayer.at(-1)).toBe(lock);
      expect(topLayer).toContain(details);

      const later = document.querySelector<HTMLDialogElement>('dialog[aria-label="Later"]')!;
      act(() => later.showModal());
      await waitFor(() => expect(topLayer.at(-1)).toBe(lock));
    } finally {
      proto.showModal = saved.showModal;
      proto.close = saved.close;
      Reflect.deleteProperty(document, 'visibilityState');
    }
  });

  it('unlocks at once when App lock is turned off', async () => {
    writeAppLock({ credentialId: 'cred-1', afterMs: 0 });
    phone.verify = false;
    render(<AppLockGate><p>Home</p></AppLockGate>);
    expect(screen.getByRole('dialog', { name: 'Meridian is locked' })).toBeTruthy();
    act(() => writeAppLock(null));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Meridian is locked' })).toBeNull());
  });
});
