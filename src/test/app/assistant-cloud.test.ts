import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import {
  ANTHROPIC_MODELS,
  AiProviderError,
  buildAnthropicChatRequest,
  buildOpenRouterChatRequest,
  type AiModel,
  type AnthropicChatClient,
  type FetchLike,
} from '../../ai';
import {
  askCloud,
  assistantContext,
  buildAssistantInput,
  MAX_HISTORY_TURNS,
  replyLabel,
  SYSTEM_PROMPT,
} from '../../app/assistant/cloud';
import { buildDataSlice, dataSliceJson, type DataSlice } from '../../app/assistant/data-slice';
import { loadOverview } from '../../app/overview/query';
import { seedPortfolio } from '../../app/store/seed-portfolio';
import { createMemoryStore, type Store } from '../../store';

let store: Store;
let slice: DataSlice;

beforeAll(async () => {
  store = await createMemoryStore();
  await seedPortfolio(store);
  slice = buildDataSlice(await loadOverview(store, '2026-09'));
});
afterAll(async () => { await store.close(); });

const opus = ANTHROPIC_MODELS[0]!;
const acme: AiModel = { id: 'acme/vision', label: 'Acme Vision', readsPdf: false, structuredOutput: true };

type Body = Anthropic.Beta.MessageCreateParamsNonStreaming;

function message(content: Anthropic.Beta.BetaContentBlock[], stop: Anthropic.Beta.BetaMessage['stop_reason'] = 'end_turn'): Anthropic.Beta.BetaMessage {
  return { id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop } as unknown as Anthropic.Beta.BetaMessage;
}

function fakeClient(respond: (body: Body) => Promise<Anthropic.Beta.BetaMessage>): AnthropicChatClient & { calls: Body[] } {
  const calls: Body[] = [];
  return { calls, beta: { messages: { create: (body: Body) => { calls.push(body); return respond(body); } } } };
}

function fakeOpenRouter(content: string): { fetch: FetchLike; calls: { url: string; init?: RequestInit }[] } {
  const calls: { url: string; init?: RequestInit }[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, ...(init !== undefined ? { init } : {}) });
      return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
  };
}

const text = (t: string) => ({ type: 'text', text: t, citations: null }) as unknown as Anthropic.Beta.BetaContentBlock;

describe('the data slice sent to a cloud model (roadmap Stage 18)', () => {
  it('holds monthly aggregates only, never account names or transaction details', () => {
    const json = dataSliceJson(slice);
    expect(slice.netWorth).toEqual({
      endOfMonth: { date: '2026-09-30', bookValue: '70700.00' },
      today: { bookValue: '70700.00', atMarketValue: '79050.00' },
    });
    expect(slice.balancesByAccountTypeToday).toEqual({ checking: '23000.00', credit: '-300.00', investment: '32000.00', savings: '16000.00' });
    expect(slice.thisMonth).toEqual({ income: '6000.00', spending: '3000.00', kept: '3000.00', savingsRate: '50.00%' });
    expect(slice.spendingByCategory.find((c) => c.category === 'Dining')?.byMonth).toEqual(['250.00', '250.00', '250.00', '250.00', '250.00', '250.00']);
    for (const secret of ['Everyday Checking', 'High-Yield Savings', 'Rewards Card', 'Brokerage', 'Seed portfolio', 'p-checking', 'VTI']) {
      expect(json).not.toContain(secret);
    }
  });
});

describe('the net worth in the data slice (F-M2c)', () => {
  it('scopes an earlier month-end separately from today', async () => {
    const earlier = buildDataSlice(await loadOverview(store, '2026-03'));
    expect(earlier.month).toBe('2026-03');
    expect(earlier.netWorth.endOfMonth).toEqual({ date: '2026-03-31', bookValue: '52700.00' });
    expect(earlier.netWorth.today).toEqual(slice.netWorth.today);
  });
});

