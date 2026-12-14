import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 15 — the Plan workspace in the production build against the
 * real OPFS Store, using the deterministic `?seed=portfolio` corpus. The
 * starting point is the market-value net worth ($79,050.00) and the trailing
 * surplus is +$3,000.00 a month.
 *
 * The Plan averages the 12 complete months before today's month, and the seed
 * has fixed months (2025-10 … 2026-09). Each test pins today to 2026-10 (the
 * month the unit tests use), so the window is exactly the seeded year; on the
 * real clock, every month after 2026-10 adds an empty month to the average.
 */

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-15T12:00:00'));
});

test('a plan saves, re-projects on edit, persists across a reload, and compares with a copy', async ({ page }) => {
  await page.goto('/plan?seed=portfolio');
  const state = await waitForReadyState(page);
  expect(state.seeded).toBe(true);
  await expect(page.getByTestId('plan-start')).toContainText('$79,050.00', { timeout: 45_000 });
  await expect(page.getByTestId('plan-surplus')).toContainText('+$3,000.00');
  await expect(page.getByText(/Default assumptions \(not saved\)/)).toBeVisible();

  await page.getByRole('button', { name: 'Save as my plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plan saved.' })).toBeVisible();

  const finalNetWorth = page.getByTestId('plan-final-net-worth');
  const before = await finalNetWorth.textContent();
  const input = page.getByLabel('Investment return (%/yr)');
  await input.fill('8');
  await expect(finalNetWorth).not.toHaveText(before ?? '');
  const edited = await finalNetWorth.textContent();
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Scenario saved.' })).toBeVisible();

  // Leave the seed URL, then reload: the plan comes from the persisted Store.
  await page.goto('/plan');
  await waitForReadyState(page);
  await expect(page.getByLabel('Investment return (%/yr)')).toHaveValue('8', { timeout: 45_000 });
  await expect(page.getByTestId('plan-final-net-worth')).toHaveText(edited ?? '');

  await page.getByRole('button', { name: 'Duplicate' }).click();
  const compare = page.getByTestId('plan-compare');
  await expect(compare).toBeVisible();
  await expect(compare).toContainText('Base plan (copy)');
});

test('the plan page fits a phone-width viewport without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/plan?seed=portfolio');
  await waitForReadyState(page);
  await expect(page.getByTestId('plan-start')).toContainText('$79,050.00', { timeout: 45_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

for (const width of [375, 768, 1024, 1440]) {
  test(`results precede assumptions and Plan fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/plan?seed=portfolio');
    await waitForReadyState(page);
    const lead = page.getByTestId('plan-final');
    const input = page.getByLabel('Scenario name');
    await expect(lead).toBeVisible({ timeout: 45_000 });
    // Phone: the assumptions open from one button under the results.
    if (width < 768) await page.getByRole('button', { name: 'Adjust assumptions' }).click();
    await expect(page.getByTestId('projection-readout')).toHaveCount(0);
    const chart = page.getByRole('group', { name: /Use the arrow keys/ });
    const leadBox = (await lead.boundingBox())!;
    const inputBox = (await input.boundingBox())!;
    const chartBox = (await chart.boundingBox())!;
    await page.screenshot({ path: test.info().outputPath(`plan-${width}.png`), fullPage: true });
    if (width >= 1024) {
      expect(leadBox.y + leadBox.height).toBeLessThan(900);
      expect(inputBox.y + inputBox.height).toBeLessThan(900);
      expect(chartBox.y).toBeLessThan(900);
      expect(leadBox.x + leadBox.width).toBeLessThanOrEqual(inputBox.x);
    } else {
      expect(chartBox.y + chartBox.height).toBeLessThan(inputBox.y);
    }
    expect(await input.evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
    if (width === 1440) {
      const labels = page.locator('.plan-form .meridian-field__label');
      for (const label of await labels.all()) {
        expect(await label.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length;
        })).toBe(1);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (width === 375 || width === 1440) {
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    }
    await chart.focus();
    await expect(page.getByTestId('projection-readout')).toBeVisible();
    await page.keyboard.press('Home');
    await expect(page.getByTestId('projection-readout')).toContainText('Now');
    if (width >= 768) {
      await page.keyboard.press('Tab');
      await expect(page.getByRole('region', { name: /by year \(exact values\)/ })).toBeFocused();
    } else {
      await expect(page.getByRole('table', { name: /by year/ })).toHaveCount(1);
    }
  });
}

test('Plan fits at 375px with Extra large text and phone touch targets', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addInitScript(() => localStorage.setItem('meridian.textsize.v1', 'xl'));
  await page.goto('/plan?seed=portfolio');
  await waitForReadyState(page);
  await expect(page.getByTestId('plan-final')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Adjust assumptions' }).click();
  await expect(page.getByLabel('Scenario name')).toBeVisible();
  for (const control of await page.locator('.plan-page button, .plan-page .meridian-input, .plan-form__check, .plan-form__radios label').all()) {
    // Rounded to 0.01px: Firefox reports a 48px box at a fractional y as 47.99998px.
    const box = (await control.boundingBox())!;
    expect(Math.round(box.height * 100) / 100).toBeGreaterThanOrEqual(48);
    expect(Math.round(box.width * 100) / 100).toBeGreaterThanOrEqual(48);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('phone Plan uses the approved board: forecast card with the chart inside, then the milestones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/plan?seed=portfolio');
  await waitForReadyState(page);
  const hero = page.getByTestId('plan-final');
  await expect(hero).toContainText(/Net worth in \d+ years, if you stick to your plan/, { timeout: 45_000 });
  await expect(hero).toContainText('Today ');
  await expect(hero.getByRole('group', { name: /Use the arrow keys/ })).toBeVisible();
  const heading = page.getByRole('heading', { level: 2, name: 'What the plan includes' });
  await expect(heading).toBeVisible();
  const heroBox = (await hero.boundingBox())!;
  const headingBox = (await heading.boundingBox())!;
  expect(heroBox.y + heroBox.height).toBeLessThan(headingBox.y);
});
