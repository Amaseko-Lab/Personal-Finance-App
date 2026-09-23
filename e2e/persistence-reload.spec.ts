import { test, expect, type Page } from '@playwright/test';

/**
 * §10 — OPFS reload durability, proven in a real browser against the PRODUCTION
 * build (vite preview). Flow:
 *   1. load the harness with ?seed=1 → it writes a known marker record to OPFS;
 *   2. reload the page → a fresh JS context/worker reopens the SAME OPFS file;
 *   3. assert the marker + exact Money value survived.
 */
async function stateOf(page: Page): Promise<Record<string, unknown>> {
  await page.waitForFunction(
    () => {
      const el = document.getElementById('root');
      return el !== null && (el.dataset.state ?? 'loading') !== 'loading';
    },
    undefined,
    { timeout: 45_000 },
  );
  return page.evaluate(() => JSON.parse(document.getElementById('root')!.textContent!));
}

test('OPFS database survives a page reload with exact money', { tag: '@cross-browser' }, async ({ page }) => {
  // Record console errors so a worker/OPFS failure is visible in the failure report.
  const consoleErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  // Pass 1: seed known records (marker salary +$5,000 on checking).
  await page.goto('/src/spike/harness.html?seed=1');
  const seeded = await stateOf(page);
  expect(seeded.ok).toBe(true);
  expect(seeded.opfs).toBe(true);
  // Must not be the 'unavailable' backend.
  expect(seeded.backend).not.toBe('unavailable');
  expect(seeded.marker).toBe('written');

  // Pass 2: re-open the same origin WITHOUT the seed param (equivalent to a
  // page reload for durability: fresh JS context/worker reopening the same
  // OPFS file). It must recover the marker written in pass 1.
  await page.goto('/src/spike/harness.html');
  const checked = await stateOf(page);
  expect(checked.ok).toBe(true);
  expect(checked.marker).toBe('found');
  expect(checked.txCount).toBeGreaterThan(0);
  // Exact Money round-trip: +$5,000.00 == 500000 minor units.
  expect(checked.checkingBalanceMinor).toBe('500000');
  // Report the backend actually used (opfs-sahpool here; opfs under isolation).
  console.log(`[browser] OPFS reload-durability OK via backend '${String(checked.backend)}'`);

  expect(consoleErrors).toEqual([]);
});