import { describe, expect, it } from 'vitest';
import { buildAuthUrl, parseCallback } from '../../sync/google-auth';

const NOW = 1_800_000_000_000;
const pending = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ state: 'abc', returnTo: '/settings', silent: false, startedAt: NOW - 5_000, ...over });
const fragment = (over: Record<string, string> = {}): string =>
  '#' + new URLSearchParams({
    state: 'abc',
    access_token: 'ya29.token',
    expires_in: '3599',
    token_type: 'Bearer',
    scope: 'email openid https://www.googleapis.com/auth/drive.appdata',
    ...over,
  }).toString();

describe('Google sign-in', () => {
  it('asks only for the app folder and email, returning to the callback path', () => {
    const url = new URL(buildAuthUrl('client.apps.googleusercontent.com', 'https://app.example', 'abc', { silent: true, loginHint: 'me@example.com' }));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.appdata openid email');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.example/sync/callback');
    expect(url.searchParams.get('response_type')).toBe('token');
    expect(url.searchParams.get('prompt')).toBe('none');
    expect(url.searchParams.get('login_hint')).toBe('me@example.com');
    expect(url.searchParams.has('include_granted_scopes')).toBe(false);
  });

  it('accepts a matching response and computes the expiry', () => {
    expect(parseCallback(fragment(), pending(), NOW)).toEqual({
      kind: 'signed-in',
      token: { accessToken: 'ya29.token', expiresAt: NOW + 3_599_000 },
    });
  });

  it('rejects a response with another state, no pending request, or a stale request', () => {
    expect(parseCallback(fragment({ state: 'evil' }), pending(), NOW)).toMatchObject({ kind: 'failed' });
    expect(parseCallback(fragment(), null, NOW)).toMatchObject({ kind: 'failed' });
    expect(parseCallback(fragment(), pending({ startedAt: NOW - 11 * 60_000 }), NOW)).toMatchObject({ kind: 'failed' });
  });

  it('reports a refused or silent-failed sign-in, keeping the silent flag', () => {
    const denied = '#' + new URLSearchParams({ state: 'abc', error: 'access_denied' }).toString();
    expect(parseCallback(denied, pending(), NOW)).toMatchObject({ kind: 'failed', reason: 'Google access was not granted.' });
    const interaction = '#' + new URLSearchParams({ state: 'abc', error: 'interaction_required' }).toString();
    expect(parseCallback(interaction, pending({ silent: true }), NOW)).toMatchObject({ kind: 'failed', silent: true });
  });

  it('requires the Drive app-folder permission to have been granted', () => {
    expect(parseCallback(fragment({ scope: 'email openid' }), pending(), NOW)).toMatchObject({ kind: 'failed', reason: expect.stringMatching(/app folder/) });
  });

  it('accepts exactly the requested scopes, in either form Google uses for email', () => {
    const drive = 'https://www.googleapis.com/auth/drive.appdata';
    for (const scope of [`${drive} openid email`, `${drive} openid https://www.googleapis.com/auth/userinfo.email`, drive]) {
      expect(parseCallback(fragment({ scope }), pending(), NOW)).toMatchObject({ kind: 'signed-in' });
    }
  });

  it('rejects a token that carries a scope the app did not request', () => {
    const scope = 'email openid https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive';
    expect(parseCallback(fragment({ scope }), pending(), NOW)).toMatchObject({ kind: 'failed', reason: expect.stringMatching(/^Meridian only needs/) });
  });

  it('rejects a missing token or expiry', () => {
    expect(parseCallback(fragment({ access_token: '' }), pending(), NOW)).toMatchObject({ kind: 'failed' });
    expect(parseCallback(fragment({ expires_in: 'soon' }), pending(), NOW)).toMatchObject({ kind: 'failed' });
  });
});
