import { describe, expect, it, vi } from 'vitest';
import { fetchDailyCloses, requestKey } from '../../market/twelve-data';
import { fakeFetch, jsonResponse, series } from './fixtures';

const ANT = { symbol: 'ANT' };


describe('fetchDailyCloses', () => {
  it('parses a single-symbol response and keeps closes as exact text', async () => {
    const { impl, calls } = fakeFetch(() => jsonResponse(series('USD', [['2026-11-19', '5.23000'], ['2026-11-18', '5.1']])));
    const results = await fetchDailyCloses([ANT], 'k-1', impl, 30);
    const r = results.get('ANT')!;
    expect(r).toEqual({ ok: true, data: { currency: 'USD', exchangeTz: 'America/New_York', bars: [{ date: '2026-11-19', closeText: '5.23000' }, { date: '2026-11-18', closeText: '5.1' }] } });
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(url.origin + url.pathname).toBe('https://api.twelvedata.com/time_series');
    expect(url.searchParams.get('symbol')).toBe('ANT');
    expect(url.searchParams.get('interval')).toBe('1day');
    expect(url.searchParams.get('outputsize')).toBe('30');
    expect(url.search).not.toContain('k-1');
    expect(new Headers(init?.headers).get('Authorization')).toBe('apikey k-1');
  });

  it('parses a batch response and reports an unknown symbol on its own', async () => {
    const { impl, calls } = fakeFetch(() => jsonResponse({
      ANT: series('USD', [['2026-11-19', '5.23']]),
      ZZZZ: { code: 400, message: '**symbol** not found', status: 'error' },
    }));
    const results = await fetchDailyCloses([ANT, { symbol: 'ZZZZ' }, { symbol: 'MISSING' }], 'k', impl);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url.searchParams.get('symbol')).toBe('ANT,ZZZZ,MISSING');
    expect(results.get('ANT')!.ok).toBe(true);
    expect(results.get('ZZZZ')).toEqual({ ok: false, failure: 'unknown-symbol' });
    expect(results.get('MISSING')).toEqual({ ok: false, failure: 'unknown-symbol' });
  });

  it('chunks 8 symbols per request and groups by exchange', async () => {
    const { impl, calls } = fakeFetch(() => jsonResponse({}));
    const many = Array.from({ length: 10 }, (_, i) => ({ symbol: `T${String.fromCharCode(65 + i)}` }));
    await fetchDailyCloses([...many, { symbol: 'D05', exchange: 'SGX' }], 'k', impl);
    expect(calls.map((c) => [c.url.searchParams.get('symbol')!.split(',').length, c.url.searchParams.get('exchange')])).toEqual([[8, null], [2, null], [1, 'SGX']]);
    expect(requestKey({ symbol: 'D05', exchange: 'SGX' })).toBe('SGX:D05');
  });

  it.each([
    [401, 'bad-key'],
    [429, 'rate-limit'],
    [400, 'unknown-symbol'],
    [404, 'unknown-symbol'],
    [500, 'bad-response'],
  ] as const)('maps an error body with code %i to %s', async (code, failure) => {
    const { impl } = fakeFetch(() => jsonResponse({ code, message: 'nope', status: 'error' }));
    expect((await fetchDailyCloses([ANT], 'k', impl)).get('ANT')).toEqual({ ok: false, failure });
  });

  it('maps HTTP 401 and 429 statuses', async () => {
    expect((await fetchDailyCloses([ANT], 'k', fakeFetch(() => jsonResponse({}, 401)).impl)).get('ANT')).toEqual({ ok: false, failure: 'bad-key' });
    expect((await fetchDailyCloses([ANT], 'k', fakeFetch(() => jsonResponse({}, 429)).impl)).get('ANT')).toEqual({ ok: false, failure: 'rate-limit' });
  });

  it.each([
    ['not an object', 'text'],
    ['no meta', { values: [{ datetime: '2026-11-19', close: '1' }], status: 'ok' }],
    ['empty values', { meta: { currency: 'USD', exchange_timezone: 'America/New_York' }, values: [], status: 'ok' }],
    ['numeric close', { meta: { currency: 'USD', exchange_timezone: 'America/New_York' }, values: [{ datetime: '2026-11-19', close: 5.23 }], status: 'ok' }],
    ['bad date', series('USD', [['yesterday', '5']])],
    ['negative close', series('USD', [['2026-11-19', '-5']])],
  ])('rejects a malformed response (%s)', async (_name, body) => {
    const { impl } = fakeFetch(() => jsonResponse(body));
    expect((await fetchDailyCloses([ANT], 'k', impl)).get('ANT')).toEqual({ ok: false, failure: 'bad-response' });
  });

  it('rejects a body that is not JSON', async () => {
    const { impl } = fakeFetch(() => new Response('<html>', { status: 200 }));
    expect((await fetchDailyCloses([ANT], 'k', impl)).get('ANT')).toEqual({ ok: false, failure: 'bad-response' });
  });

  it('reports offline when the request fails', async () => {
    const impl = async (): Promise<Response> => { throw new TypeError('Failed to fetch'); };
    expect((await fetchDailyCloses([ANT], 'k', impl)).get('ANT')).toEqual({ ok: false, failure: 'offline' });
  });

  it('aborts after 15 seconds and reports offline', async () => {
    vi.useFakeTimers();
    try {
      const impl = (_input: string, init?: RequestInit): Promise<Response> =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
      const pending = fetchDailyCloses([ANT], 'k', impl);
      await vi.advanceTimersByTimeAsync(15_000);
      expect((await pending).get('ANT')).toEqual({ ok: false, failure: 'offline' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends country for a US ticker and keeps the exchange group apart', async () => {
    const { impl, calls } = fakeFetch(() => jsonResponse({}));
    await fetchDailyCloses([{ symbol: 'ANT', country: 'United States' }, { symbol: 'D05', exchange: 'SGX' }], 'k', impl);
    expect(calls.map((c) => [c.url.searchParams.get('country'), c.url.searchParams.get('exchange')])).toEqual([['United States', null], [null, 'SGX']]);
  });

  it('keeps only the newest bars when more than asked for come back', async () => {
    const { impl } = fakeFetch(() => jsonResponse(series('USD', [['2026-11-17', '1'], ['2026-11-19', '3'], ['2026-11-18', '2']])));
    const r = (await fetchDailyCloses([ANT], 'k', impl, 2)).get('ANT')!;
    expect(r.ok && r.data.bars.map((b) => b.date)).toEqual(['2026-11-19', '2026-11-18']);
  });

  it('treats a key that cannot be a header value as a bad key, not offline', async () => {
    const { impl, calls } = fakeFetch(() => jsonResponse({}));
    expect((await fetchDailyCloses([ANT], 'bad\nkey', impl)).get('ANT')).toEqual({ ok: false, failure: 'bad-key' });
    expect(calls).toHaveLength(0);
  });
});
