import { test, expect, type Request, type Route } from '@playwright/test';
import { waitForReadyState } from './helpers';

/**
 * Receipt scanning end to end, against a simulated OpenRouter: no request
 * leaves the browser. The key below is a placeholder that only this fake
 * accepts.
 */
const TEST_KEY = 'sk-or-e2e-placeholder';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-title',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
/** A 1x1 PNG, decoded and re-encoded as JPEG by the app before sending. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('a receipt photo is read by the chosen provider after consent, reviewed, and saved', async ({ page, context }) => {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`));
  });

  const sent: { url: string; auth: string | undefined; body: string }[] = [];
  await context.route('https://openrouter.ai/**', async (route: Route, request: Request) => {
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const url = request.url();
    if (url.includes('/models')) {
      sent.push({ url, auth: request.headers().authorization, body: '' });
      return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ data: [
        { id: 'acme/vision', name: 'Acme Vision', architecture: { input_modalities: ['text', 'image'] }, supported_parameters: ['structured_outputs'] },
      ] }) });
    }
    sent.push({ url, auth: request.headers().authorization, body: request.postData() ?? '' });
    if (request.headers().authorization !== `Bearer ${TEST_KEY}`) return route.fulfill({ status: 401, headers: CORS, body: '{}' });
    const content = JSON.stringify({ merchant: 'Corner Grocer', date: '2026-05-01', total: '62.10', currency: 'USD' });
    return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }) });
  });

  await page.goto('/transactions');
  expect((await waitForReadyState(page)).backend).not.toBe('unavailable');
  await page.getByRole('link', { name: 'Set up an account' }).click();
  const setup = page.getByRole('form', { name: 'Add your first account' });
  await setup.getByLabel('Account name').fill('Everyday');
  await setup.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: 'Scan receipt' })).toBeVisible();

  await page.goto('/settings/ai-providers');
  await waitForReadyState(page);
  await page.getByLabel('AI provider', { exact: true }).selectOption('openrouter');
  await page.getByLabel('OpenRouter API key').fill(TEST_KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(page.getByText('OpenRouter key saved for this browser session.')).toBeVisible();
  await page.getByRole('button', { name: 'Choose a model' }).click();
  await page.getByLabel('OpenRouter model').selectOption('acme/vision');
  expect(sent.every((r) => r.auth === undefined)).toBe(true); // the model list never carries the key

  await page.goto('/transactions');
  await waitForReadyState(page);
  await page.getByRole('button', { name: 'Scan receipt' }).click();
  const dialog = page.getByRole('dialog', { name: 'Scan a receipt' });
  await dialog.getByLabel('Or choose a photo or PDF').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByText('OpenRouter → Acme Vision')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Read receipt' })).toBeDisabled();
  await dialog.getByLabel(/I agree to send receipts to OpenRouter/).check();
  await dialog.getByRole('button', { name: 'Read receipt' }).click();
  await expect(dialog.getByRole('heading', { name: 'Check the details' })).toBeVisible();
  const chat = sent.find((r) => r.url.endsWith('/chat/completions'))!;
  expect(chat.body).toContain('data:image/jpeg;base64,');
  expect(chat.body).not.toContain('image/png');

  await expect(dialog.getByLabel('Amount')).toHaveValue('62.10');
  await expect(dialog.getByLabel('Memo')).toHaveValue('Corner Grocer');
  await dialog.getByLabel('Account').selectOption({ label: 'Everyday' });
  await dialog.getByRole('button', { name: 'Check and save' }).click();
  await expect(dialog.getByText('Saved 62.10 USD at Corner Grocer on 2026-05-01.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).last().click();

  await page.reload();
  expect((await waitForReadyState(page)).transactionCount).toBe(1);
  await expect(page.getByText('Corner Grocer')).toBeVisible();
  expect(problems).toEqual([]);
});

test('the scanner says up front that an AI provider is needed, and links to Settings', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/transactions');
  await waitForReadyState(page);
  await page.getByRole('link', { name: 'Set up an account' }).click();
  const setup = page.getByRole('form', { name: 'Add your first account' });
  await setup.getByLabel('Account name').fill('Everyday');
  await setup.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Scan receipt' }).click();
  const dialog = page.getByRole('dialog', { name: 'Scan a receipt' });
  await expect(dialog.getByText(/An AI provider is needed/)).toBeVisible();
  // The pickers are 48px buttons around the real, labelled inputs.
  const pick = dialog.getByLabel('Or choose a photo or PDF').locator('xpath=..');
  expect((await pick.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await dialog.getByRole('link', { name: /AI providers/ }).click();
  await expect(page).toHaveURL(/\/settings\/ai-providers$/);
});
