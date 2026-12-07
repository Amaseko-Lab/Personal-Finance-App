import { test, expect, type Page } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { browserOffline, pickMonth, waitForReadyState, waitForServiceWorkerControl } from './helpers';

/**
 * Stage 13 — PWA install / offline productization, against the PRODUCTION
 * build (vite preview, Chromium) and the real OPFS Store.
 *
 * Offline is real Playwright browser-context offline mode, never a
 * `navigator.onLine` mock. Cache Storage is inspected only as application-shell
 * evidence; every financial assertion is read back through the booted Store.
 */

const DIST = join(process.cwd(), 'dist');
const OFFLINE_READY = 'Offline. Changes are saved on this device.';

async function distFiles(dir = DIST): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? distFiles(join(dir, entry.name))
        : Promise.resolve([`/${relative(DIST, join(dir, entry.name)).split(sep).join('/')}`]),
    ),
  );
  return nested.flat();
}

function precacheOf(sw: string): string[] {
  const match = /const PRECACHE_URLS = (\[[^\n]*\]);/.exec(sw);
  if (match === null) throw new Error('sw.js has no PRECACHE_URLS list');
  return JSON.parse(match[1]!) as string[];
}

/** Click Previous/Next until the budget heading shows the seed month (2026-08). */
async function goToSeedMonth(page: Page): Promise<void> {
  const now = new Date();
  const delta = (now.getFullYear() - 2026) * 12 + (now.getMonth() + 1 - 8);
  const button = delta > 0 ? 'Previous month' : 'Next month';
  for (let i = 0; i < Math.abs(delta); i++) {
    await page.getByRole('button', { name: button }).click();
  }
  await expect(page.getByText('August 2026')).toBeVisible();
}

const groceriesRow = (page: Page) => page.locator('tr').filter({ hasText: 'groceries' }).first();

