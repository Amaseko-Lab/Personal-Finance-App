// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type Anthropic from '@anthropic-ai/sdk';
import type { ReactElement } from 'react';
import {
  ANTHROPIC_MODELS,
  createAiSettingsStore,
  type AiModel,
  type AiSettingsStore,
  type AnthropicChatClient,
  type ChatDeps,
  type FetchLike,
} from '../../ai';
import { AI_REMEMBERED_KEYS_KEY, AI_SESSION_KEY } from '../../ai/settings';
import { month } from '../../domain/budget/month';
import { AssistantPage } from '../../app/assistant/AssistantPage';
import { LEGACY_SESSION_KEY, LEGACY_SETTINGS_KEY, PREFERENCE_KEY } from '../../app/assistant/preferences';
import { useAssistant } from '../../app/assistant/useAssistant';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { StoreProvider, StoreReady, useStore } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';

let stores: Store[] = [];
let aiStore: AiSettingsStore;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  aiStore = createAiSettingsStore({ local: () => localStorage, session: () => sessionStorage });
});
afterEach(async () => { cleanup(); await Promise.all(stores.map((s) => s.close())); stores = []; });

type Body = Anthropic.Beta.MessageCreateParamsNonStreaming;

function fakeClaude(reply: (body: Body) => Promise<string>): AnthropicChatClient & { calls: Body[] } {
  const calls: Body[] = [];
  return {
    calls,
    beta: {
      messages: {
        create: async (body: Body) => {
          calls.push(body);
          const content = [{ type: 'text', text: await reply(body), citations: null }];
          return { id: 'm', type: 'message', role: 'assistant', model: body.model, content, stop_reason: 'end_turn' } as unknown as Anthropic.Beta.BetaMessage;
        },
      },
    },
  };
}

function fakeOpenRouter(respond: (body: { model: string; messages: { role: string; content: string }[] }) => Response): FetchLike & { calls: { url: string; init: RequestInit }[] } {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchLike: FetchLike & { calls: { url: string; init: RequestInit }[] } = Object.assign(
    async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, init: init ?? {} });
      return respond(JSON.parse(String(init?.body)) as { model: string; messages: { role: string; content: string }[] });
    },
    { calls },
  );
  return fetchLike;
}

const completion = (content: string): Response => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });

const acme: AiModel = { id: 'acme/vision', label: 'Acme Vision', readsPdf: false, structuredOutput: true };

/** The Settings → AI providers choices, made the way that page makes them. */
function setUpAnthropic(key = 'sk-ant-test'): void {
  aiStore.setProvider('anthropic');
  aiStore.setKey('anthropic', key, false);
}
function setUpOpenRouter(key = 'sk-or-test'): void {
  aiStore.setProvider('openrouter');
  aiStore.setModel('openrouter', acme);
  aiStore.setKey('openrouter', key, false);
}

async function renderAssistant(chatDeps?: ChatDeps): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await seedPortfolio(store);
  function Harness(): ReactElement {
    return <AssistantPage data={useAssistant(useStore(), month('2026-09'), { aiStore, ...(chatDeps !== undefined ? { chatDeps } : {}) })} />;
  }
  render(
    <StoreProvider boot={() => Promise.resolve(store)}>
      <MemoryRouter initialEntries={['/assistant']}>
        <StoreReady loading={<div>opening</div>} failed={(e) => <div>{e.message}</div>}>
          <Harness />
        </StoreReady>
      </MemoryRouter>
    </StoreProvider>,
  );
  await screen.findByRole('group', { name: 'Suggested questions' });
  return store;
}

const consentBox = (): HTMLElement => screen.getByRole('checkbox', { name: /Send the data summary/ });

