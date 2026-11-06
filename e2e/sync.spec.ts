/**
 * Google Drive sync, end to end, against a simulated Google (`fake-google.ts`)
 * under the production CSP: two browser contexts play two devices on one
 * Google account.
 *
 * Covers the real sign-in round trip (leave for Google, come back to
 * /sync/callback, token consumed and the address cleaned), starting a sync,
 * joining it with the recovery code, a change flowing from one device to the
 * other, the uploaded file being ciphertext, and recovering from an expired
 * sign-in through the shell banner.
 */

import { expect, test, type Page } from '@playwright/test';
import { waitForReadyState } from './helpers';
import { FakeGoogle } from './fake-google';

async function signIn(page: Page, button: string): Promise<void> {
  await page.getByRole('button', { name: button }).click();
  await page.waitForURL((url) => url.pathname === '/settings/sync' && url.hash === '');
  await waitForReadyState(page);
}

/** Settings sections are separate pages (#104); move between them in-app, without a reload. */
async function openSection(page: Page, name: string): Promise<void> {
  await page.getByRole('link', { name: 'Back to Settings' }).click();
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

test('two devices stay in step through Google Drive', async ({ browser }) => {
  const google = new FakeGoogle();

  // Device A: some data, then sign in and start syncing.
  const deviceA = await browser.newContext();
  await google.attach(deviceA);
  const a = await deviceA.newPage();
  await a.goto('/settings/sync?seed=1');
  await waitForReadyState(a);
  await a.goto('/settings/sync');
  await waitForReadyState(a);
  await signIn(a, 'Sign in with Google');
  expect(a.url()).not.toContain('access_token');
  await a.getByRole('button', { name: 'Start syncing from this device' }).click();
  const code = (await a.locator('.sync-code').textContent())!.trim();
  expect(code).toMatch(/^([0-9A-Z]{5}-){10}[0-9A-Z]{5}$/);
  await a.getByRole('button', { name: 'I’ve saved my recovery code' }).click();
  await expect(a.getByTestId('sync-status-line')).toContainText('Up to date');

  // What Google holds is ciphertext.
  const stored = google.vault()!.revisions[0]!.bytes;
  expect(stored.subarray(0, 8).toString('latin1')).toBe('MRDNSYNC');
  expect(stored.includes(Buffer.from('Checking'))).toBe(false);

  // Device B: empty, signs in to the same account and joins with the code.
  const deviceB = await browser.newContext();
  await google.attach(deviceB);
  const b = await deviceB.newPage();
  await b.goto('/settings/sync');
  await waitForReadyState(b);
  await signIn(b, 'Sign in with Google');
  await b.getByLabel('Recovery code').fill(code.toLowerCase());
  await b.getByRole('button', { name: 'Join sync' }).click();
  await expect(b.getByTestId('sync-status-line')).toContainText('Up to date');
  const accountItems = (page: Page) => page.locator('section[aria-labelledby="accounts-title"]  tbody tr');
  await openSection(b, 'Accounts');
  await expect(accountItems(b)).toContainText(['Checking', 'Savings']);
  await openSection(b, 'Sync');

  // A replacement on another device is a temporary waiting state. Its full
  // message remains readable at 375px and Sync now retries once the lock goes.
  const lockTime = new Date().toISOString();
  google.files.set('replacement-lock', {
    id: 'replacement-lock', name: 'meridian-lock-test.msync', createdTime: lockTime,
    appProperties: { purpose: 'replace-key', holder: 'test' },
    revisions: [{ id: 'lock-rev', modifiedTime: lockTime, bytes: Buffer.alloc(0) }],
  });
  await b.setViewportSize({ width: 375, height: 812 });
  await b.getByRole('button', { name: 'Sync now' }).click();
  // A phone has one status line, the Sync status row.
  await expect(b.getByTestId('sync-status-row')).toContainText(
    'Another device is replacing the recovery code. Sync will continue when it finishes.',
  );
  expect(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  google.files.delete('replacement-lock');
  await b.getByRole('button', { name: 'Sync now' }).click();
  await expect(b.getByTestId('sync-status-row')).toContainText('Synced just now');
  await b.setViewportSize({ width: 1280, height: 720 });

  // A change on A reaches B.
  const revisions = google.vault()!.revisions.length;
  await openSection(a, 'Accounts');
  await a.getByLabel('Account name').fill('Holiday fund');
  await a.getByRole('button', { name: 'Create account' }).click();
  await expect.poll(() => google.vault()!.revisions.length, { timeout: 15_000 }).toBeGreaterThan(revisions);
  await b.reload();
  await waitForReadyState(b);
  await openSection(b, 'Accounts');
  await expect(accountItems(b)).toContainText(['Checking', 'Holiday fund', 'Savings'], { timeout: 15_000 });
  await openSection(b, 'Sync');

  // An expired sign-in pauses sync with a banner; signing in again resumes it.
  google.revokeAllTokens();
  await b.getByRole('button', { name: 'Sync now' }).click();
  const banner = b.getByTestId('sync-status');
  await expect(banner).toHaveAttribute('data-sync-kind', 'needs-sign-in');
  await banner.getByRole('button', { name: 'Sign in again' }).click();
  await b.waitForURL((url) => url.pathname === '/settings/sync' && url.hash === '');
  await waitForReadyState(b);
  await expect(b.getByTestId('sync-status-line')).toContainText('Up to date');
  await expect(b.getByTestId('sync-status')).toHaveCount(0);

  // Opening the app with an expired token renews it silently (prompt=none)
  // and lands back where it was opened, without a banner.
  await a.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('meridian-sync', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('state', 'readwrite');
      const store = tx.objectStore('state');
      const get = store.get('device');
      get.onsuccess = () => store.put({ ...get.result, token: { accessToken: 'expired', expiresAt: 0 } }, 'device');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  const silentBefore = google.signIns.filter((p) => p === 'none').length;
  await a.close(); // one tab at a time holds the on-device database
  const a2 = await deviceA.newPage();
  await a2.goto('/budget');
  await a2.waitForURL((url) => url.pathname === '/budget' && url.hash === '');
  await waitForReadyState(a2);
  expect(google.signIns.filter((p) => p === 'none').length).toBe(silentBefore + 1);
  // Move in-app, not with a reload: the renewed token is saved after the app
  // renders (it waits on the Google email lookup), and a reload before then
  // would start over from the expired token with the silent attempt used up.
  await a2.getByRole('link', { name: 'Settings', exact: true }).click();
  await a2.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: /^Sync/ }).click();
  await expect(a2.getByTestId('sync-status-line')).toContainText('Up to date');
  await openSection(a2, 'Accounts');
  await expect(accountItems(a2)).toContainText(['Checking', 'Holiday fund', 'Savings']);

  await deviceA.close();
  await deviceB.close();
});
