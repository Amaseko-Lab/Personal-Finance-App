// @vitest-environment jsdom
// Ask Meridian on a phone, as on the approved board (meridian-ds/board/Ask.dc.html).
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type Anthropic from '@anthropic-ai/sdk';
import type { ReactElement } from 'react';
import { createAiSettingsStore, type AiSettingsStore, type AnthropicChatClient, type ChatDeps } from '../../ai';
import { month } from '../../domain/budget/month';
import { AssistantPage } from '../../app/assistant/AssistantPage';
import { useAssistant } from '../../app/assistant/useAssistant';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createMemoryStore, type Store } from '../../store';

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => {};
  Element.prototype.releasePointerCapture ??= () => {};
});

let store: Store;
let aiStore: AiSettingsStore;
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  aiStore = createAiSettingsStore({ local: () => localStorage, session: () => sessionStorage });
  store = await createMemoryStore();
  await seedPortfolio(store);
});
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await store.close(); });

function fakeClaude(reply: () => Promise<string>, calls: string[] = []): AnthropicChatClient {
  return {
    beta: { messages: { create: async (body: Anthropic.Beta.MessageCreateParamsNonStreaming) => {
      calls.push(JSON.stringify(body.messages));
      const content = [{ type: 'text', text: await reply(), citations: null }];
      return { id: 'm', type: 'message', role: 'assistant', model: body.model, content, stop_reason: 'end_turn' } as unknown as Anthropic.Beta.BetaMessage;
    } } },
  };
}

async function mount(chatDeps?: ChatDeps, phone = true): Promise<void> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  function Harness(): ReactElement {
    return <AssistantPage data={useAssistant(store, month('2026-09'), { aiStore, ...(chatDeps !== undefined ? { chatDeps } : {}) })} />;
  }
  render(<MemoryRouter><Harness /></MemoryRouter>);
  await screen.findByRole('group', { name: 'Suggested questions' });
}

function withClaude(): void {
  aiStore.setProvider('anthropic');
  aiStore.setKey('anthropic', 'sk-ant-test', false);
}

it('opens on the board start: the title, who answers, a hello and four suggested questions', async () => {
  await mount();
  expect(screen.getByRole('heading', { level: 1, name: 'Ask Meridian' })).toBeDefined();
  expect(screen.getByRole('heading', { level: 2, name: 'What do you want to know?' })).toBeDefined();
  expect(screen.getByText(/Nothing leaves your phone\. Not financial advice\./)).toBeDefined();
  expect(screen.getByRole('button', { name: 'Answer with: Built-in, on this device. Change' }).textContent).toContain('Built-in');
  expect(within(screen.getByRole('group', { name: 'Suggested questions' })).getAllByRole('button')).toHaveLength(4);
  // No setup gate: with nothing set up, the built-in answers are ready at once.
  expect(screen.queryByRole('link', { name: 'Set up an AI provider' })).toBeNull();
  expect(screen.getByLabelText('Your question').getAttribute('placeholder')).toBe('Ask about your money');
  const send = screen.getByRole('button', { name: 'Send' });
  expect(send.textContent).toBe('');
  expect((send as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: 'New chat' })).toBeNull();
});

it('answers a suggested question in the board card, links its figures, and New chat starts again', async () => {
  const user = userEvent.setup();
  await mount();
  await user.click(screen.getByRole('button', { name: 'Am I on budget?' }));
  const answer = await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
  expect(within(answer).getByText('Built-in')).toBeDefined();
  const open = within(within(answer).getByTestId('fact-budget-remaining')).getByRole('link', { name: /^Open Budget remaining, Budget · this month, .*\d/ });
  expect(open.getAttribute('href')).toBe('/budget?month=2026-09');
  expect(open.textContent).toContain('Budget · this month');
  expect(screen.queryByRole('heading', { name: 'What do you want to know?' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'New chat' }));
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.getByRole('heading', { name: 'What do you want to know?' })).toBeDefined();
});

it('types a question and sends it with Send', async () => {
  const user = userEvent.setup();
  await mount();
  await user.type(screen.getByLabelText('Your question'), 'What is my net worth?');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' })).toBeDefined();
  expect((screen.getByLabelText('Your question') as HTMLInputElement).value).toBe('');
  // Send keeps focus in the field: the keyboard stays up and the page does not jump mid-press.
  expect(document.activeElement).toBe(screen.getByLabelText('Your question'));
});

