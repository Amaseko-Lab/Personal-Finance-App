// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type Anthropic from '@anthropic-ai/sdk';
import type { ReactElement } from 'react';
import { month } from '../../domain/budget/month';
import { AssistantPage } from '../../app/assistant/AssistantPage';
import type { ClaudeClient } from '../../app/assistant/claude';
import { SESSION_KEY, SETTINGS_KEY, useAssistant } from '../../app/assistant/useAssistant';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { StoreProvider, StoreReady, useStore } from '../../app/store/StoreProvider';
import { createMemoryStore, type Store } from '../../store';

let stores: Store[] = [];
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(async () => { cleanup(); await Promise.all(stores.map((s) => s.close())); stores = []; });

type Body = Anthropic.Beta.MessageCreateParamsNonStreaming;

function fakeClaude(reply: (body: Body) => Promise<string>): ClaudeClient & { calls: Body[] } {
  const calls: Body[] = [];
  return {
    calls,
    beta: {
      messages: {
        create: async (body) => {
          calls.push(body);
          const content = [{ type: 'text', text: await reply(body), citations: null }];
          return { id: 'm', type: 'message', role: 'assistant', model: body.model, content, stop_reason: 'end_turn' } as unknown as Anthropic.Beta.BetaMessage;
        },
      },
    },
  };
}

async function renderAssistant(client?: ClaudeClient): Promise<Store> {
  const store = await createMemoryStore();
  stores.push(store);
  await seedPortfolio(store);
  function Harness(): ReactElement {
    return <AssistantPage data={useAssistant(useStore(), month('2026-09'), client)} />;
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

  it('only sends to Claude after a key and explicit consent, and keeps the key in session storage', async () => {
    const user = userEvent.setup();
    const claude = fakeClaude(async () => 'You kept $3,000.00 in September.\n\nThat is half your income.');
    await renderAssistant(claude);

    await user.click(screen.getByRole('radio', { name: /Claude/ }));
    expect(screen.getByTestId('assistant-provider-status').textContent).toContain('the built-in assistant answers');
    await user.click(screen.getByText('Preview exactly what is sent'));
    const preview = screen.getByTestId('assistant-data-preview').textContent ?? '';
    expect(preview).toContain('"bookValue": "70700.00"');
    expect(preview).not.toContain('Everyday Checking');

    await user.click(screen.getByRole('button', { name: 'How am I doing this month?' }));
    await screen.findByRole('article', { name: 'Answer from Built-in (on this device)' });
    expect(claude.calls).toHaveLength(0);

    await user.type(screen.getByLabelText('Anthropic API key'), 'sk-ant-test');
    await user.click(screen.getByRole('checkbox', { name: /Send the data summary/ }));
    expect(screen.getByTestId('assistant-provider-status').textContent).toContain('Questions go to Claude');
    expect(sessionStorage.getItem(SESSION_KEY)).toContain('sk-ant-test');
    expect(localStorage.getItem(SETTINGS_KEY)).not.toContain('sk-ant-test');

    await user.type(screen.getByLabelText('Your question'), 'What is my savings rate?{Enter}');
    const answer = await screen.findByRole('article', { name: 'Answer from Claude Opus 5' });
    expect(within(answer).getByText('AI-generated')).toBeDefined();
    expect(within(answer).getByText('You kept $3,000.00 in September.')).toBeDefined();
    expect(within(answer).getByText('That is half your income.')).toBeDefined();
    // The authoritative figures are still the on-device ones.
    expect(within(answer).getByTestId('fact-savings-rate').textContent).toContain('50.00%');
    expect(claude.calls).toHaveLength(1);
    // The earlier built-in turn is sent as history.
    expect(claude.calls[0]!.messages[0]).toEqual({ role: 'user', content: 'How am I doing this month?' });

    await user.click(screen.getByRole('button', { name: 'Forget key' }));
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
    expect((screen.getByLabelText('Anthropic API key') as HTMLInputElement).value).toBe('');
  });

  it('falls back to the built-in answer when Claude fails, and says so', async () => {
    const user = userEvent.setup();
    const claude = fakeClaude(async () => { throw new Error('offline'); });
    await renderAssistant(claude);
    await user.click(screen.getByRole('radio', { name: /Claude/ }));
    await user.type(screen.getByLabelText('Anthropic API key'), 'sk-ant-test');
    await user.click(screen.getByRole('checkbox', { name: /Send the data summary/ }));
    await user.type(screen.getByLabelText('Your question'), 'What is my net worth?{Enter}');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Claude could not answer: offline'));
    expect(screen.getByText(/At the end of Sep 2026 your net worth was \$70,700\.00 at book value/)).toBeDefined();
  });
});
