import { test, expect, type Page, type Request, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForReadyState } from './helpers';

/**
 * Roadmap Stage 18 — the assistant in the production build on the
 * deterministic `?seed=portfolio` corpus. The built-in assistant must answer
 * from local data without any network request to a model provider. With a
 * provider set up in Settings, the assistant sends only after its own consent;
 * that run uses a simulated OpenRouter, so no request leaves the browser.
 */
const TEST_KEY = 'sk-or-e2e-placeholder';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-title',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

/** Serious and critical WCAG 2.2 A/AA findings fail, as in `accessibility.spec.ts`. */
async function expectNoSeriousViolations(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const blocking = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(' ')}`));
  expect(blocking, `${label}: serious/critical axe violations`).toEqual([]);
}

test('the built-in assistant answers from local data and links to the source page', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (request) => {
    if (/anthropic\.com|openrouter\.ai/.test(request.url())) external.push(request.url());
  });
  // The assistant answers for the current month; pin it inside the corpus
  // (2025-10 … 2026-09) so the budget figures do not depend on today's date.
  await page.clock.setFixedTime(new Date('2026-09-20T12:00:00'));
  await page.goto('/assistant?seed=portfolio');
  const state = await waitForReadyState(page);
  expect(state.seeded).toBe(true);

  await page.getByRole('group', { name: 'Suggested questions' }).getByRole('button', { name: 'Am I on budget?' }).click({ timeout: 45_000 });
  const answer = page.getByRole('article', { name: 'Answer from Built-in (on this device)' });
  await expect(answer).toContainText('Over budget: Dining by $50.00.');

  await page.getByLabel('Your question').fill('How are my investments doing?');
  await page.getByLabel('Your question').press('Enter');
  await expect(page.getByRole('article').last()).toContainText('the gain is +$8,350.00 (+26.09%)');

  await page.getByRole('article').first().getByTestId('fact-budget-remaining').getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/budget\?month=/);
  expect(external).toEqual([]);
});

test('the assistant is reachable from the navigation and fits a phone-width viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/assistant?seed=portfolio');
  await waitForReadyState(page);
  await page.getByRole('button', { name: 'Use the built-in assistant' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ask about your money' })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'How am I doing this month?' }).click();
  await expect(page.getByRole('article')).toContainText('Income $');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the assistant answers with the provider set up in Settings only after its own consent, and sends only the summary', async ({ page, context }) => {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`));
  });

  const chats: { auth: string | undefined; body: string }[] = [];
  await context.route('https://openrouter.ai/**', async (route: Route, request: Request) => {
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (request.url().includes('/models')) {
      return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ data: [
        { id: 'acme/vision', name: 'Acme Vision', architecture: { input_modalities: ['text', 'image'] }, supported_parameters: [] },
      ] }) });
    }
    chats.push({ auth: request.headers().authorization, body: request.postData() ?? '' });
    if (request.headers().authorization !== `Bearer ${TEST_KEY}`) return route.fulfill({ status: 401, headers: CORS, body: '{}' });
    const content = 'You kept $3,000.00 in September, which is half your income.';
    return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }) });
  });

  await page.goto('/settings/ai-providers');
  await waitForReadyState(page);
  await page.getByLabel('AI provider', { exact: true }).selectOption('openrouter');
  await page.getByLabel('OpenRouter API key').fill(TEST_KEY);
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(page.getByText('OpenRouter key saved for this browser session.')).toBeVisible();
  await page.getByRole('button', { name: 'Choose a model' }).click();
  await page.getByLabel('OpenRouter model').selectOption('acme/vision');

  await page.clock.setFixedTime(new Date('2026-09-20T12:00:00'));
  await page.goto('/assistant?seed=portfolio');
  await waitForReadyState(page);
  await expect(page.getByRole('group', { name: 'Suggested questions' })).toBeVisible({ timeout: 45_000 });
  // The assistant has no key field of its own; the choice made in Settings is shown.
  await expect(page.getByLabel(/Anthropic API key|OpenRouter API key/)).toHaveCount(0);
  await page.getByRole('radio', { name: /AI provider/ }).check();
  await expect(page.getByText('OpenRouter → Acme Vision')).toBeVisible();

  // Nothing is sent before the assistant's own consent.
  await page.getByLabel('Your question').fill('What is my savings rate?');
  await page.getByLabel('Your question').press('Enter');
  await expect(page.getByRole('article', { name: 'Answer from Built-in (on this device)' })).toBeVisible();
  expect(chats).toEqual([]);

  const consent = page.getByLabel('Send the data summary below to OpenRouter (Acme Vision) with each question');
  await expect(page.getByText('Two companies see it.')).toBeVisible();
  await consent.check();
  await page.getByLabel('Your question').fill('What is my savings rate?');
  await page.getByLabel('Your question').press('Enter');
  const answer = page.getByRole('article', { name: 'Answer from Acme Vision (via OpenRouter)' });
  await expect(answer).toContainText('You kept $3,000.00 in September');
  await expect(answer.locator('.meridian-badge')).toContainText('AI-generated');
  await expect(answer.getByTestId('fact-savings-rate')).toContainText('50.00%');

  await expectNoSeriousViolations(page, 'assistant with a provider set up');

  expect(chats).toHaveLength(1);
  expect(chats[0]!.auth).toBe(`Bearer ${TEST_KEY}`);
  const sent = JSON.parse(chats[0]!.body) as { model: string; messages: { role: string; content: string }[] };
  expect(sent.model).toBe('acme/vision');
  expect(sent.messages[0]!.content).toContain('"bookValue": "70700.00"');
  for (const private_ of ['Everyday Checking', 'High-Yield Savings', 'Rewards Card', 'Brokerage']) expect(chats[0]!.body).not.toContain(private_);
  expect(problems).toEqual([]);
});

test('at phone width, choosing AI with no provider set up points to Settings and fits the screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/assistant?seed=portfolio');
  await waitForReadyState(page);
  await page.getByRole('button', { name: 'Use the built-in assistant' }).click();
  await expect(page.getByRole('group', { name: 'Suggested questions' })).toBeVisible({ timeout: 45_000 });
  // Phone: the choice lives in the "Who answers" sheet.
  await page.getByRole('button', { name: 'Who answers' }).click();
  await page.getByRole('radio', { name: /AI provider/ }).check();
  const status = page.getByTestId('assistant-provider-status');
  await expect(status).toContainText('No AI provider yet');
  await expect(page.getByLabel(/Anthropic API key|OpenRouter API key/)).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoSeriousViolations(page, 'assistant at phone width');
  await status.getByRole('link', { name: 'Open AI providers in Settings' }).click();
  await expect(page).toHaveURL(/\/settings\/ai-providers$/);
  await expect(page.getByRole('heading', { name: 'AI providers', level: 1 })).toBeVisible();
});
