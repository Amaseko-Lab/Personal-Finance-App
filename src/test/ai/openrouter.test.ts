import { describe, expect, it } from 'vitest';
import { buildOpenRouterReceiptRequest, listOpenRouterVisionModels, parseOpenRouterModels, readReceiptWithOpenRouter, type AiModel, type FetchLike } from '../../ai';
import { RECEIPT_JSON_SCHEMA, type ReceiptFile } from '../../receipts';

const photo: ReceiptFile = { kind: 'image', mediaType: 'image/jpeg', base64: 'AAAA' };
const pdf: ReceiptFile = { kind: 'pdf', mediaType: 'application/pdf', base64: 'JVBE', fileName: 'r.pdf' };
const vision: AiModel = { id: 'acme/vision', label: 'Acme Vision', readsPdf: false, structuredOutput: true };
const pdfModel: AiModel = { id: 'acme/docs', label: 'Acme Docs', readsPdf: true, structuredOutput: false };

function respond(status: number, body: unknown): { fetch: FetchLike; calls: { url: string; init?: RequestInit }[] } {
  const calls: { url: string; init?: RequestInit }[] = [];
  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, ...(init !== undefined ? { init } : {}) });
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    },
  };
}

describe('the OpenRouter model list', () => {
  it('keeps image-reading models, marks PDF and schema support, and sorts by name', () => {
    const models = parseOpenRouterModels({ data: [
      { id: 'b/text', name: 'B Text', architecture: { input_modalities: ['text'] } },
      { id: 'z/docs', name: 'Zed Docs', architecture: { input_modalities: ['text', 'image', 'file'] }, supported_parameters: ['max_tokens'] },
      { id: 'a/eyes', name: 'Ace Eyes', architecture: { input_modalities: ['image'] }, supported_parameters: ['structured_outputs'] },
      { id: 42, name: 'broken' },
      null,
    ] });
    expect(models).toEqual([
      { id: 'a/eyes', label: 'Ace Eyes', readsPdf: false, structuredOutput: true },
      { id: 'z/docs', label: 'Zed Docs', readsPdf: true, structuredOutput: false },
    ]);
  });

  it('is fetched without a key', async () => {
    const server = respond(200, { data: [] });
    await listOpenRouterVisionModels(server.fetch);
    expect(server.calls[0]!.url).toBe('https://openrouter.ai/api/v1/models?input_modalities=image');
    expect(server.calls[0]!.init).toBeUndefined();
  });
});

describe('reading a receipt with OpenRouter', () => {
  it('sends the photo and asks for the schema when the model supports it', () => {
    const body = buildOpenRouterReceiptRequest(vision, photo);
    expect(body.model).toBe('acme/vision');
    expect(JSON.stringify(body.messages)).toContain('data:image/jpeg;base64,AAAA');
    expect(body.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'receipt', strict: true, schema: RECEIPT_JSON_SCHEMA } });
    expect(body.plugins).toBeUndefined();
  });

  it('pins the native PDF engine so no conversion service sees the file', () => {
    const body = buildOpenRouterReceiptRequest(pdfModel, pdf);
    expect(body.plugins).toEqual([{ id: 'file-parser', pdf: { engine: 'native' } }]);
    expect(body.response_format).toBeUndefined();
  });

  it('sends every PDF as receipt.pdf and never the real file name', async () => {
    const named: ReceiptFile = { ...pdf, fileName: 'Jane Tan NRIC receipt.pdf' };
    const body = buildOpenRouterReceiptRequest(pdfModel, named);
    expect(JSON.stringify(body.messages)).toContain('"filename":"receipt.pdf"');
    expect(JSON.stringify(body)).not.toContain('Jane');
    expect(JSON.stringify(body)).not.toContain('NRIC');
    const server = respond(200, { choices: [{ finish_reason: 'stop', message: { content: '{"merchant":"Cafe","date":"2026-05-02","total":"4.5","currency":"eur"}' } }] });
    await readReceiptWithOpenRouter({ apiKey: 'k', model: pdfModel, file: named, fetch: server.fetch });
    const sent = String(server.calls[0]!.init!.body);
    expect(sent).toContain('"filename":"receipt.pdf"');
    expect(sent).not.toContain('Jane Tan');
    expect(sent).not.toContain('NRIC');
  });

  it('refuses to send a PDF to a model that cannot read one itself', async () => {
    const server = respond(200, {});
    await expect(readReceiptWithOpenRouter({ apiKey: 'k', model: vision, file: pdf, fetch: server.fetch })).rejects.toThrow('cannot read PDFs');
    expect(server.calls).toHaveLength(0);
  });

  it('sends the key as a bearer token and returns the checked reading', async () => {
    const server = respond(200, { choices: [{ finish_reason: 'stop', message: { content: '{"merchant":"Cafe","date":"2026-05-02","total":"4.5","currency":"eur"}' } }] });
    const reading = await readReceiptWithOpenRouter({ apiKey: ' sk-or-test ', model: vision, file: photo, fetch: server.fetch });
    expect(reading).toEqual({ merchant: 'Cafe', date: '2026-05-02', total: '4.50', currency: 'EUR' });
    expect(server.calls[0]!.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect((server.calls[0]!.init!.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-test');
  });

  it('explains a rejected key, missing credit and an error body', async () => {
    await expect(readReceiptWithOpenRouter({ apiKey: 'k', model: vision, file: photo, fetch: respond(401, {}).fetch })).rejects.toThrow('rejected the API key');
    await expect(readReceiptWithOpenRouter({ apiKey: 'k', model: vision, file: photo, fetch: respond(402, {}).fetch })).rejects.toThrow('no credit');
    await expect(readReceiptWithOpenRouter({ apiKey: 'k', model: vision, file: photo, fetch: respond(200, { error: { message: 'x' } }).fetch })).rejects.toThrow('could not complete');
  });
});
