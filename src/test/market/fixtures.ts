import type { FetchImpl } from '../../market/twelve-data';

export function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => { data.delete(k); },
    setItem: (k, v) => { data.set(k, v); },
  };
}

export function series(currency: string, bars: readonly (readonly [string, string])[], tz = 'America/New_York'): unknown {
  return {
    meta: { symbol: 'X', interval: '1day', currency, exchange_timezone: tz, exchange: 'NASDAQ', type: 'Common Stock' },
    values: bars.map(([datetime, close]) => ({ datetime, open: close, high: close, low: close, close, volume: '1000' })),
    status: 'ok',
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export interface Call { readonly url: URL; readonly init: RequestInit | undefined }

/** A fetch that records calls and answers each with `answer(url)`. */
export function fakeFetch(answer: (url: URL) => Response | Promise<Response>): { readonly impl: FetchImpl; readonly calls: Call[] } {
  const calls: Call[] = [];
  const impl: FetchImpl = async (input, init) => {
    const url = new URL(input);
    calls.push({ url, init });
    return answer(url);
  };
  return { impl, calls };
}
