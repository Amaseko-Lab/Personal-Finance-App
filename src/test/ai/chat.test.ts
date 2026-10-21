import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import {
  AiProviderError,
  buildAnthropicChatRequest,
  buildOpenRouterChatRequest,
  chat,
  type AiModel,
  type AnthropicChatClient,
  type ChatInput,
  type FetchLike,
} from '../../ai';

const input: ChatInput = {
  instructions: 'Answer from the data.',
  context: 'Financial data (JSON):\n{"month":"2026-09"}',
  messages: [
    { role: 'user', content: 'Earlier question' },
    { role: 'assistant', content: 'Earlier answer' },
    { role: 'user', content: 'What is my savings rate?' },
  ],
};

const opus: AiModel = { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', readsPdf: true, structuredOutput: true };
const acme: AiModel = { id: 'acme/vision', label: 'Acme Vision', readsPdf: false, structuredOutput: true };

type Body = Anthropic.Beta.MessageCreateParamsNonStreaming;

function reply(content: Anthropic.Beta.BetaContentBlock[], stop: Anthropic.Beta.BetaMessage['stop_reason'] = 'end_turn'): Anthropic.Beta.BetaMessage {
  return { id: 'msg', type: 'message', role: 'assistant', model: 'm', content, stop_reason: stop } as unknown as Anthropic.Beta.BetaMessage;
}
const text = (t: string): Anthropic.Beta.BetaContentBlock => ({ type: 'text', text: t, citations: null }) as unknown as Anthropic.Beta.BetaContentBlock;

function fakeClient(respond: (body: Body) => Promise<Anthropic.Beta.BetaMessage>): AnthropicChatClient & { calls: Body[] } {
  const calls: Body[] = [];
  return { calls, beta: { messages: { create: (body: Body) => { calls.push(body); return respond(body); } } } };
}

function server(status: number, body: unknown): { fetch: FetchLike; calls: { url: string; init?: RequestInit }[] } {
  const calls: { url: string; init?: RequestInit }[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, ...(init !== undefined ? { init } : {}) });
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    },
  };
}

const completion = (message: unknown, finish = 'stop'): unknown => ({ choices: [{ finish_reason: finish, message }] });

describe('the Anthropic chat request', () => {
  it('sends the instructions and the cached data block as system text, then the conversation; Opus gets fallbacks and medium effort', () => {
    const body = buildAnthropicChatRequest('claude-opus-5-5', input);
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.max_tokens).toBe(16000);
    expect(body.system).toEqual([
      { type: 'text', text: 'Answer from the data.' },
      { type: 'text', text: 'Financial data (JSON):\n{"month":"2026-09"}', cache_control: { type: 'ephemeral' } },
    ]);
    expect(body.messages).toEqual(input.messages);
    expect(body.betas).toEqual(['server-side-fallback-2026-07-01']);
    expect(body.fallbacks).toBe('default');
    expect(body.output_config).toEqual({ effort: 'medium' });
  });

  it('gives Sonnet medium effort without fallbacks, and Haiku neither', () => {
    const sonnet = buildAnthropicChatRequest('claude-sonnet-5-5', input);
    expect(sonnet.output_config).toEqual({ effort: 'medium' });
    expect(sonnet.fallbacks).toBeUndefined();
    const haiku = buildAnthropicChatRequest('claude-haiku-5-5', input);
    expect(haiku.output_config).toBeUndefined();
    expect(haiku.fallbacks).toBeUndefined();
    expect(haiku.betas).toBeUndefined();
  });
});

describe('the OpenRouter chat request', () => {
  it('puts the instructions and the data in one system message, then the conversation, for the chosen model', () => {
    const body = buildOpenRouterChatRequest(acme, input);
    expect(body).toEqual({
      model: 'acme/vision',
      max_tokens: 8000,
      messages: [
        { role: 'system', content: 'Answer from the data.\n\nFinancial data (JSON):\n{"month":"2026-09"}' },
        ...input.messages,
      ],
    });
  });

  it('asks for no schema, plugins or files', () => {
    const body = buildOpenRouterChatRequest(acme, input);
    expect(body.response_format).toBeUndefined();
    expect(body.plugins).toBeUndefined();
  });
});