describe('what the assistant sends to a provider', () => {
  it('is the instructions, the data summary and the question, and the page previews the same text', () => {
    const input = buildAssistantInput(slice, 'How am I doing?', []);
    expect(input.instructions).toBe(SYSTEM_PROMPT);
    expect(input.context).toBe(`Financial data (JSON):\n${dataSliceJson(slice)}`);
    expect(input.context).toBe(assistantContext(slice));
    expect(input.messages).toEqual([{ role: 'user', content: 'How am I doing?' }]);
  });

  it('keeps only the most recent turns', () => {
    const history = Array.from({ length: 9 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
    const { messages } = buildAssistantInput(slice, 'now?', history);
    expect(messages).toHaveLength(MAX_HISTORY_TURNS * 2 + 1);
    expect(messages[0]).toEqual({ role: 'user', content: 'q3' });
    expect(messages[1]).toEqual({ role: 'assistant', content: 'a3' });
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'now?' });
  });

  it('reaches Anthropic with the cached data block and Opus settings', () => {
    const body = buildAnthropicChatRequest(opus.id, buildAssistantInput(slice, 'How am I doing?', []));
    expect(body.system).toEqual([
      { type: 'text', text: SYSTEM_PROMPT },
      { type: 'text', text: `Financial data (JSON):\n${dataSliceJson(slice)}`, cache_control: { type: 'ephemeral' } },
    ]);
    expect(body.messages).toEqual([{ role: 'user', content: 'How am I doing?' }]);
    expect(body.fallbacks).toBe('default');
    expect(body.output_config).toEqual({ effort: 'medium' });
  });

  it('reaches OpenRouter as one system message holding the same text', () => {
    const body = buildOpenRouterChatRequest(acme, buildAssistantInput(slice, 'How am I doing?', []));
    expect(body.messages).toEqual([
      { role: 'system', content: `${SYSTEM_PROMPT}\n\nFinancial data (JSON):\n${dataSliceJson(slice)}` },
      { role: 'user', content: 'How am I doing?' },
    ]);
  });

  it('labels who wrote a reply, naming OpenRouter when the model is reached through it', () => {
    expect(replyLabel('anthropic', opus)).toBe('Claude Opus 5.5');
    expect(replyLabel('openrouter', acme)).toBe('Acme Vision (via OpenRouter)');
  });
});

describe('askCloud', () => {
  it('asks Anthropic with the chosen model and returns its text', async () => {
    const client = fakeClient(async () => message([text('You kept $3,000.00 this month.')]));
    await expect(askCloud({ provider: 'anthropic', model: ANTHROPIC_MODELS[1]!, apiKey: 'sk-test', slice, question: 'How am I doing?', history: [], deps: { anthropicClient: client } }))
      .resolves.toBe('You kept $3,000.00 this month.');
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]!.model).toBe('claude-sonnet-5-5');
  });

  it('asks OpenRouter with the chosen model, the key and the history, and returns its text', async () => {
    const fake = fakeOpenRouter('You kept $3,000.00 this month.');
    const history = [{ question: 'Earlier?', answer: 'Earlier answer.' }];
    await expect(askCloud({ provider: 'openrouter', model: acme, apiKey: 'sk-or-test', slice, question: 'How am I doing?', history, deps: { fetch: fake.fetch } }))
      .resolves.toBe('You kept $3,000.00 this month.');
    expect(fake.calls).toHaveLength(1);
    const body = JSON.parse(String(fake.calls[0]!.init!.body)) as { model: string; messages: { role: string; content: string }[] };
    expect(body.model).toBe('acme/vision');
    expect(body.messages.slice(1)).toEqual([
      { role: 'user', content: 'Earlier?' },
      { role: 'assistant', content: 'Earlier answer.' },
      { role: 'user', content: 'How am I doing?' },
    ]);
    expect(fake.calls[0]!.init!.headers).toMatchObject({ Authorization: 'Bearer sk-or-test' });
  });

  it('turns a refusal, an empty reply and a transport failure into a provider error', async () => {
    const options = { provider: 'anthropic', model: opus, apiKey: 'k', slice, question: 'x', history: [] } as const;
    const refused = fakeClient(async () => message([], 'refusal'));
    await expect(askCloud({ ...options, deps: { anthropicClient: refused } })).rejects.toThrow(/declined/);
    const empty = fakeClient(async () => message([]));
    await expect(askCloud({ ...options, deps: { anthropicClient: empty } })).rejects.toThrow(/empty/);
    const broken = fakeClient(async () => { throw new Error('socket closed'); });
    await expect(askCloud({ ...options, deps: { anthropicClient: broken } })).rejects.toBeInstanceOf(AiProviderError);
  });

  it('never calls out without a key', async () => {
    const client = fakeClient(async () => message([text('hi')]));
    await expect(askCloud({ provider: 'anthropic', model: opus, apiKey: '  ', slice, question: 'x', history: [], deps: { anthropicClient: client } })).rejects.toThrow(/API key/);
    expect(client.calls).toHaveLength(0);
  });
});
