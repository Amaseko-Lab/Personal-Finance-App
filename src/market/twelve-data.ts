/**
 * Twelve Data daily closes (https://twelvedata.com/docs#time-series).
 *
 * Only holding symbols and the person's own key leave the device, never
 * amounts. The key goes in an `Authorization: apikey <key>` header, not the
 * URL. A close stays the raw JSON string (the API sends strings) so it reaches
 * `UnitPrice.fromDecimalString` without ever becoming a float.
 *
 * Response shapes handled:
 *   - one symbol: `{ meta: { currency, exchange_timezone, ... }, values: [{ datetime, close, ... }], status: 'ok' }`;
 *   - several symbols: `{ "ANT": { meta, values, status }, "AAPL": { ... } }`, where
 *     a failed symbol is `{ code, message, status: 'error' }`;
 *   - a whole-request error: `{ code, message, status: 'error' }` (401 bad key,
 *     429 rate limit, 400 or 404 unknown symbol).
 */

export type PriceFailure = 'offline' | 'bad-key' | 'rate-limit' | 'unknown-symbol' | 'bad-response';

export interface DailyBar {
  /** The trading day, YYYY-MM-DD, in the exchange's time zone. */
  readonly date: string;
  /** The close exactly as sent, e.g. "5.23000". */
  readonly closeText: string;
}

export interface DailyCloses {
  readonly currency: string;
  readonly exchangeTz: string;
  readonly bars: readonly DailyBar[];
}

export type SymbolResult =
  | { readonly ok: true; readonly data: DailyCloses }
  | { readonly ok: false; readonly failure: PriceFailure };

export interface PriceRequest {
  readonly symbol: string;
  readonly exchange?: string | undefined;
  readonly country?: string | undefined;
}

export type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export const TWELVE_DATA_URL = 'https://api.twelvedata.com/time_series';
/** The free tier allows 8 symbols (credits) a minute. */
export const MAX_SYMBOLS_PER_REQUEST = 8;
export const REQUEST_TIMEOUT_MS = 15_000;

