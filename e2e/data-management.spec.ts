import { test, expect, type Page } from '@playwright/test';

/**
 * Stage 11 — Local Data Ownership, production E2E (real build, real OPFS).
 *
 * Uses the shipped deterministic `?seed=` corpora (checked-in synthetic data
 * only) and the real download/file-chooser surface. Restore journeys navigate
 * away from any seed URL before reload, per the repository rule, so `reload`
 * proves persisted state rather than re-running the seeder.
 *
 * The data-management panel lives on `/settings/data`. Restore flow: choose file →
 * validate → summary → typed REPLACE → atomic replace → success → app-wide re-read.
 */

const SEED_1_NET_WORTH = '$4,850.00'; // 5000 −150 −1000 checking +1000 savings (pending −70 excluded)
const HISTORY_NET_WORTH = '$36,405.00';
const LEGACY_NET_WORTH = '$1,250.00'; // legacy fixture: opening 1000 + income 250

async function gotoOverview(page: Page, path: string, expected: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByTestId('net-worth')).toHaveText(expected, { timeout: 45_000 });
}

async function gotoSettings(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: /^Data/ }).click();
  await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
}

/** A primary-nav link, scoped to the sidebar (the mobile tab-bar duplicates its labels). */
function sidebarLink(page: Page, name: string) {
  return page.getByRole('complementary', { name: 'Primary' }).getByRole('link', { name });
}

test('export a populated dataset, replace the current one, then restore it into every surface', async ({ page }) => {
  // 1. Export a populated dataset (?seed=1).
  await gotoOverview(page, '/?seed=1', SEED_1_NET_WORTH);
  await gotoSettings(page);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^meridian-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const backupPath = await download.path();
  expect(backupPath).not.toBeNull();

  // 2. Modify the current dataset: add an account, then switch to a different corpus
  //    (?seed=history) so restored vs. pre-restore numbers differ noticeably.
  await page.goto('/settings/accounts');
  await page.getByLabel('Account name').fill('Stage 11 temp');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Stage 11 temp').first()).toBeVisible();
  await gotoOverview(page, '/?seed=history', HISTORY_NET_WORTH);
  await gotoSettings(page);

  // 3. Restore the exported backup. The summary warns the entire dataset is replaced.
  await page.getByLabel('Choose a backup file').setInputFiles(backupPath!);
  await expect(page.getByRole('heading', { name: 'What is in this backup' })).toBeVisible();
  await expect(page.getByText(/entire dataset/).first()).toBeVisible();

  // Destructive confirmation is gated: a wrong word keeps the action disabled.
  const replaceButton = page.getByRole('button', { name: 'Replace my data' });
  await page.getByLabel('Type REPLACE to confirm').fill('NOPE');
  await expect(replaceButton).toBeDisabled();
  await page.getByLabel('Type REPLACE to confirm').fill('REPLACE');
  await expect(replaceButton).toBeEnabled();

  // Keyboard completion: Tab from the confirmation input reaches the action; Enter commits.
  await page.getByLabel('Type REPLACE to confirm').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');

  // 4. Success is announced. (The app-level Overview model re-reading IN SESSION, with no
  //    route change, is proven by src/test/app/data-invalidation.test.tsx; the shell's figure
  //    rail that showed it here was removed in design round 4. Step 6 reads it on Overview.)
  await expect(page.getByText(/Backup restored/)).toBeVisible({ timeout: 45_000 });

  // 5. The settings account list shows the payload's dataset, not the pre-restore history one
  //    (reached through the in-app links, so still the same session).
  await page.getByRole('link', { name: 'Back to Settings' }).click();
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link', { name: /^Accounts/ }).click();
  const accountsSection = page.locator('section.settings-section').filter({ has: page.getByRole('heading', { name: 'Accounts' }) });
  const accountRows = accountsSection.getByRole('row');
  await expect(accountRows.filter({ hasText: 'Checking' }).first()).toBeVisible();
  await expect(accountRows.filter({ hasText: 'Savings' }).first()).toBeVisible();
  await expect(accountRows.filter({ hasText: 'Credit Card' })).toHaveCount(0);
  await expect(accountRows.filter({ hasText: 'Old Savings' })).toHaveCount(0);

  // 6. The Overview page re-reads too: the ledger/net-worth is the restored value,
  //    and the pre-restore history headline is gone.
  await sidebarLink(page, 'Overview').click();
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });
  await expect(page.getByText(HISTORY_NET_WORTH)).toHaveCount(0);

  // 7. Reload (no seed URL present) and confirm persistence.
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });
});