describe('chatting with Anthropic', () => {
  it('returns the text blocks of the reply', async () => {
    const client = fakeClient(async () => reply([text('You kept $3,000.00.'), text('That is half your income.')]));
    await expect(chat({ provider: 'anthropic', model: opus, apiKey: 'sk-ant', input }, { anthropicClient: client })).resolves.toBe('You kept $3,000.00.\nThat is half your income.');
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]!.model).toBe('claude-opus-5-5');
  });

  it('turns a refusal, an empty reply and a transport failure into a provider error', async () => {
    const refused = fakeClient(async () => reply([], 'refusal'));
    await expect(chat({ provider: 'anthropic', model: opus, apiKey: 'k', input }, { anthropicClient: refused })).rejects.toThrow(/declined/);
    const empty = fakeClient(async () => reply([]));
    await expect(chat({ provider: 'anthropic', model: opus, apiKey: 'k', input }, { anthropicClient: empty })).rejects.toThrow(/empty/);
    const broken = fakeClient(async () => { throw new Error('socket closed'); });
    const failure = chat({ provider: 'anthropic', model: opus, apiKey: 'k', input }, { anthropicClient: broken });
    await expect(failure).rejects.toBeInstanceOf(AiProviderError);
    await expect(failure).rejects.toThrow('socket closed');
  });

  it('marks an answer cut off at the length limit', async () => {
    const client = fakeClient(async () => reply([text('Partial')], 'max_tokens'));
    await expect(chat({ provider: 'anthropic', model: opus, apiKey: 'k', input }, { anthropicClient: client })).resolves.toContain('cut off');
  });
});

describe('chatting with OpenRouter', () => {
  it('posts to the chat completions endpoint with the key as a bearer token, and returns the reply', async () => {
    const fake = server(200, completion({ content: ' You kept $3,000.00. ' }));
    await expect(chat({ provider: 'openrouter', model: acme, apiKey: ' sk-or-1 ', input }, { fetch: fake.fetch })).resolves.toBe('You kept $3,000.00.');
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const init = fake.calls[0]!.init!;
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer sk-or-1', 'X-Title': 'Meridian' });
    expect(JSON.parse(String(init.body))).toEqual(buildOpenRouterChatRequest(acme, input));
  });

  it('accepts content returned as text parts', async () => {
    const fake = server(200, completion({ content: [{ type: 'text', text: 'Part one. ' }, { type: 'text', text: 'Part two.' }] }));
    await expect(chat({ provider: 'openrouter', model: acme, apiKey: 'k', input }, { fetch: fake.fetch })).resolves.toBe('Part one. Part two.');
  });

  it('marks an answer cut off at the length limit', async () => {
    const fake = server(200, completion({ content: 'Partial' }, 'length'));
    await expect(chat({ provider: 'openrouter', model: acme, apiKey: 'k', input }, { fetch: fake.fetch })).resolves.toBe('Partial\n\n(The answer was cut off at the length limit.)');
  });

  it('explains a failed status, an error body, an empty reply, a network failure and an unreadable answer', async () => {
    const ask = (deps: { fetch: FetchLike }): Promise<string> => chat({ provider: 'openrouter', model: acme, apiKey: 'k', input }, deps);
    await expect(ask(server(401, {}))).rejects.toThrow(/rejected the API key/);
    await expect(ask(server(402, {}))).rejects.toThrow(/no credit/);
    await expect(ask(server(404, {}))).rejects.toThrow(/no longer available/);
    await expect(ask(server(429, {}))).rejects.toThrow(/rate limiting/);
    await expect(ask(server(500, {}))).rejects.toThrow('OpenRouter returned an error (500).');
    await expect(ask(server(200, { error: { message: 'secret detail' } }))).rejects.toThrow('OpenRouter could not complete the request. Try again or choose another model.');
    await expect(ask(server(200, completion({ content: '  ' })))).rejects.toThrow(/empty/);
    await expect(ask(server(200, { choices: [] }))).rejects.toThrow(/empty/);
    await expect(ask({ fetch: async () => { throw new TypeError('Failed to fetch'); } })).rejects.toThrow('Could not reach OpenRouter. Check your connection.');
    await expect(ask({ fetch: async () => new Response('not json', { status: 200 }) })).rejects.toThrow(/could not be read/);
    await expect(ask(server(401, {}))).rejects.toBeInstanceOf(AiProviderError);
  });
});

describe('chat', () => {
  it('never calls out without a key', async () => {
    const client = fakeClient(async () => reply([text('hi')]));
    const fake = server(200, completion({ content: 'hi' }));
    await expect(chat({ provider: 'anthropic', model: opus, apiKey: '  ', input }, { anthropicClient: client })).rejects.toThrow(/API key/);
    await expect(chat({ provider: 'openrouter', model: acme, apiKey: '', input }, { fetch: fake.fetch })).rejects.toThrow(/API key/);
    expect(client.calls).toHaveLength(0);
    expect(fake.calls).toHaveLength(0);
  });

  it('sends to the chosen provider only', async () => {
    const client = fakeClient(async () => reply([text('from anthropic')]));
    const fake = server(200, completion({ content: 'from openrouter' }));
    await chat({ provider: 'anthropic', model: opus, apiKey: 'k', input }, { anthropicClient: client, fetch: fake.fetch });
    expect(client.calls).toHaveLength(1);
    expect(fake.calls).toHaveLength(0);
    await chat({ provider: 'openrouter', model: acme, apiKey: 'k', input }, { anthropicClient: client, fetch: fake.fetch });
    expect(client.calls).toHaveLength(1);
    expect(fake.calls).toHaveLength(1);
  });
});