/** The key results are returned under: `SYMBOL`, or `EXCHANGE:SYMBOL` when an exchange is named. */
export function requestKey(request: PriceRequest): string {
  return request.exchange === undefined ? request.symbol : `${request.exchange}:${request.symbol}`;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL = /^\d+(?:\.\d+)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function failureForCode(code: unknown): PriceFailure {
  if (code === 401) return 'bad-key';
  if (code === 429) return 'rate-limit';
  if (code === 400 || code === 404) return 'unknown-symbol';
  return 'bad-response';
}

function isErrorBody(body: Record<string, unknown>): boolean {
  return body.status === 'error' || (typeof body.code === 'number' && body.values === undefined && body.meta === undefined);
}

function parseSeries(body: unknown, outputsize: number): SymbolResult {
  if (!isRecord(body)) return { ok: false, failure: 'bad-response' };
  if (isErrorBody(body)) return { ok: false, failure: failureForCode(body.code) };
  const meta = body.meta;
  if (!isRecord(meta) || typeof meta.currency !== 'string' || meta.currency === '' || typeof meta.exchange_timezone !== 'string' || meta.exchange_timezone === '') {
    return { ok: false, failure: 'bad-response' };
  }
  if (!Array.isArray(body.values) || body.values.length === 0) return { ok: false, failure: 'bad-response' };
  const bars: DailyBar[] = [];
  for (const value of body.values as unknown[]) {
    if (!isRecord(value)) return { ok: false, failure: 'bad-response' };
    const { datetime, close } = value;
    // A close must arrive as a string: a JSON number has already been through a float.
    if (typeof datetime !== 'string' || !DATE.test(datetime) || typeof close !== 'string' || !DECIMAL.test(close)) {
      return { ok: false, failure: 'bad-response' };
    }
    bars.push({ date: datetime, closeText: close });
  }
  // Newest first, and never more than were asked for.
  bars.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { ok: true, data: { currency: meta.currency.toUpperCase(), exchangeTz: meta.exchange_timezone, bars: bars.slice(0, outputsize) } };
}

/** Split one chunk's response body into a result per requested symbol. */
function parseChunk(body: unknown, chunk: readonly PriceRequest[], outputsize: number): Map<string, SymbolResult> {
  const out = new Map<string, SymbolResult>();
  const keyOf = (r: PriceRequest): string => requestKey(r);
  if (!isRecord(body)) {
    for (const r of chunk) out.set(keyOf(r), { ok: false, failure: 'bad-response' });
    return out;
  }
  // A single symbol, or a whole-request error: one body for the whole chunk.
  if (chunk.length === 1 || body.values !== undefined || body.meta !== undefined || isErrorBody(body)) {
    const result = parseSeries(body, outputsize);
    for (const r of chunk) out.set(keyOf(r), result);
    return out;
  }
  const byUpper = new Map<string, unknown>();
  for (const [name, value] of Object.entries(body)) byUpper.set(name.toUpperCase(), value);
  for (const r of chunk) {
    out.set(keyOf(r), byUpper.has(r.symbol) ? parseSeries(byUpper.get(r.symbol), outputsize) : { ok: false, failure: 'unknown-symbol' });
  }
  return out;
}

async function fetchChunk(chunk: readonly PriceRequest[], key: string, fetchImpl: FetchImpl, outputsize: number): Promise<Map<string, SymbolResult>> {
  const failAll = (failure: PriceFailure): Map<string, SymbolResult> => new Map(chunk.map((r) => [requestKey(r), { ok: false, failure } as SymbolResult]));
  const params = new URLSearchParams({ symbol: chunk.map((r) => r.symbol).join(','), interval: '1day', outputsize: String(outputsize) });
  const exchange = chunk[0]?.exchange;
  if (exchange !== undefined) params.set('exchange', exchange);
  const country = chunk[0]?.country;
  if (country !== undefined) params.set('country', country);
  // Building the header throws a TypeError for a key with characters a header cannot hold: that is the key's fault, not the network's.
  let headers: Headers;
  try {
    headers = new Headers({ Authorization: `apikey ${key}` });
  } catch {
    return failAll('bad-key');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchImpl(`${TWELVE_DATA_URL}?${params.toString()}`, {
      method: 'GET',
      headers,
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    clearTimeout(timer);
    return failAll('offline');
  }
  try {
    if (response.status === 401 || response.status === 403) return failAll('bad-key');
    if (response.status === 429) return failAll('rate-limit');
    let body: unknown;
    try {
      body = await response.json();
    } catch (caught) {
      return failAll(caught instanceof DOMException && caught.name === 'AbortError' ? 'offline' : 'bad-response');
    }
    return parseChunk(body, chunk, outputsize);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch the last `outputsize` daily bars for each symbol. Symbols are batched
 * (comma-joined) up to {@link MAX_SYMBOLS_PER_REQUEST} per request, grouped by
 * exchange and country. Never throws: every requested symbol gets a result, keyed by
 * {@link requestKey}.
 */
export async function fetchDailyCloses(
  requests: readonly PriceRequest[],
  key: string,
  fetchImpl: FetchImpl = (input, init) => fetch(input, init),
  outputsize = 30,
): Promise<Map<string, SymbolResult>> {
  const groups = new Map<string, PriceRequest[]>();
  const seen = new Set<string>();
  for (const request of requests) {
    if (seen.has(requestKey(request))) continue;
    seen.add(requestKey(request));
    const groupKey = `${request.exchange ?? ''}|${request.country ?? ''}`;
    const group = groups.get(groupKey) ?? [];
    group.push(request);
    groups.set(groupKey, group);
  }
  const results = new Map<string, SymbolResult>();
  for (const group of groups.values()) {
    for (let i = 0; i < group.length; i += MAX_SYMBOLS_PER_REQUEST) {
      const chunk = group.slice(i, i + MAX_SYMBOLS_PER_REQUEST);
      for (const [name, result] of await fetchChunk(chunk, key, fetchImpl, outputsize)) results.set(name, result);
    }
  }
  return results;
}
