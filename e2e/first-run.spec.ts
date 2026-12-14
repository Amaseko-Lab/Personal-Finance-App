import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

async function checkLayout(page: Page, label: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), label).toBe(true);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations, label).toEqual([]);
}

test('Reports opens the latest recorded month and keeps explicit month links', async ({ page }) => {
  await page.goto('/reports?seed=reports');
  await waitForReadyState(page);
  await expect(page).toHaveURL(/month=2026-09/);
  await expect(page.getByRole('heading', { name: 'Spending by category · September 2026' })).toBeVisible();
  await page.goto('/reports?month=2026-08');
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Spending by category · August 2026' })).toBeVisible();
  await page.reload();
  await waitForReadyState(page);
  await expect(page.getByRole('heading', { name: 'Spending by category · August 2026' })).toBeVisible();
});

for (const width of [375, 1440]) {
  test(`fresh profile welcome and empty routes at ${width}px, including Extra large text`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await waitForReadyState(page);
    await expect(page.getByRole('heading', { name: 'Welcome to Meridian' })).toBeVisible();
    if (width < 768) {
      // Phone: a short line, with the full privacy sentence one tap away.
      await expect(page.getByText('Your data stays on this device.')).toBeVisible();
      await page.getByRole('button', { name: 'About your data' }).click();
    }
    await expect(page.getByText(/Everything you enter stays on this device/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Set up an account' })).toHaveAttribute('href', '/transactions?setup=account');
    await expect(page.getByRole('link', { name: 'Import a statement' })).toHaveAttribute('href', '/transactions?setup=import');
    await expect(page.getByText(/sample data/i)).toHaveCount(0);
    await checkLayout(page, 'welcome');
    await page.screenshot({ path: test.info().outputPath('welcome.png'), fullPage: true });
    if (width === 375) {
      for (const name of ['Set up an account', 'Import a statement']) {
        const box = await page.getByRole('link', { name }).boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(48);
      }
    }

    for (const [route, title] of [
      ['/', 'Welcome to Meridian'],
      ['/transactions', 'Welcome to Meridian'],
      ['/goals', 'No savings goals yet'],
      ['/plan', 'Nothing to project from yet'],
      ['/investments', 'No investment accounts yet'],
      ['/reports', 'No spending to report yet'],
    ]) {
      await page.goto(route!);
      await waitForReadyState(page);
      await expect(page.getByRole('heading', { name: title!, exact: true })).toBeVisible();
      // The rail is owned by another issue. Page bodies must show guidance,
      // with no fabricated summary or money readouts before facts exist.
      await expect(page.locator('.overview-page .meridian-readout, .mobile-home-page .meridian-readout, .goals-page .meridian-readout, .plan-page .meridian-readout, .investments-page .meridian-readout, .reports-page .meridian-readout')).toHaveCount(0);
      await checkLayout(page, route!);
      await page.evaluate(() => document.documentElement.setAttribute('data-text-size', 'xl'));
      await checkLayout(page, `${route} Extra large`);
    }

    await page.goto('/transactions?setup=account');
    await waitForReadyState(page);
    await expect(page.getByLabel('Account name')).toBeVisible();
    await checkLayout(page, 'account form');
    await page.evaluate(() => document.documentElement.setAttribute('data-text-size', 'xl'));
    await checkLayout(page, 'account form Extra large');
    await page.getByLabel('Account name').fill('Everyday');
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.getByRole('main').getByRole('button', { name: width < 768 ? 'Filter and sort' : 'Import', exact: true })).toBeVisible();
    await page.goto('/');
    await waitForReadyState(page);
    await expect(page.getByRole('heading', { name: 'Your account is ready' })).toBeVisible();
    await expect(page.getByTestId('net-worth')).toHaveCount(0);
    await checkLayout(page, 'account without transactions');
    await page.getByRole('link', { name: 'Add your first transaction' }).click();
    await expect(page.getByRole('form', { name: 'Add transaction', exact: true })).toBeVisible();
  });

  test(`first-run import creates its account then opens the existing import flow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await waitForReadyState(page);
    await page.getByRole('link', { name: 'Import a statement' }).click();
    await expect(page.getByText(/First, name the account/)).toBeVisible();
    await page.getByLabel('Account name').fill('Statement account');
    await page.getByRole('button', { name: 'Create account and import' }).click();
    const chooser = page.getByRole('dialog', { name: 'Import transactions' });
    await expect(chooser).toBeVisible();
    await expect(chooser.getByRole('button', { name: 'CSV', exact: true })).toBeVisible();
    await expect(chooser.getByRole('button', { name: 'Bank statement (OFX, QFX or QIF)' })).toBeVisible();
    await checkLayout(page, 'import chooser');
    await chooser.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('main').getByRole('button', { name: width < 768 ? 'Filter and sort' : 'Import', exact: true })).toBeFocused();
    await page.reload();
    await waitForReadyState(page);
    await expect(chooser).toHaveCount(0);
  });
}
