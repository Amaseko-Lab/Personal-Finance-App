/**
 * Google sign-in for sync, without loading any Google script into the app.
 *
 * Uses Google's OAuth 2.0 endpoint for client-side web apps directly: the
 * whole page goes to Google and comes back to `/sync/callback` with a
 * short-lived access token in the URL fragment. No third-party JavaScript
 * runs next to the financial data, and no popup is needed (popups do not work
 * under this app's `Cross-Origin-Opener-Policy: same-origin`).
 *
 * - Scopes: `drive.appdata` (the app's own hidden Drive folder) plus
 *   `openid email` to show which account is connected.
 * - A random `state` kept in sessionStorage is checked on return, so a
 *   crafted callback link cannot plant someone else's token.
 * - The fragment is removed from the address bar before anything else runs.
 * - Tokens last about an hour. When the app opens with an expired token it
 *   makes one silent attempt (`prompt=none`); if Google needs the person, the
 *   app shows "Sign in again" instead of retrying.
 */

import type { SyncToken } from './state';

export const CALLBACK_PATH = '/sync/callback';
const SCOPES = 'https://www.googleapis.com/auth/drive.appdata openid email';
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const PENDING_KEY = 'meridian.sync.oauth';
const SILENT_TRIED_KEY = 'meridian.sync.silentTried';
/** A sign-in that takes longer than this is treated as abandoned. */
const PENDING_TTL_MS = 10 * 60_000;

/** The OAuth client id baked into this build, or null when sync is not configured. */
export function googleClientId(): string | null {
  const id = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  return typeof id === 'string' && id.trim().length > 0 ? id.trim() : null;
}

interface PendingSignIn {
  readonly state: string;
  readonly returnTo: string;
  readonly silent: boolean;
  readonly startedAt: number;
}

function randomState(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface SignInOptions {
  /** `true` for the background attempt on app open. */
  readonly silent?: boolean;
  readonly loginHint?: string | null;
  /** Path to return to after signing in. */
  readonly returnTo?: string;
  /** Show Google's account chooser (first sign-in, or switching account). */
  readonly chooseAccount?: boolean;
}

/** The Google authorization URL (exported for tests). */
export function buildAuthUrl(clientId: string, origin: string, state: string, options: SignInOptions = {}): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: origin + CALLBACK_PATH,
    response_type: 'token',
    scope: SCOPES,
    state,
    include_granted_scopes: 'true',
  });
  if (options.silent === true) params.set('prompt', 'none');
  else if (options.chooseAccount === true) params.set('prompt', 'select_account');
  if (options.loginHint) params.set('login_hint', options.loginHint);
  return `${AUTH_ENDPOINT}?${params}`;
}

/** Leave the app for Google's sign-in page. */
export function beginGoogleSignIn(options: SignInOptions = {}): void {
  const clientId = googleClientId();
  if (clientId === null) throw new Error('Google sync is not configured for this build.');
  const state = randomState();
  const pending: PendingSignIn = {
    state,
    returnTo: options.returnTo ?? window.location.pathname + window.location.search,
    silent: options.silent === true,
    startedAt: Date.now(),
  };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  if (pending.silent) sessionStorage.setItem(SILENT_TRIED_KEY, '1');
  window.location.assign(buildAuthUrl(clientId, window.location.origin, state, options));
}

export type CallbackResult =
  | { readonly kind: 'none' }
  | { readonly kind: 'signed-in'; readonly token: SyncToken }
  | { readonly kind: 'failed'; readonly silent: boolean; readonly reason: string };

/**
 * Parse a return from Google (exported for tests). `stored` is the pending
 * sign-in JSON; `now` is epoch milliseconds.
 */
export function parseCallback(hash: string, stored: string | null, now: number): CallbackResult {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  let pending: PendingSignIn | null = null;
  try {
    pending = stored === null ? null : (JSON.parse(stored) as PendingSignIn);
  } catch {
    pending = null;
  }
  const silent = pending?.silent === true;
  if (pending === null || now - pending.startedAt > PENDING_TTL_MS) {
    return { kind: 'failed', silent, reason: 'The Google sign-in expired. Try again.' };
  }
  if (params.get('state') !== pending.state) {
    return { kind: 'failed', silent, reason: 'The Google sign-in response did not match this request.' };
  }
  const error = params.get('error');
  if (error !== null) {
    return {
      kind: 'failed',
      silent,
      reason: error === 'access_denied' ? 'Google access was not granted.' : 'Google sign-in did not finish.',
    };
  }
  const accessToken = params.get('access_token');
  const expiresIn = Number(params.get('expires_in'));
  const scope = params.get('scope') ?? '';
  if (accessToken === null || accessToken.length === 0 || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    return { kind: 'failed', silent, reason: 'Google did not return a usable sign-in.' };
  }
  if (!scope.split(' ').includes('https://www.googleapis.com/auth/drive.appdata')) {
    return { kind: 'failed', silent, reason: 'Allow Meridian to use its Google Drive app folder to sync.' };
  }
  return { kind: 'signed-in', token: { accessToken, expiresAt: now + expiresIn * 1000 } };
}

/**
 * Called once at startup. When the app is returning from Google, consume the
 * fragment, restore the original address and report the outcome; otherwise
 * `{ kind: 'none' }`.
 */
export function consumeGoogleCallback(): CallbackResult {
  if (window.location.pathname !== CALLBACK_PATH) return { kind: 'none' };
  const stored = sessionStorage.getItem(PENDING_KEY);
  sessionStorage.removeItem(PENDING_KEY);
  const result = parseCallback(window.location.hash, stored, Date.now());
  let returnTo = '/settings';
  try {
    const candidate = stored === null ? null : (JSON.parse(stored) as PendingSignIn).returnTo;
    // Only same-origin paths; never a protocol-relative or absolute URL.
    if (typeof candidate === 'string' && candidate.startsWith('/') && !candidate.startsWith('//') && !candidate.startsWith(CALLBACK_PATH)) {
      returnTo = candidate;
    }
  } catch {
    /* keep the default */
  }
  window.history.replaceState(null, '', returnTo);
  return result;
}

/** Whether a silent sign-in was already attempted in this app session. */
export function silentSignInAttempted(): boolean {
  try {
    return sessionStorage.getItem(SILENT_TRIED_KEY) === '1';
  } catch {
    return true;
  }
}
