/**
 * Sync work that must happen before the app renders.
 *
 * 1. A return from Google's sign-in page is consumed first: the token leaves
 *    the address bar before React, the router or anything else reads it.
 * 2. When sync is set up but the token has expired, the app makes one silent
 *    sign-in round trip to Google (no prompt when Google still has a session)
 *    instead of rendering and then asking. It is skipped when offline, when
 *    Google cannot be reached quickly, or when it was already tried in this
 *    app session — so a flaky network can never stop the app from opening.
 */

import {
  beginGoogleSignIn,
  consumeGoogleCallback,
  googleClientId,
  silentSignInAttempted,
  usesNativeGoogleAuth,
  type CallbackResult,
} from '../../sync/google-auth';
import { createSyncStateStorage } from '../../sync/state';

let startupCallback: CallbackResult = { kind: 'none' };

/** The sign-in outcome captured at startup; read once by the sync provider. */
export function takeStartupCallback(): CallbackResult {
  const result = startupCallback;
  startupCallback = { kind: 'none' };
  return result;
}

const PROBE_TIMEOUT_MS = 2500;

async function googleReachable(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    // Opaque response is enough: it proves the network path to Google works.
    await fetch('https://www.googleapis.com/drive/v3/about', { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Run before rendering. Resolves `false` when the page is leaving for Google
 * (the caller must not render), `true` otherwise. Never rejects.
 */
export async function prepareSync(): Promise<boolean> {
  try {
    // Android renews through the engine after rendering; never leave the WebView.
    if (usesNativeGoogleAuth()) return true;
    startupCallback = consumeGoogleCallback();
    if (startupCallback.kind !== 'none') return true;
    if (googleClientId() === null || !navigator.onLine || silentSignInAttempted()) return true;
    const state = await createSyncStateStorage().load();
    if (state.vaultKey === undefined) return true;
    const valid = state.token !== undefined && state.token.expiresAt - Date.now() > 5 * 60_000;
    if (valid) return true;
    if (!(await googleReachable())) return true;
    beginGoogleSignIn({ silent: true, loginHint: state.googleEmail ?? null });
    return false;
  } catch {
    return true;
  }
}