test('production build ships a valid, installable manifest and a complete versioned precache', async ({ page, request, browserName }) => {
  const sw = await (await request.get('/sw.js')).text();
  const precache = precacheOf(sw);
  const cacheName = /const CACHE_NAME = '(meridian-shell-[0-9a-f]{16})';/.exec(sw)?.[1];
  expect(cacheName).toBeDefined();
  expect(sw).not.toContain('__MERIDIAN_');

  // Exactly the generated output (minus the worker script itself) is precached,
  // including the SQLite worker chunks and sqlite3.wasm.
  const files = (await distFiles()).filter((file) => file !== '/sw.js').sort();
  expect([...precache].sort()).toEqual(files);
  expect(precache.some((url) => /^\/assets\/db\.worker-.*\.js$/.test(url))).toBe(true);
  expect(precache.some((url) => /^\/assets\/sqlite3-opfs-async-proxy-.*\.js$/.test(url))).toBe(true);
  expect(precache.some((url) => /^\/assets\/sqlite3-.*\.wasm$/.test(url))).toBe(true);

  // Every resource the built HTML references is in the same install transaction.
  const html = await readFile(join(DIST, 'index.html'), 'utf8');
  const referenced = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((match) => match[1]!);
  expect(referenced.length).toBeGreaterThan(3);
  for (const url of referenced) expect(precache).toContain(url);

  // Manifest contract and every referenced icon.
  const manifestResponse = await request.get('/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    name: string; short_name: string; id: string; start_url: string; scope: string; display: string;
    theme_color: string; background_color: string;
    icons: { src: string; sizes: string; type: string; purpose?: string }[];
  };
  expect(manifest).toMatchObject({
    name: 'Meridian', short_name: 'Meridian', id: '/', start_url: '/', scope: '/',
    display: 'standalone', theme_color: '#0A0B1C', background_color: '#0A0B1C',
  });
  expect(manifest.icons.map((icon) => icon.sizes).sort()).toEqual(['192x192', '512x512', '512x512']);
  expect(manifest.icons.filter((icon) => icon.purpose === 'maskable')).toHaveLength(1);
  for (const icon of manifest.icons) {
    const response = await request.get(icon.src);
    expect(response.ok()).toBe(true);
    expect(response.headers()['content-type']).toContain(icon.type);
    // PNG IHDR: width and height are big-endian uint32 at bytes 16 and 20.
    const body = await response.body();
    expect(`${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`).toBe(icon.sizes);
    expect(precache).toContain(icon.src);
  }
  for (const url of ['/icons/favicon.svg', '/icons/favicon-32.png', '/icons/apple-touch-icon.png']) {
    expect((await request.get(url)).ok()).toBe(true);
    expect(precache).toContain(url);
  }

  // The browser itself agrees the app is installable once the worker controls it.
  await page.goto('/');
  await waitForReadyState(page);
  const readiness = await waitForServiceWorkerControl(page);
  expect(readiness.updateViaCache).toBe('none');
  expect(readiness.scope).toBe('http://localhost:4173/');
  expect(readiness.scriptURL).toBe('http://localhost:4173/sw.js');
  expect(readiness.cacheNames).toEqual([cacheName]);
  expect(readiness.cachedPaths).toEqual([...precache].sort());

  // The installability report comes from Chromium's DevTools protocol; other engines have no equivalent.
  if (browserName !== 'chromium') {
    test.info().annotations.push({ type: 'engine limit', description: `${browserName}: no DevTools installability report` });
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const manifestReport = await cdp.send('Page.getAppManifest');
  expect(manifestReport.errors).toEqual([]);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Playwright's browser contexts are off-the-record, which full Chromium
  // reports as `in-incognito` (the old headless shell did not, issue #49).
  // That is the test harness, not the app; every other error still fails.
  expect(installabilityErrors.filter((error) => error.errorId !== 'in-incognito')).toEqual([]);
});

test('after one online visit, the installed app relaunches offline, reopens OPFS and recovers the same facts', async ({ page, browserName }) => {
  test.skip(browserName === 'firefox', "Playwright's offline mode does not reach service-worker fetches in Firefox, so offline cannot be proven there");
  // 1–2. Online first visit; the real service worker registers, activates and controls.
  await page.goto('/budget?seed=1');
  const seeded = await waitForReadyState(page);
  expect(seeded.seeded).toBe(true);
  expect(seeded.transactionCount).toBe(5);
  const readiness = await waitForServiceWorkerControl(page);
  expect(readiness.updateViaCache).toBe('none');
  const shellPaths = readiness.cachedPaths;

  // 3. Create identifiable facts through the real production Store.
  // (a) A budget assignment: remaining = 200.00 assigned − 150.00 cleared spent.
  await goToSeedMonth(page);
  const assignment = groceriesRow(page).getByLabel('Assigned for groceries');
  await assignment.fill('200.00');
  await assignment.press('Enter');
  await expect(groceriesRow(page)).toContainText('+$50.00');

  // (b) A ledger expense.
  await page.goto('/transactions');
  await waitForReadyState(page);
  await page.getByRole('button', { name: 'Add transaction' }).click();
  const form = page.getByRole('form', { name: 'Add transaction' });
  await form.getByLabel('Account').selectOption('acc-checking');
  await form.getByLabel('Date').fill('2026-08-06');
  await form.getByLabel('Amount').fill('42.50');
  await form.getByLabel('Type', { exact: true }).selectOption('expense');
  await form.getByLabel('Memo').fill('Offline proof coffee');
  await form.getByRole('button', { name: 'Add transaction' }).click();
  // Wait for the committed write (form closed, ledger re-read), not the form's own memo text.
  await expect(form).toHaveCount(0);
  await expect(page.locator('.txn-pagination__summary')).toContainText('6 records');
  await expect(page.getByRole('button', { name: 'Edit Offline proof coffee' })).toBeVisible();

  // (c) A savings goal with a signed contribution.
  await page.goto('/goals');
  await waitForReadyState(page);
  await pickMonth(page, 'goals-month', '2026-08');
  await page.getByRole('button', { name: 'New goal' }).click();
  const goalForm = page.getByRole('form', { name: 'Goal form' });
  await goalForm.getByLabel('Goal name').fill('Offline proof reserve');
  await goalForm.getByLabel('Target amount').fill('1000.00');
  await goalForm.getByLabel('Target month').fill('2026-12');
  await goalForm.getByRole('button', { name: 'Save goal' }).click();
  const goalCard = page.getByRole('article', { name: 'Offline proof reserve' });
  await goalCard.getByRole('button', { name: 'Add contribution to Offline proof reserve' }).click();
  const contribution = page.getByRole('form', { name: 'Contribution for Offline proof reserve' });
  await contribution.getByLabel('Contribution amount').fill('321.00');
  await contribution.getByLabel('Contribution date').fill('2026-08-05');
  await contribution.getByRole('button', { name: 'Save contribution' }).click();
  await expect(goalCard.getByRole('listitem').getByText('+$321.00')).toBeVisible();
  // Derived from all three new facts: cleared liquid 4,807.50 (after the 42.50
  // expense) − 50.00 unspent groceries envelope (200.00 − 150.00) − 321.00 reserved.
  const AVAILABLE_TO_BUDGET = '+$4,436.50';
  await expect(page.getByTestId('available-to-budget')).toHaveText(AVAILABLE_TO_BUDGET);

  // 4. Leave every seed/test-affordance URL; confirm the online derived state once.
  await page.goto('/');
  const online = await waitForReadyState(page);
  expect(online.seeded).toBe(false);
  expect(online.transactionCount).toBe(6);
  // Cleared net worth: seeded checking 3,850.00 + savings 1,000.00 − the new cleared 42.50 expense.
  await expect(page.getByTestId('net-worth')).toHaveText('$4,807.50');

  // Financial facts never entered Cache Storage or localStorage.
  const storage = await page.evaluate(async () => ({
    cacheNames: await caches.keys(),
    localStorageKeys: Object.keys(localStorage),
  }));
  expect(storage.cacheNames).toEqual(readiness.cacheNames);
  expect(storage.localStorageKeys).toEqual([]);
  expect((await waitForServiceWorkerControl(page)).cachedPaths).toEqual(shellPaths);

  // 5–7. Real browser-context offline mode, then a full reload of the production app.
  const network = await browserOffline(page);
  await network.assertOffline();
  await page.reload();
  const relaunched = await waitForReadyState(page);
  await network.assertOffline();
  expect(page.url()).toBe('http://localhost:4173/');
  expect(relaunched.seeded).toBe(false);
  expect(relaunched.backend).toBe(online.backend);
  expect(relaunched.accountCount).toBe(online.accountCount);
  expect(relaunched.transactionCount).toBe(6);

  // 8–9. Same facts, and state derived from them, read from the reopened OPFS Store.
  await expect(page.getByTestId('net-worth')).toHaveText('$4,807.50');

  // 11. Honest offline status: cached shell + local data, no cloud sync implied.
  const status = page.getByTestId('pwa-status');
  await expect(status).toHaveAttribute('data-pwa-kind', 'offline-ready');
  await expect(status).toHaveText(OFFLINE_READY);
  await expect(page.getByText('Your local database could not be opened')).toHaveCount(0);

  // 10. Representative local routes while offline — in-app navigation…
  const sidebar = page.getByRole('complementary', { name: 'Primary' });
  await sidebar.getByRole('link', { name: 'Transactions' }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole('button', { name: 'Edit Offline proof coffee' })).toBeVisible();
  await expect(page.locator('.txn-pagination__summary')).toContainText('6 records');

  await sidebar.getByRole('link', { name: 'Budget' }).click();
  await expect(page).toHaveURL(/\/budget$/);
  await goToSeedMonth(page);
  await expect(groceriesRow(page)).toContainText('+$50.00');

  // …and direct BrowserRouter deep links, each a full offline document load
  // that boots the real OPFS Store again.
  await page.goto('/goals');
  const goalsDeepLink = await waitForReadyState(page);
  await network.assertOffline();
  expect(goalsDeepLink.transactionCount).toBe(6);
  await pickMonth(page, 'goals-month', '2026-08');
  const recoveredGoal = page.getByRole('article', { name: 'Offline proof reserve' });
  await expect(recoveredGoal).toBeVisible();
  await expect(recoveredGoal.getByRole('listitem').getByText('+$321.00')).toBeVisible();
  await expect(page.getByTestId('available-to-budget')).toHaveText(AVAILABLE_TO_BUDGET);
  await expect(page.getByTestId('pwa-status')).toHaveText(OFFLINE_READY);

  await page.goto('/budget');
  await waitForReadyState(page);
  await network.assertOffline();
  await goToSeedMonth(page);
  await expect(groceriesRow(page)).toContainText('+$50.00');

  await page.goto('/transactions');
  await waitForReadyState(page);
  await network.assertOffline();
  await expect(page.getByRole('button', { name: 'Edit Offline proof coffee' })).toBeVisible();
  await expect(page.getByTestId('pwa-status')).toHaveAttribute('data-pwa-kind', 'offline-ready');

  // Reconnecting clears the offline banner without a reload or an update prompt.
  await network.goOnline();
  await expect(page.getByTestId('pwa-status')).toHaveCount(0);
});

test('when the cached shell is unavailable offline, the fallback is honest and OPFS data is intact on reconnect', async ({ page, context, browserName }) => {
  test.skip(browserName === 'firefox', "Playwright's offline mode does not reach service-worker fetches in Firefox, so offline cannot be proven there");
  await page.goto('/transactions?seed=1');
  await waitForReadyState(page);
  await waitForServiceWorkerControl(page);
  await page.goto('/transactions');
  await waitForReadyState(page);

  // Simulate a missing required shell resource (the only Cache Storage write in
  // this suite — it removes an app-shell entry, never financial data).
  await page.evaluate(async () => {
    const [name] = (await caches.keys()).filter((key) => key.startsWith('meridian-shell-'));
    await (await caches.open(name!)).delete('/index.html');
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page).toHaveTitle('Meridian · offline');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Meridian cannot open its cached application shell');
  await expect(page.getByText('Reconnect to the network, then reload Meridian')).toBeVisible();
  await expect(page.getByText('does not mean your OPFS data was lost')).toBeVisible();
  await expect(page.getByText('Your local database could not be opened')).toHaveCount(0);

  // Reconnect: the real app returns with the same OPFS facts.
  await context.setOffline(false);
  await page.reload();
  const recovered = await waitForReadyState(page);
  expect(recovered.seeded).toBe(false);
  expect(recovered.transactionCount).toBe(5);
  await expect(page.getByText('Seed groceries')).toBeVisible();
});
