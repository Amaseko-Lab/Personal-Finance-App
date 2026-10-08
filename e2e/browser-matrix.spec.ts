import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForAppState } from './helpers';
import {
  OPFS_UNAVAILABLE_MESSAGE,
  REFUSAL_TITLE,
  missingWorkerOpfsApis,
  removeOpfsFromDbWorker,
} from './browser-matrix-helpers';

/**
 * Opt-in engine matrix (`npm run test:e2e:matrix`): Chromium, Firefox, WebKit.
 *
 * This is a measurement, not a support claim. Each engine must be HONEST:
 *   - when its dedicated worker exposes the origin-private file system (OPFS),
 *     the real SQLite-WASM Store opens on `opfs-sahpool` and data survives a
 *     fresh document;
 *   - when it does not, Meridian refuses with the "private on-device storage"
 *     explanation — never a raw script error, never a non-durable store.
 * The engine's capability is measured at run time and attached to the report;
 * the measured outcomes are recorded in docs/research/BROWSER_MATRIX_RESULTS.md.
 */

async function expectRefusal(page: Page): Promise<void> {
  await expect(page.getByText(REFUSAL_TITLE)).toBeVisible();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText(OPFS_UNAVAILABLE_MESSAGE);
  await expect(alert).toContainText('Nothing has been written or lost');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  // No data surface is ever rendered on top of a refused store.
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByText('Seed groceries')).toHaveCount(0);
}

async function expectRefusedState(page: Page): Promise<void> {
  const state = await waitForAppState(page);
  expect(state.ok, 'the store must not open without OPFS').toBe(false);
  if (state.ok) return;
  expect(state.error).toBe(OPFS_UNAVAILABLE_MESSAGE);
}

async function auditSeriousOrCritical(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  await test.info().attach(`axe-${label}`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const blocking = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(' ')}`));
  expect(blocking, `${label}: serious/critical axe violations`).toEqual([]);
}

test('boot matches the engine: a durable OPFS store where the worker has OPFS, the clear refusal where not', async ({ page, browserName }) => {
  const missing = await missingWorkerOpfsApis(page);
  const engine = `${browserName} ${page.context().browser()?.version() ?? '(unknown version)'}`;
  test.info().annotations.push({
    type: 'worker-opfs',
    description: missing.length === 0 ? `${engine}: all required OPFS APIs present` : `${engine}: missing ${missing.join(', ')}`,
  });
  await page.goto('/transactions?seed=1');
  const state = await waitForAppState(page);
  test.info().annotations.push({ type: 'boot', description: `${engine}: ${JSON.stringify(state)}` });

  if (missing.length === 0) {
    expect(state, 'an engine with OPFS must open the real durable store').toMatchObject({
      ok: true,
      backend: 'opfs-sahpool',
      transactionCount: 5,
      seeded: true,
    });
    // A fresh document without the seed switch re-reads the same OPFS file.
    await page.goto('/transactions');
    const reopened = await waitForAppState(page);
    expect(reopened).toMatchObject({ ok: true, backend: 'opfs-sahpool', transactionCount: 5, seeded: false });
    await expect(page.getByRole('row', { name: /Seed groceries/ })).toContainText('−$150.00');
    return;
  }

  // No OPFS in the worker: the explicit refusal, on every data route, and on retry.
  if (state.ok) throw new Error(`Store opened without OPFS on backend '${state.backend}'`);
  expect(state.error).toBe(OPFS_UNAVAILABLE_MESSAGE);
  await expectRefusal(page);
  for (const path of ['/', '/budget', '/settings']) {
    await page.goto(path);
    await expectRefusedState(page);
    await expectRefusal(page);
  }
  await page.getByRole('button', { name: 'Try again' }).click();
  await expectRefusal(page);
});

test.describe('without OPFS in the DB worker (APIs removed)', () => {
  // The production service worker would otherwise serve the worker script
  // from the shell cache and bypass the network route.
  test.use({ serviceWorkers: 'block' });

  test('refuses clearly, writes nothing, stays refused on retry, and the refusal is accessible', async ({ page }) => {
    await removeOpfsFromDbWorker(page);
    await page.goto('/transactions?seed=1');
    await expectRefusedState(page);
    await expectRefusal(page);

    await page.getByRole('button', { name: 'Try again' }).click();
    await expectRefusal(page);

    await auditSeriousOrCritical(page, 'opfs-refusal');
  });
});