test('malformed and unsupported backups are rejected and change nothing', async ({ page }) => {
  await gotoOverview(page, '/?seed=1', SEED_1_NET_WORTH);
  await gotoSettings(page);

  // Unsupported future format version: rejected, nothing written, explicit reassurance.
  await page.getByLabel('Choose a backup file').setInputFiles('e2e/fixtures/backup-unsupported-version.json');
  await expect(page.getByRole('alert')).toContainText(/unsupported backup format version/);
  await expect(page.getByRole('alert')).toContainText(/Nothing was changed/);

  // Truncated (invalid) JSON.
  await page.getByLabel('Choose a backup file').setInputFiles('e2e/fixtures/backup-truncated.json');
  await expect(page.getByRole('alert')).toContainText(/backup JSON is not valid JSON/);

  // Nothing changed: the ledger still shows the original dataset.
  await sidebarLink(page, 'Overview').click();
  await expect(page.getByTestId('net-worth')).toHaveText(SEED_1_NET_WORTH, { timeout: 45_000 });
});

test('legacy format 1 restore is labelled honestly and repopulates newer collections empty', async ({ page }) => {
  // Start from a corpus that HAS savings goals, so we can prove they are emptied.
  await gotoOverview(page, '/?seed=history', HISTORY_NET_WORTH);
  await sidebarLink(page, 'Goals').click();
  await expect(page.getByText('Car fund').first()).toBeVisible();
  await gotoSettings(page);

  await page.getByLabel('Choose a backup file').setInputFiles('e2e/fixtures/backup-legacy-v1.json');
  await expect(page.getByRole('heading', { name: 'What is in this backup' })).toBeVisible();
  await expect(page.getByText(/This is a legacy format 1 backup/).first()).toBeVisible();
  await expect(page.getByText(/does not include/).first()).toContainText(/will be empty/);
  await expect(page.getByText(/entire dataset/).first()).toBeVisible();

  await page.getByLabel('Type REPLACE to confirm').fill('REPLACE');
  await page.getByRole('button', { name: 'Replace my data' }).click();
  await expect(page.getByText(/Backup restored/)).toBeVisible({ timeout: 45_000 });

  // The legacy dataset fully replaces the current one: goals are emptied, net worth
  // becomes the legacy value.
  await sidebarLink(page, 'Goals').click();
  await expect(page.getByText('Car fund')).toHaveCount(0);
  await sidebarLink(page, 'Overview').click();
  await expect(page.getByTestId('net-worth')).toHaveText(LEGACY_NET_WORTH, { timeout: 45_000 });
});

test('storage durability and integrity surfaces render honestly, including compact viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings/data?seed=1');
  await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible({ timeout: 45_000 });

  // Compact: storage sits in "Storage and checks", the rarer rows behind Details, the browser note behind Info.
  await page.locator('summary', { hasText: 'Storage and checks' }).click();
  await page.locator('summary', { hasText: /^Details$/ }).click();
  await page.getByRole('button', { name: 'About storage details' }).click();
  // Durability rows render the classifier's values, never a fabricated guarantee.
  await expect(page.getByRole('cell', { name: 'Storage backend' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Durability' })).toBeVisible();
  await expect(page.getByText(/Durable|Best effort|Unavailable|Unknown/).first()).toBeVisible();
  await expect(page.getByText(/These details come from your browser/).first()).toBeVisible();

  // Integrity is non-destructive and reports clean on a healthy store.
  await page.getByRole('button', { name: 'Run integrity check' }).click();
  await expect(page.getByText('No storage problems found.')).toBeVisible({ timeout: 10_000 });

  // An explicit durable-storage request resolves to one of its real outcomes (best-effort in headless).
  await page.getByRole('button', { name: 'Request durable storage' }).click();
  await expect(
    page.getByText(/Persistent storage granted|Persistent storage was not granted|Could not respond|durable-storage request failed|^Granted\.$|^Not granted\.$/),
  ).toBeVisible({ timeout: 15_000 });

  // Single-DOM compact layout: no horizontal overflow at 390px on the Data settings page.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(2);
});
test('the Settings list and the Data row show the backup status, and a download updates it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/settings?seed=1');
  const list = page.getByRole('navigation', { name: 'Settings sections' });
  await expect(list.getByRole('link', { name: /^Export or restore data\s*Needs attention:\s*No backup yet/ })).toBeVisible({ timeout: 45_000 });
  await expect(list.getByRole('link', { name: /^Sync\s*(Off|Not set up yet)/ })).toBeVisible();

  await list.getByRole('link', { name: /^Export or restore data/ }).click();
  const row = page.getByTestId('backup-status');
  await expect(row).toContainText('No backup yet');
  await page.getByRole('button', { name: 'About backup status' }).click();
  await expect(page.getByRole('note').filter({ hasText: 'cannot tell whether the file was kept' })).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  await downloadPromise;
  await expect(row).toContainText('Last backup:');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(2);
});
