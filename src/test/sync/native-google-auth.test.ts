// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore, type Store } from '../../store';
import { SyncEngine } from '../../sync/engine';
import { MemorySyncStateStorage } from '../../sync/state';
import { FakeDriveAccount } from './fake-drive';

const native = vi.hoisted(() => ({
  authorize: vi.fn(), disconnect: vi.fn(), android: true,
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.android, getPlatform: () => native.android ? 'android' : 'web' },
  registerPlugin: () => native,
}));
import { beginGoogleSignIn, googleSyncConfigured, nativeGoogleAuth, subscribeGoogleSignIn } from '../../sync/google-auth';

let store: Store;
beforeEach(async () => {
  native.android = true;
  native.authorize.mockReset();
  native.disconnect.mockReset().mockResolvedValue({ revoked: true });
  store = await createMemoryStore();
});
afterEach(async () => { vi.unstubAllEnvs(); await store.close(); });

function engineFor(storage = new MemorySyncStateStorage(), signal?: AbortSignal): SyncEngine {
  return new SyncEngine({
    source: { exportSnapshot: () => store.backup.export(), restoreSnapshot: (b) => store.backup.restore(b) },
    drive: new FakeDriveAccount().client(), storage, auth: nativeGoogleAuth, ...(signal ? { signal } : {}),
  });
}
function authorized(token = 'native-token') {
  return { accessToken: token, expiresIn: 3000, scopes: ['https://www.googleapis.com/auth/drive.appdata', 'openid', 'email'] };
}
async function signIn() {
  const result = new Promise((resolve) => {
    const unsubscribe = subscribeGoogleSignIn((value) => { unsubscribe(); resolve(value); });
  });
  beginGoogleSignIn({ chooseAccount: true });
  return result;
}

