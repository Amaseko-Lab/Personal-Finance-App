// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryStore, type Store } from '../../store';
import { StoreProvider } from '../../app/store/StoreProvider';
import { SyncProvider, useSync } from '../../app/sync/SyncProvider';
import { SyncPanel } from '../../app/sync/SyncPanel';
import { prepareSync } from '../../app/sync/startup';
import { MemorySyncStateStorage } from '../../sync/state';

const native = vi.hoisted(() => ({ authorize: vi.fn(), disconnect: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => native,
}));
let storage: MemorySyncStateStorage;
vi.mock('../../sync/state', async (original) => ({
  ...await original<typeof import('../../sync/state')>(), createSyncStateStorage: () => storage,
}));
let store: Store;
let current: ReturnType<typeof useSync>;
function Observe() { current = useSync(); return null; }
beforeEach(async () => {
  store = await createMemoryStore();
  storage = new MemorySyncStateStorage();
  native.authorize.mockReset();
  native.disconnect.mockReset().mockResolvedValue({ revoked: true });
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
});
afterEach(async () => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); await store.close(); });
function mount() {
  const boot = async () => store;
  return render(<StoreProvider boot={boot}><SyncProvider><Observe /><SyncPanel /></SyncProvider></StoreProvider>);
}

describe('Android authorization in Settings', () => {
  it('shows a plugin error through the existing plain-language sign-in error', async () => {
    native.authorize.mockRejectedValue(new Error('sensitive SDK error'));
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
    expect(await screen.findByText('Google sign-in did not finish.')).toBeTruthy();
    expect(screen.getByText('Google sign-in did not finish')).toBeTruthy();
    expect(screen.queryByText(/sensitive SDK/)).toBeNull();
    expect(current.engine?.accessToken()).toBeNull();
  });

  it('feeds a native token into Drive and advances Settings to sync setup', async () => {
    native.authorize.mockResolvedValue({ accessToken: 'native-token', expiresIn: 3000,
      scopes: ['https://www.googleapis.com/auth/drive.appdata', 'openid', 'email'] });
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      requests.push(url);
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer native-token');
      return new Response(JSON.stringify(url.includes('/userinfo') ? { email: 'me@example.com' } : { files: [] }),
        { headers: { 'Content-Type': 'application/json' } });
    }));
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
    expect(await screen.findByRole('button', { name: 'Start syncing from this device' })).toBeTruthy();
    expect(current.engine?.accessToken()).toBe('native-token');
    expect(requests.some((url) => url.includes('/drive/v3/files'))).toBe(true);
  });

  it('says the Android app asks Google to end access, and points to Google Account permissions if that fails', async () => {
    native.authorize.mockResolvedValue({ accessToken: 'native-token', expiresIn: 3000,
      scopes: ['https://www.googleapis.com/auth/drive.appdata', 'openid', 'email'] });
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      new Response(JSON.stringify(url.includes('/userinfo') ? { email: 'me@example.com' } : { files: [] }),
        { headers: { 'Content-Type': 'application/json' } })));
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Start syncing from this device' }));
    await userEvent.click(await screen.findByRole('button', { name: 'I’ve saved my recovery code' }));
    const note = await screen.findByTestId('sync-google-access-note');
    expect(note.textContent).toMatch(/also ask Google to remove Meridian’s access to your Drive/);
    expect(note.textContent).not.toMatch(/only sign out on this device/);
    expect(note.querySelector('a')?.getAttribute('href')).toBe('https://myaccount.google.com/permissions');
  });

  it('does not redirect or probe Google during Android startup', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await prepareSync()).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(native.authorize).not.toHaveBeenCalled();
  });

  it('ignores an authorization result after the provider unmounts', async () => {
    let complete!: (value: unknown) => void;
    native.authorize.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    const view = mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
    view.unmount();
    await act(async () => {
      complete({ accessToken: 'late-token', expiresIn: 3000, scopes: ['https://www.googleapis.com/auth/drive.appdata'] });
    });
    expect((await storage.load()).token).toBeUndefined();
  });

  it('does not restore a token if sign-out happens while account lookup is pending', async () => {
    native.authorize.mockResolvedValue({ accessToken: 'native-token', expiresIn: 3000,
      scopes: ['https://www.googleapis.com/auth/drive.appdata'] });
    let finishLookup!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>((resolve) => { finishLookup = resolve; }));
    vi.stubGlobal('fetch', fetch);
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await act(async () => { await current.engine!.signOut(); });
    await act(async () => { finishLookup(new Response(JSON.stringify({ email: 'me@example.com' }))); });
    expect(current.engine?.accessToken()).toBeNull();
    expect((await storage.load()).token).toBeUndefined();
  });

  it('cancels pending sign-in as soon as sign-out is requested while the engine queue is busy', async () => {
    native.authorize.mockResolvedValue({ accessToken: 'late-token', expiresIn: 3000,
      scopes: ['https://www.googleapis.com/auth/drive.appdata'] });
    let finishLookup!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn((url: string) => url.includes('/userinfo')
      ? new Promise<Response>((resolve) => { finishLookup = resolve; })
      : Promise.resolve(new Response(JSON.stringify({ files: [] })))));
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
    await waitFor(() => expect(finishLookup).toBeDefined());
    let releaseSave!: () => void;
    const originalSave = storage.save.bind(storage);
    vi.spyOn(storage, 'save').mockImplementationOnce(async (state) => {
      await new Promise<void>((resolve) => { releaseSave = resolve; });
      await originalSave(state);
    });
    const engine = current.engine!;
    const busy = engine.setToken({ accessToken: 'old-token', expiresAt: Date.now() + 3_600_000 }, 'old@example.com');
    await waitFor(() => expect(releaseSave).toBeDefined());
    const signOut = engine.signOut();
    await act(async () => { finishLookup(new Response(JSON.stringify({ email: 'new@example.com' }))); });
    await act(async () => { releaseSave(); await busy; await signOut; });
    expect(engine.accessToken()).toBeNull();
    expect((await storage.load()).token).toBeUndefined();
  });
});
