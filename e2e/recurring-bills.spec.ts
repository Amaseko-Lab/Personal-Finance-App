import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { settled, waitForReadyState } from './helpers';
import { FakeGoogle } from './fake-google';

/**
 * Repeating bills (issue 130) against the production build and OPFS store:
 * a bill is only ever added to the ledger when the person confirms it, and
 * bills survive a reload. "Today" is fixed so this month's bills are known.
 */

const TODAY = new Date('2026-11-03T12:00:00');

const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function noSeriousViolations(page: Page): Promise<void> {
  await settled(page);
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(audit.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
}

async function addBill(page: Page, payee: string, amount: string, nextDate: string): Promise<void> {
  await page.getByRole('region', { name: 'Upcoming bills' }).getByRole('button', { name: 'Add a repeating bill' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a repeating bill' });
  await dialog.getByLabel('Payee').fill(payee);
  await dialog.getByLabel('Amount').fill(amount);
  await dialog.getByLabel('Next date').fill(nextDate);
  await dialog.getByRole('button', { name: 'Add bill' }).click();
  await expect(dialog).toBeHidden();
}

test('a bill added on Overview is offered to confirm, and only confirming adds it', async ({ page }) => {
  await page.clock.setFixedTime(TODAY);
  await page.goto('/?seed=portfolio');
  const seeded = await waitForReadyState(page);
  const bills = page.getByRole('region', { name: 'Upcoming bills' });
  await expect(bills.getByText(/No repeating bills yet/)).toBeVisible();

  await bills.getByRole('button', { name: 'Add a repeating bill' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a repeating bill' });
  await expect(dialog.getByLabel('Payee')).toBeFocused();
  await noSeriousViolations(page);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await addBill(page, 'Landlord', '1999.99', '2026-10-31');

  // Monthly from 31 Oct: 31 Oct (missed) and 30 Nov are both still to pay.
  await expect(bills.getByTestId('bills-still-to-pay')).toHaveText('$3,999.98');
  await expect(bills.getByTestId('upcoming-bill')).toContainText('Due Oct 31, 2026 and 1 more this month');
  await noSeriousViolations(page);

  // The bill comes back from the database after a reload; nothing was added.
  await page.goto('/');
  expect((await waitForReadyState(page)).transactionCount).toBe(seeded.transactionCount);
  await expect(bills.getByTestId('bills-still-to-pay')).toHaveText('$3,999.98');

  await bills.getByRole('button', { name: 'Confirm Landlord, Oct 31, 2026' }).click();
  await expect(page.getByText('Added “Landlord” (Oct 31, 2026) to your transactions.')).toBeVisible();
  await expect(bills.getByTestId('bills-still-to-pay')).toHaveText('$1,999.99');
  // 30 Nov is not due yet, so it cannot be confirmed.
  await expect(bills.getByRole('button', { name: /^Confirm/ })).toHaveCount(0);
  await expect(bills.getByTestId('upcoming-bill')).toContainText('Nov 30, 2026');

  await page.goto('/transactions');
  expect((await waitForReadyState(page)).transactionCount).toBe(seeded.transactionCount + 1);
  await expect(page.getByRole('button', { name: 'Edit Landlord' })).toHaveCount(1);
});

test('Make repeating from an expense, then the phone home lists and stops it', async ({ page }) => {
  await page.clock.setFixedTime(TODAY);
  await page.goto('/transactions?seed=portfolio');
  const seeded = await waitForReadyState(page);
  await page.getByRole('button', { name: 'Edit Seed portfolio rent' }).first().click();
  await page.getByRole('form', { name: 'Edit transaction' }).getByRole('button', { name: 'Make repeating' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a repeating bill' });
  await expect(dialog.getByLabel('Payee')).toHaveValue('Seed portfolio rent');
  await expect(dialog.getByLabel('Amount')).toHaveValue('2000.00');
  await expect(dialog.getByLabel('How often')).toHaveValue('monthly');
  await expect(dialog.getByLabel('Next date')).toHaveValue('2026-10-02');
  await dialog.getByLabel('Next date').fill('2026-11-02');
  await dialog.getByRole('button', { name: 'Add bill' }).click();
  await expect(dialog).toBeHidden();

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  expect((await waitForReadyState(page)).transactionCount).toBe(seeded.transactionCount);
  // Phone Home lists bills under "Coming up" as the redesign board's rows: payee, due date and amount.
  const card = page.getByRole('region', { name: 'Coming up', exact: true });
  await expect(card.getByTestId('upcoming-bill')).toContainText('Seed portfolio rent');
  await expect(card.getByTestId('upcoming-bill')).toContainText('Due Mon, 2 Nov');
  await expect(card.getByTestId('upcoming-bill')).toContainText('$2,000.00');
  for (const button of await card.getByRole('button').all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await noSeriousViolations(page);

  await card.getByRole('button', { name: 'Edit Seed portfolio rent' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit repeating bill' });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await edit.getByRole('button', { name: 'Stop repeating' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop repeating' }).click();
  await expect(page.getByText(/Stopped “Seed portfolio rent”/)).toBeVisible();
  await expect(card.getByText(/No repeating bills yet/)).toBeVisible();
  await page.goto('/');
  expect((await waitForReadyState(page)).transactionCount).toBe(seeded.transactionCount);
  await expect(card.getByText(/No repeating bills yet/)).toBeVisible();
});

test('a repeating bill reaches another device through Drive sync', async ({ browser }) => {
  const google = new FakeGoogle();
  const signIn = async (page: Page): Promise<void> => {
    await page.getByRole('button', { name: 'Sign in with Google' }).click();
    await page.waitForURL((url) => url.pathname === '/settings/sync' && url.hash === '');
    await waitForReadyState(page);
  };

  const deviceA = await browser.newContext();
  await google.attach(deviceA);
  const a = await deviceA.newPage();
  await a.clock.setFixedTime(TODAY);
  await a.goto('/?seed=1');
  await waitForReadyState(a);
  await addBill(a, 'Internet', '59.90', '2026-11-15');
  await a.goto('/settings/sync');
  await waitForReadyState(a);
  await signIn(a);
  await a.getByRole('button', { name: 'Start syncing from this device' }).click();
  const code = (await a.locator('.sync-code').textContent())!.trim();
  await a.getByRole('button', { name: 'I’ve saved my recovery code' }).click();
  await expect(a.getByTestId('sync-status-line')).toContainText('Up to date');

  const deviceB = await browser.newContext();
  await google.attach(deviceB);
  const b = await deviceB.newPage();
  await b.clock.setFixedTime(TODAY);
  await b.goto('/settings/sync');
  await waitForReadyState(b);
  await signIn(b);
  await b.getByLabel('Recovery code').fill(code);
  await b.getByRole('button', { name: 'Join sync' }).click();
  await expect(b.getByTestId('sync-status-line')).toContainText('Up to date');
  await b.goto('/');
  await waitForReadyState(b);
  const bills = b.getByRole('region', { name: 'Upcoming bills' });
  await expect(bills.getByTestId('upcoming-bill')).toContainText('Internet');
  await expect(bills.getByTestId('bills-still-to-pay')).toHaveText('$59.90');
  await deviceA.close();
  await deviceB.close();
});