describe('Android Google authorization seam', () => {
  it('is configured without a web client ID and delivers first authorization without a redirect', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    expect(googleSyncConfigured()).toBe(true);
    native.authorize.mockResolvedValue(authorized());
    const result = await signIn();
    expect(result).toMatchObject({ kind: 'signed-in', token: { accessToken: 'native-token' } });
    expect(native.authorize).toHaveBeenCalledWith(expect.objectContaining({ silent: false, chooseAccount: true }));
    expect(sessionStorage.getItem('meridian.sync.oauth')).toBeNull();
  });

  it('keeps web configuration dependent on the existing web client ID', () => {
    native.android = false;
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    expect(googleSyncConfigured()).toBe(false);
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'web-client');
    expect(googleSyncConfigured()).toBe(true);
    expect(native.authorize).not.toHaveBeenCalled();
  });

  it('silently refreshes an expired token before syncing and keeps the account', async () => {
    const storage = new MemorySyncStateStorage();
    const engine = engineFor(storage);
    await engine.setToken({ accessToken: 'expired', expiresAt: Date.now() - 1 }, 'me@example.com');
    native.authorize.mockResolvedValue(authorized('renewed'));
    await engine.createVault();
    expect(native.authorize).toHaveBeenCalledWith(expect.objectContaining({ silent: true, loginHint: 'me@example.com' }));
    expect(engine.accessToken()).toBe('renewed');
    expect((await storage.load()).googleEmail).toBe('me@example.com');
    expect(JSON.stringify(await store.backup.export())).not.toContain('renewed');
  });

  it('does not call authorization again while the token is current', async () => {
    const engine = engineFor();
    await engine.setToken({ accessToken: 'current', expiresAt: Date.now() + 3_600_000 });
    await engine.createVault();
    await engine.sync();
    expect(native.authorize).not.toHaveBeenCalled();
  });

  it('silently renews again after expiry while the app stays open', async () => {
    const engine = engineFor();
    await engine.setToken({ accessToken: 'current', expiresAt: Date.now() + 3_600_000 }, 'me@example.com');
    await engine.createVault();
    await engine.setToken({ accessToken: 'expired', expiresAt: Date.now() - 1 });
    native.authorize.mockResolvedValue(authorized('renewed'));
    await engine.sync();
    expect(engine.accessToken()).toBe('renewed');
    expect(engine.status().phase).toBe('synced');
  });

  it('requires explicit sign-in if silent renewal needs consent', async () => {
    const engine = engineFor();
    await engine.setToken({ accessToken: 'current', expiresAt: Date.now() + 3_600_000 }, 'me@example.com');
    await engine.createVault();
    await engine.setToken({ accessToken: 'expired', expiresAt: Date.now() - 1 });
    native.authorize.mockRejectedValue({ code: 'INTERACTION_REQUIRED' });
    await engine.sync();
    expect(native.authorize).toHaveBeenCalledWith(expect.objectContaining({ silent: true }));
    expect(engine.status().phase).toBe('needs-sign-in');
  });

  it('shows a plain-language sync error if silent renewal fails unexpectedly', async () => {
    const engine = engineFor();
    await engine.setToken({ accessToken: 'current', expiresAt: Date.now() + 3_600_000 }, 'me@example.com');
    await engine.createVault();
    await engine.setToken({ accessToken: 'expired', expiresAt: Date.now() - 1 });
    native.authorize.mockRejectedValue(new Error('sensitive SDK error'));
    await engine.sync();
    expect(engine.status()).toMatchObject({ phase: 'error', message: 'Google sign-in did not finish.' });
  });

  it('does not persist a renewal after the engine has lost ownership of the store', async () => {
    const abort = new AbortController();
    const storage = new MemorySyncStateStorage();
    const engine = engineFor(storage, abort.signal);
    await engine.setToken({ accessToken: 'current', expiresAt: Date.now() + 3_600_000 }, 'me@example.com');
    await engine.createVault();
    await engine.setToken({ accessToken: 'expired', expiresAt: Date.now() - 1 });
    const before = await storage.load();
    native.authorize.mockImplementation(async () => {
      abort.abort();
      return authorized('renewed-after-abort');
    });
    await engine.sync();
    expect(await storage.load()).toEqual(before);
    expect(engine.accessToken()).toBeNull();
  });

  it('clears the previous account identity when a new native sign-in cannot fetch its email', async () => {
    const storage = new MemorySyncStateStorage();
    const engine = engineFor(storage);
    await engine.setToken({ accessToken: 'account-a', expiresAt: Date.now() + 3_600_000 }, 'a@example.com');
    await engine.signOut();
    await engine.setToken({ accessToken: 'account-b', expiresAt: Date.now() + 3_600_000 }, null);
    expect(engine.status().googleEmail).toBeNull();
    expect((await storage.load()).googleEmail).toBeUndefined();
  });

  it('requires explicit sign-in instead of guessing an account during silent renewal', async () => {
    const engine = engineFor();
    await engine.setToken({ accessToken: 'unknown-account', expiresAt: Date.now() + 3_600_000 }, null);
    await engine.createVault();
    await engine.setToken({ accessToken: 'expired', expiresAt: Date.now() - 1 });
    native.authorize.mockResolvedValue(authorized('another-account'));
    await engine.sync();
    expect(native.authorize).not.toHaveBeenCalled();
    expect(engine.status().phase).toBe('needs-sign-in');
  });

  it('reports cancellation in the existing plain-language sign-in result', async () => {
    native.authorize.mockRejectedValue({ code: 'CANCELLED', message: 'SDK details' });
    expect(await signIn()).toEqual({ kind: 'failed', silent: false, reason: 'Google access was not granted.' });
  });

  it('does not expose plugin error details or tokens in the sign-in error', async () => {
    native.authorize.mockRejectedValue(new Error('SDK failure with sensitive native-token'));
    expect(await signIn()).toEqual({ kind: 'failed', silent: false, reason: 'Google sign-in did not finish.' });
  });

  it('requires the app-folder scope', async () => {
    native.authorize.mockResolvedValue({ ...authorized(), scopes: ['email', 'openid'] });
    expect(await signIn()).toMatchObject({ kind: 'failed', reason: 'Allow Meridian to use its Google Drive app folder to sync.' });
  });

  it('asks Play services to leave out previously granted scopes, so the exact-scope check cannot reject a real sign-in', () => {
    const java = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../../../android/app/src/main/java/app/meridian/finance/GoogleAuthorizationPlugin.java'),
      'utf8',
    );
    expect(java).toMatch(/AuthorizationRequest\.builder\(\)[\s\S]*?\.setOptOutIncludingGrantedScopes\(true\)/);
  });

  it('rejects a native token carrying a scope the app did not request', async () => {
    native.authorize.mockResolvedValue({ ...authorized(), scopes: [...authorized().scopes, 'https://www.googleapis.com/auth/drive'] });
    expect(await signIn()).toMatchObject({ kind: 'failed', reason: expect.stringMatching(/^Meridian only needs/) });
  });

  it.each([{ accessToken: '' }, { expiresIn: 0 }, { expiresIn: Number.NaN }])('rejects an unusable native token: %j', async (invalid) => {
    native.authorize.mockResolvedValue({ ...authorized(), ...invalid });
    expect(await signIn()).toMatchObject({ kind: 'failed', reason: 'Google did not return a usable sign-in.' });
  });

  it('clears the token on sign-out and attempts native revocation', async () => {
    const storage = new MemorySyncStateStorage();
    const engine = engineFor(storage);
    await engine.setToken({ accessToken: 'current', expiresAt: Date.now() + 3_600_000 }, 'me@example.com');
    await engine.createVault();
    await engine.signOut();
    expect(native.disconnect).toHaveBeenCalledWith({ loginHint: 'me@example.com' });
    expect(engine.accessToken()).toBeNull();
    expect((await storage.load()).token).toBeUndefined();
    await engine.sync();
    expect(native.authorize).not.toHaveBeenCalled();
  });

  it('still clears locally when native revocation fails', async () => {
    const engine = engineFor();
    await engine.setToken({ accessToken: 'current', expiresAt: Date.now() + 3_600_000 });
    native.disconnect.mockRejectedValue(new Error('offline'));
    await engine.signOut();
    expect(engine.accessToken()).toBeNull();
  });

  it('disconnects native access when turning sync off, keeping the ledger', async () => {
    const storage = new MemorySyncStateStorage();
    const engine = engineFor(storage);
    await engine.setToken({ accessToken: 'current', expiresAt: Date.now() + 3_600_000 }, 'me@example.com');
    await engine.createVault();
    const before = await store.backup.export();
    await engine.turnOff();
    expect(native.disconnect).toHaveBeenCalledOnce();
    expect(await storage.load()).toEqual({ stateVersion: 1 });
    expect((await store.backup.export()).accounts).toEqual(before.accounts);
  });
});
