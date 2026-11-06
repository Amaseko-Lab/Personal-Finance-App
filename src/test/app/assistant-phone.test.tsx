// @vitest-environment jsdom
// Issue 139: the Ask page on a phone says less; the longer wording stays behind a tap or in names.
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
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 767px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await store.close(); });

function fakeClaude(reply: () => Promise<string>): AnthropicChatClient {
  return {
    beta: { messages: { create: async (body: Anthropic.Beta.MessageCreateParamsNonStreaming) => {
      const content = [{ type: 'text', text: await reply(), citations: null }];
      return { id: 'm', type: 'message', role: 'assistant', model: body.model, content, stop_reason: 'end_turn' } as unknown as Anthropic.Beta.BetaMessage;
    } } },
  };
}

async function mount(chatDeps?: ChatDeps): Promise<void> {
  function Harness(): ReactElement {
    return <AssistantPage data={useAssistant(store, month('2026-09'), { aiStore, ...(chatDeps !== undefined ? { chatDeps } : {}) })} />;
  }
  render(<MemoryRouter><Harness /></MemoryRouter>);
  // Setup is skipped by choosing the built-in assistant for the session.
  sessionStorage.setItem('meridian.assistant.builtInSession.v1', 'true');
  await screen.findByLabelText('Your question');
}

it('shows four starters, icon buttons, a short placeholder and no hints', async () => {
  sessionStorage.setItem('meridian.assistant.builtInSession.v1', 'true');
  await mount();
  expect(within(screen.getByRole('group', { name: 'Suggested questions' })).getAllByRole('button')).toHaveLength(4);
  expect(screen.queryByText(/Try one of these/)).toBeNull();
  expect(screen.queryByText(/Enter to send/)).toBeNull();
  expect(screen.getByText('Not financial advice.')).toBeDefined();
  expect(screen.getByLabelText('Your question').getAttribute('placeholder')).toBe('Ask about your money');
  const ask = screen.getByRole('button', { name: 'Ask' });
  expect(ask.textContent).toBe('');
  expect(ask.querySelector('svg')).not.toBeNull();
  expect(screen.queryByRole('button', { name: 'Clear conversation' })).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
});

it('answers with a badge only, links a fact card by its chevron, and clears from the header icon', async () => {
  sessionStorage.setItem('meridian.assistant.builtInSession.v1', 'true');
  const user = userEvent.setup();
  await mount();
  await user.click(screen.getByRole('button', { name: 'Am I on budget?' }));
  const answer = await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
  expect(within(answer).getByText('Calculated')).toBeDefined();
  expect(within(answer).queryByText('Built-in (on this device)')).toBeNull();
  const open = within(within(answer).getByTestId('fact-budget-remaining')).getByRole('link', { name: 'Open Budget remaining' });
  expect(open.getAttribute('href')).toBe('/budget?month=2026-09');
  // The source is still read out, as the link's description.
  expect(document.getElementById(open.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Budget · this month');
  await user.click(screen.getByRole('button', { name: 'Clear conversation' }));
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Clear conversation' })).toBeNull();
});

it('puts who answers in a sheet, with a short provider line and no status sentence', async () => {
  sessionStorage.setItem('meridian.assistant.builtInSession.v1', 'true');
  aiStore.setProvider('anthropic');
  aiStore.setKey('anthropic', 'sk-ant-test', false);
  const user = userEvent.setup();
  await mount();
  await user.click(screen.getByRole('button', { name: 'Who answers' }));
  const sheet = screen.getByRole('dialog', { name: 'Who answers' });
  await user.click(within(sheet).getByRole('radio', { name: /AI provider/ }));
  expect(within(sheet).getByText('Anthropic · Claude Opus 5.5')).toBeDefined();
  expect(within(sheet).getByRole('link', { name: 'Change in Settings' }).getAttribute('href')).toBe('/settings/ai-providers');
  expect(within(sheet).getByRole('checkbox', { name: /Send the data summary/ })).toBeDefined();
  expect(within(sheet).queryByText(/Until the box is ticked/)).toBeNull();
  expect(within(sheet).queryByText(/Plus your question/)).toBeNull();
});

it('with no provider, the sheet gives the next step without the fallback sentence', async () => {
  sessionStorage.setItem('meridian.assistant.builtInSession.v1', 'true');
  const user = userEvent.setup();
  await mount();
  await user.click(screen.getByRole('button', { name: 'Who answers' }));
  await user.click(screen.getByRole('radio', { name: /AI provider/ }));
  const status = screen.getByTestId('assistant-provider-status');
  expect(status.textContent).toContain('No AI provider yet.');
  expect(status.textContent).not.toContain('Until then');
  expect(within(status).getByRole('link', { name: 'Open AI providers in Settings' })).toBeDefined();
});

it('shortens the AI caution and failure text, keeping the full caution behind Info', async () => {
  sessionStorage.setItem('meridian.assistant.builtInSession.v1', 'true');
  aiStore.setProvider('anthropic');
  aiStore.setKey('anthropic', 'sk-ant-test', false);
  let fail = false;
  const user = userEvent.setup();
  await mount({ anthropicClient: fakeClaude(async () => { if (fail) throw new Error('offline'); return 'From the model.'; }) });
  await user.click(screen.getByRole('button', { name: 'Who answers' }));
  await user.click(screen.getByRole('radio', { name: /AI provider/ }));
  await user.click(screen.getByRole('checkbox', { name: /Send the data summary/ }));
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await user.type(screen.getByLabelText('Your question'), 'What is my savings rate?');
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  const answer = await screen.findByRole('article', { name: 'Answer from Claude Opus 5.5' });
  expect(within(answer).getByText('AI text can be wrong.')).toBeDefined();
  expect(within(answer).queryByText(/calculated by Meridian/)).toBeNull();
  await user.click(within(answer).getByRole('button', { name: 'About AI text' }));
  expect(within(answer).getByRole('note').textContent).toContain('The figures below are calculated by Meridian from your ledger.');

  fail = true;
  await user.type(screen.getByLabelText('Your question'), 'What is my net worth?');
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Anthropic could not answer: offline'));
});