it('the Answer with sheet picks Built-in or AI provider and links to the provider settings', async () => {
  const user = userEvent.setup();
  await mount();
  await user.click(screen.getByRole('button', { name: /^Answer with:/ }));
  const sheet = screen.getByRole('dialog', { name: 'Answer with' });
  expect(within(sheet).getByRole('radio', { name: /Built-in/ }).getAttribute('aria-checked')).toBe('true');
  expect(within(sheet).getByText('Worked out on this device. Nothing leaves it.')).toBeDefined();
  expect(within(sheet).getByTestId('assistant-provider-status').textContent).toBe('No AI provider yet. Set one up in Settings.');
  expect(within(sheet).getByRole('link', { name: 'Change provider, model or key' }).getAttribute('href')).toBe('/settings/ai-providers');
  await user.click(within(sheet).getByRole('radio', { name: /AI provider/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // With no provider set up the built-in answers still come, and the chip says so.
  expect(screen.getByRole('button', { name: /^Answer with:/ }).textContent).toContain('Built-in');
});

it('asks before the first question goes to the provider; Use built-in answers it on this device', async () => {
  withClaude();
  const calls: string[] = [];
  const user = userEvent.setup();
  await mount({ anthropicClient: fakeClaude(async () => 'From the model.', calls) });
  await user.click(screen.getByRole('button', { name: /^Answer with:/ }));
  const sheet = screen.getByRole('dialog', { name: 'Answer with' });
  expect(within(sheet).getByTestId('assistant-provider-status').textContent).toBe('Anthropic · Claude Opus 5.5, with your own key');
  await user.click(within(sheet).getByRole('radio', { name: /AI provider/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('button', { name: /^Answer with:/ }).textContent).toContain('Claude Opus 5.5');

  await user.click(screen.getByRole('button', { name: 'How am I doing this month?' }));
  const consent = screen.getByRole('region', { name: 'Before I send anything' });
  // Owner decision (2026-12-29): the month's top shops and biggest spends go too; account names and notes never do.
  expect(consent.textContent).toContain("this month's top shops and up to 20 of its biggest spends, each with its date, shop, amount and category. No account names or notes.");
  expect(consent.textContent).toContain('nothing is saved until you check and confirm it');
  expect(consent.textContent).toContain('Anthropic, the company that makes the model.');
  await user.click(within(consent).getByRole('button', { name: 'See what is sent' }));
  const preview = within(consent).getByTestId('assistant-data-preview').textContent ?? '';
  expect(preview).toContain('"currency"');
  expect(preview).toContain('"biggestSpends"');
  expect(preview).not.toContain('Everyday Checking');
  expect(preview).not.toContain('p-2026-09');
  expect(calls).toHaveLength(0);
  await user.click(within(consent).getByRole('button', { name: 'Use built-in' }));
  expect(await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' })).toBeDefined();
  expect(calls).toHaveLength(0);
  expect(screen.queryByRole('region', { name: 'Before I send anything' })).toBeNull();
});

it('Agree for this session sends the waiting question, marks AI text, and shows a provider failure', async () => {
  withClaude();
  let fail = false;
  const calls: string[] = [];
  const user = userEvent.setup();
  await mount({ anthropicClient: fakeClaude(async () => { if (fail) throw new Error('offline'); return 'From the model.'; }, calls) });
  await user.click(screen.getByRole('button', { name: /^Answer with:/ }));
  await user.click(within(screen.getByRole('dialog', { name: 'Answer with' })).getByRole('radio', { name: /AI provider/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await user.type(screen.getByLabelText('Your question'), 'What is my savings rate?');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await user.click(screen.getByRole('button', { name: 'Agree for this session' }));
  const answer = await screen.findByRole('article', { name: 'Answer from Claude Opus 5.5' });
  expect(calls).toHaveLength(1);
  expect(within(answer).getByText('From the model.')).toBeDefined();
  expect(within(answer).getByText('AI text can be wrong.')).toBeDefined();
  await user.click(within(answer).getByRole('button', { name: 'About AI text' }));
  expect(within(answer).getByRole('note').textContent).toContain('The figures below are calculated by Meridian from your ledger.');

  // Asked once per session: the next question goes straight away.
  fail = true;
  await user.type(screen.getByLabelText('Your question'), 'What is my net worth?');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(screen.queryByRole('region', { name: 'Before I send anything' })).toBeNull();
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Anthropic could not answer: offline'));

  // The sheet can stop sending for the rest of the session.
  await user.click(screen.getByRole('button', { name: /^Answer with:/ }));
  await user.click(screen.getByRole('button', { name: 'Stop sending for this session' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await user.type(screen.getByLabelText('Your question'), 'Am I on budget?');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  expect(screen.getByRole('region', { name: 'Before I send anything' })).toBeDefined();
});

it('keeps the full page with Who answers beside the chat on wider screens', async () => {
  await mount(undefined, false);
  expect(screen.getByRole('heading', { level: 1, name: 'Ask about your money' })).toBeDefined();
  expect(screen.getByRole('heading', { name: 'Who answers' })).toBeDefined();
  expect(screen.getByRole('button', { name: 'Ask' })).toBeDefined();
});

// Owner decision (2026-12-29): the assistant explains a month and proposes changes the person confirms.

it('lists the month\'s biggest spends under a built-in spending answer, linked to the transactions', async () => {
  const user = userEvent.setup();
  await mount();
  await user.click(screen.getByRole('button', { name: 'Where did my money go this month?' }));
  const answer = await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
  const list = within(answer).getByRole('list', { name: 'Biggest spends, Sep 2026' });
  const rows = within(list).getAllByRole('listitem');
  expect(rows).toHaveLength(4);
  expect(rows[0]!.textContent).toContain('Seed portfolio rent');
  expect(rows[0]!.textContent).toContain('Sep 2, 2026 · Rent');
  expect(rows[0]!.textContent).toContain('$2,000.00');
  expect(within(answer).getByRole('link', { name: 'From 4 spends' }).getAttribute('href')).toContain('/transactions');
});

async function askClaude(user: ReturnType<typeof userEvent.setup>, reply: string): Promise<HTMLElement> {
  withClaude();
  await mount({ anthropicClient: fakeClaude(async () => reply) });
  await user.click(screen.getByRole('button', { name: /^Answer with:/ }));
  await user.click(within(screen.getByRole('dialog', { name: 'Answer with' })).getByRole('radio', { name: /AI provider/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await user.type(screen.getByLabelText('Your question'), 'Move my groceries and dining to Utilities');
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await user.click(screen.getByRole('button', { name: 'Agree for this session' }));
  return screen.findByRole('article', { name: 'Answer from Claude Opus 5.5' });
}

it('shows a proposed move as "Check before I do this", saves only the ticked rows on Confirm, and Undo puts them back', async () => {
  const user = userEvent.setup();
  const answer = await askClaude(user, 'I can move those two.\n\n```meridian-changes\n{"changes":[{"type":"recategorise","refs":["t2","t3"],"category":"Utilities"}]}\n```');
  expect(within(answer).getByText('I can move those two.')).toBeDefined();
  expect(answer.textContent).not.toContain('meridian-changes');

  const card = screen.getByRole('region', { name: 'Move 2 transactions to Utilities' });
  expect(card.textContent).toContain('Check before I do this');
  // Nothing is written before Confirm.
  expect((await store.transactions.get('p-2026-09-groceries'))?.categoryId).toBe('groceries');
  await user.click(within(card).getByRole('checkbox', { name: /^Seed portfolio dining/ }));
  expect(screen.getByRole('region', { name: 'Move 1 transaction to Utilities' })).toBeDefined();
  await user.click(within(card).getByRole('button', { name: 'Confirm' }));

  const done = await screen.findByText('Moved 1 transaction to Utilities.');
  expect((await store.transactions.get('p-2026-09-groceries'))?.categoryId).toBe('utilities');
  expect((await store.transactions.get('p-2026-09-dining'))?.categoryId).toBe('dining');

  await user.click(within(done.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'Undo' }));
  await screen.findByRole('region', { name: 'Move 1 transaction to Utilities' });
  expect((await store.transactions.get('p-2026-09-groceries'))?.categoryId).toBe('groceries');
});

it('adds a proposed spend to the chosen account on Confirm; Not now changes nothing; bad changes are not shown', async () => {
  const user = userEvent.setup();
  const answer = await askClaude(user, 'Done as a proposal.\n\n```meridian-changes\n{"changes":[{"type":"add","date":"2026-09-28","amount":"12.50","direction":"out","shop":"Kopi & Toast","category":"Dining"},{"type":"recategorise","refs":["t1"],"category":"Holidays"},{"type":"add","date":"2026-09-29","amount":"8.00","direction":"out","shop":"Bakery","category":"Groceries"}]}\n```');
  expect(within(answer).getByText('Done as a proposal.')).toBeDefined();
  expect(screen.getByText('1 suggested change could not be checked against your data, so it is not shown.')).toBeDefined();

  const add = screen.getByRole('region', { name: 'Add a spend: Kopi & Toast' });
  expect(add.textContent).toContain('Sep 28, 2026');
  expect(add.textContent).toContain('$12.50');
  const account = within(add).getByLabelText('Account') as HTMLSelectElement;
  expect([...account.options].map((o) => o.text)).not.toContain('Brokerage');
  await user.selectOptions(account, 'Rewards Card');
  await user.click(within(add).getByRole('button', { name: 'Confirm' }));
  await screen.findByText('Added Kopi & Toast to Dining.');
  const saved = (await store.transactions.list()).find((t) => t.memo === 'Kopi & Toast');
  expect(saved).toMatchObject({ accountId: 'p-card', kind: 'expense', categoryId: 'dining', date: '2026-09-28' });

  const other = screen.getByRole('region', { name: 'Add a spend: Bakery' });
  await user.click(within(other).getByRole('button', { name: 'Not now' }));
  expect(screen.getByText('Okay, nothing changed.')).toBeDefined();
  expect((await store.transactions.list()).some((t) => t.memo === 'Bakery')).toBe(false);
});
