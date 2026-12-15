/**
 * App lock (approved board: SettingsSecurity.dc.html): Meridian asks for the phone's fingerprint, face
 * or screen-lock PIN before it shows anything.
 *
 * It uses the browser's built-in passkey support (WebAuthn) with this phone's own authenticator, so no
 * package or server is needed: turning the lock on makes a passkey for Meridian on this phone, and
 * unlocking asks the phone to use it, which needs the owner's fingerprint, face or PIN. The phone
 * checks that; Meridian only learns whether it succeeded. It is a lock screen over local data (nothing
 * is encrypted by it), which is what the board asks for.
 *
 * In the Android app the WebView has no passkeys, so the native AppLock plugin
 * (android/.../AppLockPlugin.java) shows Android's own fingerprint, face or screen-lock prompt
 * instead. There the stored id is {@link ANDROID_LOCK_ID}: Android keeps nothing for Meridian.
 *
 * Settings live in localStorage under {@link APP_LOCK_KEY}, so "Delete everything" clears them too.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

interface AppLockPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  verify(): Promise<void>;
}

const nativeLock = registerPlugin<AppLockPlugin>('AppLock');

/** The id stored when the lock is Android's own prompt rather than a passkey. */
export const ANDROID_LOCK_ID = 'android-screen-lock';

/** True inside the Android app, where Android's own prompt is used. */
export function onAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

// The phone's prompt can hide the page for a moment (on older Android it is a separate screen).
// That must not count as leaving Meridian, wherever the prompt was asked for.
let promptOpenUntil = 0;

/** True while the phone's fingerprint, face or PIN prompt is up, and briefly after it closes. */
export function ownerPromptOpen(now = Date.now()): boolean {
  return now < promptOpenUntil;
}

export const APP_LOCK_KEY = 'meridian.app-lock.v1';

/** "Lock again after", as on the board. */
export const LOCK_AFTER_CHOICES = [
  { label: 'Right away', ms: 0 },
  { label: '1 minute', ms: 60_000 },
  { label: '5 minutes', ms: 300_000 },
] as const;

export interface AppLockSettings {
  /** The passkey's id on this phone, base64url. */
  readonly credentialId: string;
  /** How long Meridian may be out of sight before it locks again. */
  readonly afterMs: number;
}

function toBase64Url(bytes: ArrayBuffer): string {
  let text = '';
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const text = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(text.length));
  for (let index = 0; index < text.length; index += 1) bytes[index] = text.charCodeAt(index);
  return bytes;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  crypto.getRandomValues(bytes);
  return bytes;
}

export function readAppLock(storage: Storage | null = safeLocalStorage()): AppLockSettings | null {
  try {
    const raw = storage?.getItem(APP_LOCK_KEY);
    if (raw === null || raw === undefined) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockSettings>;
    if (typeof parsed.credentialId !== 'string' || parsed.credentialId === '') return null;
    const afterMs = LOCK_AFTER_CHOICES.some((choice) => choice.ms === parsed.afterMs) ? parsed.afterMs! : 0;
    return { credentialId: parsed.credentialId, afterMs };
  } catch {
    return null;
  }
}

export function writeAppLock(settings: AppLockSettings | null, storage: Storage | null = safeLocalStorage()): void {
  try {
    if (settings === null) storage?.removeItem(APP_LOCK_KEY);
    else storage?.setItem(APP_LOCK_KEY, JSON.stringify(settings));
  } catch { /* storage refused; the lock stays as it was */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(APP_LOCK_CHANGED));
}

/** Fired on window when the lock is turned on, off or its timing changes in this tab. */
export const APP_LOCK_CHANGED = 'meridian:app-lock-changed';

function safeLocalStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

/** True when this browser can ask for the phone's fingerprint, face or PIN. */
export async function appLockAvailable(): Promise<boolean> {
  if (onAndroidApp()) {
    try { return (await nativeLock.isAvailable()).available; } catch { return false; }
  }
  try {
    if (typeof window === 'undefined' || window.PublicKeyCredential === undefined || !window.isSecureContext) return false;
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** Make Meridian's passkey on this phone. Resolves to its id, or throws when the owner cancels. */
export async function createLockCredential(): Promise<string> {
  // Android's prompt needs nothing made first; turning the lock on asks once, through verifyOwner.
  if (onAndroidApp()) return ANDROID_LOCK_ID;
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: 'Meridian' },
      user: { id: randomBytes(16), name: 'Meridian app lock', displayName: 'Meridian app lock' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
      attestation: 'none',
    },
  });
  if (credential === null || !(credential instanceof PublicKeyCredential)) throw new Error('No passkey was made.');
  return toBase64Url(credential.rawId);
}

/** Ask the phone to confirm it's the owner. Resolves true on success, false when cancelled or refused. */
export async function verifyOwner(credentialId: string): Promise<boolean> {
  promptOpenUntil = Number.POSITIVE_INFINITY;
  try {
    return await askOwner(credentialId);
  } finally {
    promptOpenUntil = Date.now() + 1500;
  }
}

async function askOwner(credentialId: string): Promise<boolean> {
  if (onAndroidApp()) {
    try { await nativeLock.verify(); return true; } catch { return false; }
  }
  // A lock set up in the Android app can't be opened by a passkey (and the other way round).
  if (credentialId === ANDROID_LOCK_ID) return false;
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id: fromBase64Url(credentialId), transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    return assertion !== null;
  } catch {
    return false;
  }
}
