import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { AiProviderError, buildAnthropicReceiptRequest, readReceiptWithAnthropic, type AnthropicReceiptClient } from '../../ai';
import { RECEIPT_INSTRUCTIONS, RECEIPT_JSON_SCHEMA, type ReceiptFile } from '../../receipts';

const photo: ReceiptFile = { kind: 'image', mediaType: 'image/jpeg', base64: 'AAAA' };
const pdf: ReceiptFile = { kind: 'pdf', mediaType: 'application/pdf', base64: 'JVBE', fileName: 'r.pdf' };

function reply(content: string, stop: Anthropic.Beta.BetaMessage['stop_reason'] = 'end_turn'): Anthropic.Beta.BetaMessage {
  return { id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: content, citations: null }], stop_reason: stop } as unknown as Anthropic.Beta.BetaMessage;
}

function fake(answer: () => Promise<Anthropic.Beta.BetaMessage>): AnthropicReceiptClient & { calls: Anthropic.Beta.MessageCreateParamsNonStreaming[] } {
  const calls: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
  return { calls, beta: { messages: { create: (body) => { calls.push(body); return answer(); } } } };
}

describe('reading a receipt with Anthropic', () => {
  it('sends the photo, the instructions and the strict schema, and nothing else', () => {
    const request = buildAnthropicReceiptRequest('claude-haiku-5-5', photo);
    expect(request.messages).toEqual([{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
      { type: 'text', text: RECEIPT_INSTRUCTIONS },
    ] }]);
    expect(request.output_config).toEqual({ effort: 'low', format: { type: 'json_schema', schema: RECEIPT_JSON_SCHEMA } });
    expect(request.system).toBeUndefined();
    expect('fallbacks' in request).toBe(false);
  });

  it('sends a PDF as a document block', () => {
    const request = buildAnthropicReceiptRequest('claude-sonnet-5-5', pdf);
    const content = request.messages[0]!.content as Anthropic.Beta.BetaContentBlockParam[];
    expect(content[0]).toEqual({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBE' } });
  });

  it('carries no file name in a PDF request', () => {
    const request = buildAnthropicReceiptRequest('claude-sonnet-5-5', { ...pdf, fileName: 'Jane Tan NRIC receipt.pdf' });
    const sent = JSON.stringify(request);
    expect(sent).not.toContain('Jane');
    expect(sent).not.toContain('NRIC');
    expect(sent).not.toContain('.pdf');
  });

  it('opts Opus and Sonnet into server-side refusal fallbacks', () => {
    for (const model of ['claude-opus-5-5', 'claude-sonnet-5-5']) {
      const request = buildAnthropicReceiptRequest(model, photo) as unknown as Record<string, unknown>;
      expect(request.betas).toEqual(['server-side-fallback-2026-07-01']);
      expect(request.fallbacks).toBe('default');
    }
  });

  it('returns the checked reading', async () => {
    const client = fake(async () => reply('{"merchant":"Grocer","date":"2026-05-01","total":"62.10","currency":"USD"}'));
    const reading = await readReceiptWithAnthropic({ apiKey: 'k', model: 'claude-opus-5-5', file: photo, client });
    expect(reading).toEqual({ merchant: 'Grocer', date: '2026-05-01', total: '62.10', currency: 'USD' });
    expect(client.calls).toHaveLength(1);
  });

  it('reports a refusal, a cut-off answer and a failed call as provider errors', async () => {
    await expect(readReceiptWithAnthropic({ apiKey: 'k', model: 'm', file: photo, client: fake(async () => reply('', 'refusal')) })).rejects.toThrow('declined');
    await expect(readReceiptWithAnthropic({ apiKey: 'k', model: 'm', file: photo, client: fake(async () => reply('{', 'max_tokens')) })).rejects.toThrow(AiProviderError);
    await expect(readReceiptWithAnthropic({ apiKey: 'k', model: 'm', file: photo, client: fake(async () => { throw new Error('offline'); }) })).rejects.toThrow('offline');
  });
});