describe('Assistant page (roadmap Stage 18)', () => {
  it('answers a starter question on this device with source-linked figures', async () => {
    const user = userEvent.setup();
    await renderAssistant();
    await user.click(screen.getByRole('button', { name: 'Am I on budget?' }));
    const answer = await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
    expect(within(answer).getByText('Calculated')).toBeDefined();
    expect(answer.textContent).toContain('Over budget: Dining by $50.00.');
    const fact = within(answer).getByTestId('fact-budget-remaining');
    expect(within(fact).getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/budget?month=2026-09');
    expect(within(answer).getByRole('group', { name: 'Follow-up questions' })).toBeDefined();
  });

  it('asks from the composer with Enter and clears the conversation', async () => {
    const user = userEvent.setup();
    await renderAssistant();
    await user.type(screen.getByLabelText('Your question'), 'How much did I spend on groceries?{Enter}');
    expect(await screen.findByText(/You spent \$600\.00 on Groceries in Sep 2026/)).toBeDefined();
    expect(screen.getByText('How much did I spend on groceries?')).toBeDefined();
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe('');
    await user.click(screen.getByRole('button', { name: 'Clear conversation' }));
    expect(screen.queryByText(/You spent \$600\.00/)).toBeNull();
  });

  it('has no key entry of its own, and sends nothing to a provider by default', async () => {
    const user = userEvent.setup();
    const claude = fakeClaude(async () => 'unused');
    await renderAssistant({ anthropicClient: claude });
    expect((screen.getByRole('radio', { name: /Built-in/ }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(screen.queryByLabelText(/Anthropic API key/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Forget key' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Am I on budget?' }));
    await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
    expect(claude.calls).toHaveLength(0);
  });

  it('points to Settings when no provider is set up, and the built-in assistant keeps answering', async () => {
    const user = userEvent.setup();
    const claude = fakeClaude(async () => 'unused');
    await renderAssistant({ anthropicClient: claude });
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    const status = screen.getByTestId('assistant-provider-status');
    expect(status.textContent).toContain('No AI provider is set up yet');
    expect(status.textContent).toContain('the built-in assistant answers');
    expect(within(status).getByRole('link', { name: 'Open AI providers in Settings' }).getAttribute('href')).toBe('/settings/ai-providers');
    expect(screen.queryByRole('checkbox', { name: /Send the data summary/ })).toBeNull();

    await user.type(screen.getByLabelText('Your question'), 'What is my net worth?{Enter}');
    expect(await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' })).toBeDefined();
    expect(claude.calls).toHaveLength(0);
  });

  it('names the next step in Settings when the chosen provider has no key or no model', async () => {
    const user = userEvent.setup();
    aiStore.setProvider('openrouter');
    await renderAssistant();
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    expect(screen.getByTestId('assistant-provider-status').textContent).toContain('Add your OpenRouter API key in Settings');
    aiStore.setKey('openrouter', 'sk-or-test', false);
    await waitFor(() => expect(screen.getByTestId('assistant-provider-status').textContent).toContain('Choose an OpenRouter model in Settings'));
    aiStore.setModel('openrouter', acme);
    await screen.findByRole('checkbox', { name: /Send the data summary/ });
  });

  it('says the summary includes category, goal and plan names, and the preview really holds them', async () => {
    const user = userEvent.setup();
    setUpAnthropic();
    await renderAssistant({ anthropicClient: fakeClaude(async () => 'unused') });
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));

    const wording = (consentBox().closest('.meridian-checkbox') as HTMLElement).textContent ?? '';
    // Owner decision (2026-12-29): the month's top shops and biggest spends go too; account names and notes never do.
    expect(wording).toContain("It includes your category, goal and plan names, and this month's top shops and up to 20 of its biggest spends (date, shop, amount and category), but no account names or notes.");
    expect(wording).not.toContain('Totals only');

    await user.click(screen.getByText('Preview exactly what is sent'));
    const previewText = screen.getByTestId('assistant-data-preview').textContent ?? '';
    const slice = JSON.parse(previewText || '{}') as { spendingByCategory: { category: string }[]; biggestSpends: { ref: string; shop: string }[] };
    expect(slice.spendingByCategory.map((row) => row.category)).toEqual(expect.arrayContaining(['Dining', 'Groceries']));
    expect(slice.biggestSpends.map((s) => s.shop)).toContain('Seed portfolio rent');
    expect(previewText).not.toContain('Everyday Checking');
  });

  it('sends to Anthropic only after the key is set in Settings and consent is given for the assistant', async () => {
    const user = userEvent.setup();
    setUpAnthropic();
    const claude = fakeClaude(async () => 'You kept $3,000.00 in September.\n\nThat is half your income.');
    await renderAssistant({ anthropicClient: claude });

    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    expect(screen.getByText(/Anthropic → Claude Opus 5\.5/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Change in Settings' }).getAttribute('href')).toBe('/settings/ai-providers');
    expect((consentBox() as HTMLInputElement).checked).toBe(false);
    expect(screen.getByTestId('assistant-provider-status').textContent).toContain('Until the box is ticked');
    await user.click(screen.getByText('Preview exactly what is sent'));
    const preview = screen.getByTestId('assistant-data-preview').textContent ?? '';
    expect(preview).toContain('"bookValue": "70700.00"');
    expect(preview).not.toContain('Everyday Checking');

    await user.click(screen.getByRole('button', { name: 'How am I doing this month?' }));
    await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
    expect(claude.calls).toHaveLength(0);

    await user.click(consentBox());
    expect(screen.getByTestId('assistant-provider-status').textContent).toContain('Questions go to Anthropic');
    await user.type(screen.getByLabelText('Your question'), 'What is my savings rate?{Enter}');
    const answer = await screen.findByRole('article', { name: 'Answer from Claude Opus 5.5' });
    expect(within(answer).getByText('AI-generated')).toBeDefined();
    expect(within(answer).getByText('You kept $3,000.00 in September.')).toBeDefined();
    expect(within(answer).getByText('That is half your income.')).toBeDefined();
    // The authoritative figures are still the on-device ones.
    expect(within(answer).getByTestId('fact-savings-rate').textContent).toContain('50.00%');
    expect(claude.calls).toHaveLength(1);
    expect(claude.calls[0]!.model).toBe('claude-opus-5-5');
    // The earlier built-in turn is sent as history.
    expect(claude.calls[0]!.messages[0]).toEqual({ role: 'user', content: 'How am I doing this month?' });

    // The key and the consent live in the shared AI settings, and nowhere the assistant keeps its own.
    expect(sessionStorage.getItem(AI_SESSION_KEY)).toContain('sk-ant-test');
    expect(sessionStorage.getItem(AI_SESSION_KEY)).toContain('assistant-v2:anthropic:claude-opus-5-5');
    expect(localStorage.getItem(AI_REMEMBERED_KEYS_KEY)).toBeNull();
    expect(localStorage.getItem(PREFERENCE_KEY)).toBe('{"answerWith":"ai"}');
    expect(JSON.stringify({ ...localStorage })).not.toContain('sk-ant-test');
    expect(sessionStorage.getItem(LEGACY_SESSION_KEY)).toBeNull();
  });

  it('stops sending when the box is unticked or the provider is switched off', async () => {
    const user = userEvent.setup();
    setUpAnthropic();
    const claude = fakeClaude(async () => 'From the model.');
    await renderAssistant({ anthropicClient: claude });
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    await user.click(consentBox());
    await user.type(screen.getByLabelText('Your question'), 'What is my savings rate?{Enter}');
    await screen.findByRole('article', { name: 'Answer from Claude Opus 5.5' });
    expect(claude.calls).toHaveLength(1);

    await user.click(consentBox());
    expect(sessionStorage.getItem(AI_SESSION_KEY)).not.toContain('assistant');
    await user.type(screen.getByLabelText('Your question'), 'What is my net worth?{Enter}');
    await waitFor(() => expect(screen.getAllByRole('article', { name: 'Answer from Built-in (on this device)' })).toHaveLength(1));
    expect(claude.calls).toHaveLength(1);

    await user.click(consentBox());
    await user.click(screen.getByRole('radio', { name: /Built-in/ }));
    await user.type(screen.getByLabelText('Your question'), 'Am I on budget?{Enter}');
    await waitFor(() => expect(screen.getAllByRole('article', { name: 'Answer from Built-in (on this device)' })).toHaveLength(2));
    expect(claude.calls).toHaveLength(1);
    expect(localStorage.getItem(PREFERENCE_KEY)).toBe('{"answerWith":"built-in"}');
  });

  it('does not treat consent given for receipt scanning as consent for the assistant', async () => {
    const user = userEvent.setup();
    setUpAnthropic();
    aiStore.grantConsent('anthropic', 'claude-opus-5-5');
    const claude = fakeClaude(async () => 'unused');
    await renderAssistant({ anthropicClient: claude });
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    expect((consentBox() as HTMLInputElement).checked).toBe(false);
    await user.type(screen.getByLabelText('Your question'), 'What is my net worth?{Enter}');
    await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
    expect(claude.calls).toHaveLength(0);
  });

  it('uses the provider and model chosen in Settings, including a remembered key', async () => {
    const user = userEvent.setup();
    aiStore.setProvider('anthropic');
    aiStore.setKey('anthropic', 'sk-ant-remembered', true);
    aiStore.setModel('anthropic', ANTHROPIC_MODELS[2]!);
    const claude = fakeClaude(async () => 'From Haiku.');
    await renderAssistant({ anthropicClient: claude });
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    expect(screen.getByText(/Anthropic → Claude Haiku 5\.5/)).toBeDefined();
    await user.click(consentBox());
    await user.type(screen.getByLabelText('Your question'), 'What is my savings rate?{Enter}');
    await screen.findByRole('article', { name: 'Answer from Claude Haiku 5.5' });
    expect(claude.calls[0]!.model).toBe('claude-haiku-5-5');
  });

  it('names OpenRouter, and who else sees the data, when OpenRouter is the chosen provider', async () => {
    const user = userEvent.setup();
    setUpOpenRouter();
    const fetchLike = fakeOpenRouter(() => completion('You kept $3,000.00 in September.'));
    await renderAssistant({ fetch: fetchLike });
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));

    expect(screen.getByText(/OpenRouter → Acme Vision/)).toBeDefined();
    const box = consentBox();
    const wording = (box.closest('.meridian-checkbox') as HTMLElement).textContent ?? '';
    expect(wording).toContain('Send the data summary below to OpenRouter (Acme Vision) with each question');
    expect(wording).toContain('OpenRouter, which passes it on to the company that runs the chosen model. Two companies see it.');
    expect(wording).not.toContain('Anthropic');
    expect(document.body.textContent).not.toContain('Anthropic');

    await user.click(box);
    expect(screen.getByTestId('assistant-provider-status').textContent).toContain('Questions go to OpenRouter');
    await user.type(screen.getByLabelText('Your question'), 'What is my savings rate?{Enter}');
    const answer = await screen.findByRole('article', { name: 'Answer from Acme Vision (via OpenRouter)' });
    expect(within(answer).getByText('AI-generated')).toBeDefined();
    expect(within(answer).getByText('You kept $3,000.00 in September.')).toBeDefined();
    expect(within(answer).getByTestId('fact-savings-rate').textContent).toContain('50.00%');

    expect(fetchLike.calls).toHaveLength(1);
    expect(fetchLike.calls[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(fetchLike.calls[0]!.init.headers).toMatchObject({ Authorization: 'Bearer sk-or-test' });
    const sent = JSON.parse(String(fetchLike.calls[0]!.init.body)) as { model: string; messages: { role: string; content: string }[] };
    expect(sent.model).toBe('acme/vision');
    expect(sent.messages[0]!.role).toBe('system');
    expect(sent.messages[0]!.content).toContain('"bookValue": "70700.00"');
    expect(sent.messages[0]!.content).not.toContain('Everyday Checking');
    expect(sent.messages.at(-1)).toEqual({ role: 'user', content: 'What is my savings rate?' });
    expect(sessionStorage.getItem(AI_SESSION_KEY)).toContain('assistant-v2:openrouter:acme/vision');
  });

  it('asks again when the provider or model changes in Settings', async () => {
    const user = userEvent.setup();
    setUpAnthropic();
    await renderAssistant();
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    await user.click(consentBox());
    expect(screen.getByTestId('assistant-provider-status').textContent).toContain('Questions go to Anthropic');
    aiStore.setModel('anthropic', ANTHROPIC_MODELS[1]!);
    await waitFor(() => expect((consentBox() as HTMLInputElement).checked).toBe(false));
    expect(screen.getByText(/Anthropic → Claude Sonnet 5\.5/)).toBeDefined();
    setUpOpenRouter();
    await waitFor(() => expect(screen.getByText(/OpenRouter → Acme Vision/)).toBeDefined());
    expect((consentBox() as HTMLInputElement).checked).toBe(false);
  });

  it('falls back to the built-in answer when Anthropic fails, and says so', async () => {
    const user = userEvent.setup();
    setUpAnthropic();
    const claude = fakeClaude(async () => { throw new Error('offline'); });
    await renderAssistant({ anthropicClient: claude });
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    await user.click(consentBox());
    await user.type(screen.getByLabelText('Your question'), 'What is my net worth?{Enter}');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Anthropic could not answer: offline'));
    expect(screen.getByText(/Your net worth is \$70,700\.00 at book value/)).toBeDefined();
  });

  it('falls back to the built-in answer when OpenRouter fails, naming OpenRouter', async () => {
    const user = userEvent.setup();
    setUpOpenRouter();
    const fetchLike = fakeOpenRouter(() => new Response('{}', { status: 429 }));
    await renderAssistant({ fetch: fetchLike });
    await user.click(screen.getByRole('radio', { name: /AI provider/ }));
    await user.click(consentBox());
    await user.type(screen.getByLabelText('Your question'), 'What is my net worth?{Enter}');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('OpenRouter could not answer: OpenRouter is busy or rate limiting this key.'));
    expect(screen.getByRole('alert').textContent).not.toContain('Anthropic');
    expect(screen.getByText(/Your net worth is \$70,700\.00 at book value/)).toBeDefined();
  });

  it('moves the old assistant-only key into the shared settings, clears the old entries, and asks for consent again', async () => {
    const user = userEvent.setup();
    localStorage.setItem(LEGACY_SETTINGS_KEY, JSON.stringify({ provider: 'claude', model: 'claude-sonnet-5' }));
    sessionStorage.setItem(LEGACY_SESSION_KEY, JSON.stringify({ apiKey: 'sk-ant-old', consent: true }));
    const claude = fakeClaude(async () => 'From Sonnet.');
    await renderAssistant({ anthropicClient: claude });

    expect(aiStore.getSnapshot()).toMatchObject({ provider: 'anthropic', keys: { anthropic: 'sk-ant-old' }, remembered: { anthropic: false }, models: { anthropic: { id: 'claude-sonnet-5-5' } } });
    expect(localStorage.getItem(LEGACY_SETTINGS_KEY)).toBeNull();
    expect(sessionStorage.getItem(LEGACY_SESSION_KEY)).toBeNull();
    expect(localStorage.getItem(AI_REMEMBERED_KEYS_KEY)).toBeNull();
    expect((screen.getByRole('radio', { name: /AI provider/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/Anthropic → Claude Sonnet 5\.5/)).toBeDefined();
    // The old consent was given for the old screen's wording, so it is asked for again.
    expect((consentBox() as HTMLInputElement).checked).toBe(false);
    await user.type(screen.getByLabelText('Your question'), 'What is my net worth?{Enter}');
    await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
    expect(claude.calls).toHaveLength(0);

    await user.click(consentBox());
    await user.type(screen.getByLabelText('Your question'), 'What is my savings rate?{Enter}');
    await screen.findByRole('article', { name: 'Answer from Claude Sonnet 5.5' });
    expect(claude.calls[0]!.model).toBe('claude-sonnet-5-5');
  });
});
