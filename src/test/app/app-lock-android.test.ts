// @vitest-environment jsdom
// App lock in the Android app: Android's own fingerprint, face or screen-lock prompt (AppLockPlugin)
// stands in for the passkey the WebView can't make.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  platform: 'android',
  isAvailable: vi.fn(() => Promise.resolve({ available: true })),
  verify: vi.fn(() => Promise.resolve()),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.platform !== 'web', getPlatform: () => native.platform },
  registerPlugin: () => ({ isAvailable: native.isAvailable, verify: native.verify }),
}));

import { ANDROID_LOCK_ID, appLockAvailable, createLockCredential, ownerPromptOpen, verifyOwner } from '../../app/security/app-lock';

beforeEach(() => { native.platform = 'android'; });
afterEach(() => { native.isAvailable.mockClear(); native.verify.mockReset(); native.verify.mockImplementation(() => Promise.resolve()); });

describe('App lock in the Android app', () => {
  it('is available only when the phone has a screen lock', async () => {
    expect(await appLockAvailable()).toBe(true);
    native.isAvailable.mockImplementationOnce(() => Promise.resolve({ available: false }));
    expect(await appLockAvailable()).toBe(false);
  });

  it('turns on without a passkey prompt', async () => {
    expect(await createLockCredential()).toBe(ANDROID_LOCK_ID);
    expect(native.verify).not.toHaveBeenCalled();
  });

  it('unlocks when Android confirms it is the owner, and stays locked when they cancel', async () => {
    expect(await verifyOwner(ANDROID_LOCK_ID)).toBe(true);
    expect(native.verify).toHaveBeenCalledTimes(1);
    native.verify.mockImplementationOnce(() => Promise.reject(new Error('CANCELLED')));
    expect(await verifyOwner(ANDROID_LOCK_ID)).toBe(false);
  });

  it('counts the prompt as still in Meridian while it is up and just after', async () => {
    let finish: () => void = () => {};
    native.verify.mockImplementationOnce(() => new Promise<void>((r) => { finish = r; }));
    const pending = verifyOwner(ANDROID_LOCK_ID);
    expect(ownerPromptOpen()).toBe(true);
    finish();
    await pending;
    expect(ownerPromptOpen()).toBe(true);
    expect(ownerPromptOpen(Date.now() + 2000)).toBe(false);
  });

  it('a lock turned on in the Android app does not open in a web browser', async () => {
    native.platform = 'web';
    expect(await verifyOwner(ANDROID_LOCK_ID)).toBe(false);
    expect(native.verify).not.toHaveBeenCalled();
  });
});
