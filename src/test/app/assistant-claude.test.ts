import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import {
  askClaude,
  AssistantProviderError,
  buildClaudeRequest,
  MAX_HISTORY_TURNS,
  SYSTEM_PROMPT,
  type ClaudeClient,
} from '../../app/assistant/claude';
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

function message(content: Anthropic.Beta.BetaContentBlock[], stop: Anthropic.Beta.BetaMessage['stop_reason'] = 'end_turn'): Anthropic.Beta.BetaMessage {
  return { id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5', content, stop_reason: stop } as unknown as Anthropic.Beta.BetaMessage;
}

function fakeClient(respond: (body: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage>): ClaudeClient & { calls: Anthropic.Beta.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
  return { calls, beta: { messages: { create: (body) => { calls.push(body); return respond(body); } } } };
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

describe('the Claude request', () => {
  it('sends the instructions, the data slice and the question; opus gets fallbacks and medium effort', () => {
    const body = buildClaudeRequest('claude-opus-5', slice, 'How am I doing?', []);
    expect(body.model).toBe('claude-opus-5');
    expect(body.max_tokens).toBe(16000);
    expect(body.system).toEqual([
      { type: 'text', text: SYSTEM_PROMPT },
      { type: 'text', text: `Financial data (JSON):\n${dataSliceJson(slice)}`, cache_control: { type: 'ephemeral' } },
    ]);
    expect(body.messages).toEqual([{ role: 'user', content: 'How am I doing?' }]);
    expect(body.betas).toEqual(['server-side-fallback-2026-07-01']);
    expect(body.fallbacks).toBe('default');
    expect(body.output_config).toEqual({ effort: 'medium' });
  });

  it('keeps only the most recent turns, and sends no effort to Haiku', () => {
    const history = Array.from({ length: 9 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
    const body = buildClaudeRequest('claude-haiku-4-5', slice, 'now?', history);
    expect(body.messages).toHaveLength(MAX_HISTORY_TURNS * 2 + 1);
    expect(body.messages[0]).toEqual({ role: 'user', content: 'q3' });
    expect(body.output_config).toBeUndefined();
    expect(body.fallbacks).toBeUndefined();
  });
});

describe('askClaude', () => {
  it('returns the text blocks of the reply', async () => {
    const client = fakeClient(async () => message([text('You kept $3,000.00 this month.')]));
    await expect(askClaude({ apiKey: 'sk-test', model: 'claude-sonnet-5', slice, question: 'How am I doing?', history: [], client }))
      .resolves.toBe('You kept $3,000.00 this month.');
    expect(client.calls).toHaveLength(1);
  });

  it('turns a refusal, an empty reply and a transport failure into a provider error', async () => {
    const refused = fakeClient(async () => message([], 'refusal'));
    await expect(askClaude({ apiKey: 'k', model: 'claude-opus-5', slice, question: 'x', history: [], client: refused })).rejects.toThrow(/declined/);
    const empty = fakeClient(async () => message([]));
    await expect(askClaude({ apiKey: 'k', model: 'claude-opus-5', slice, question: 'x', history: [], client: empty })).rejects.toThrow(/empty/);
    const broken = fakeClient(async () => { throw new Error('socket closed'); });
    await expect(askClaude({ apiKey: 'k', model: 'claude-opus-5', slice, question: 'x', history: [], client: broken })).rejects.toBeInstanceOf(AssistantProviderError);
  });

  it('never calls out without a key', async () => {
    const client = fakeClient(async () => message([text('hi')]));
    await expect(askClaude({ apiKey: '  ', model: 'claude-opus-5', slice, question: 'x', history: [], client })).rejects.toThrow(/API key/);
    expect(client.calls).toHaveLength(0);
  });

  it('marks an answer cut off at the length limit', async () => {
    const client = fakeClient(async () => message([text('Partial')], 'max_tokens'));
    await expect(askClaude({ apiKey: 'k', model: 'claude-opus-5', slice, question: 'x', history: [], client })).resolves.toContain('cut off');
  });
});
