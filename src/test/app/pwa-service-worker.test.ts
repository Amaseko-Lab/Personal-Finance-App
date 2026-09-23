import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

/**
 * Executes the real service-worker template (with its build placeholders
 * filled) against a fake worker global, so the install/activate/fetch contract
 * is proven on the shipped source rather than on a re-implementation.
 */

const ORIGIN = 'https://meridian.test';
const CACHE_NAME = 'meridian-shell-new';
const PRECACHE = [
  '/assets/main-abc.js',
  '/assets/db.worker-abc.js',
  '/assets/sqlite3-abc.wasm',
  '/index.html',
  '/src/spike/harness.html',
  '/manifest.webmanifest',
  '/offline.html',
  '/icons/icon-192.svg',
];

type Handler = (event: unknown) => void;

class FakeCache {
  readonly entries = new Map<string, Response>();
  readonly addAllRequests: Request[] = [];

  constructor(private readonly fetcher: (request: Request) => Promise<Response>) {}

  async addAll(requests: readonly Request[]): Promise<void> {
    this.addAllRequests.push(...requests);
    const responses = await Promise.all(requests.map((request) => this.fetcher(request)));
    responses.forEach((response, index) => {
      if (!response.ok) throw new TypeError('addAll: bad response');
      this.entries.set(new URL(requests[index]!.url).pathname, response);
    });
  }

  async match(key: string): Promise<Response | undefined> {
    return this.entries.get(key)?.clone();
  }
}

function loadWorker(options: { readonly networkUp?: boolean; readonly existingCaches?: readonly string[] } = {}) {
  const handlers = new Map<string, Handler>();
  const networkUp = { value: options.networkUp ?? true };
  const fetchMock = vi.fn(async (input: Request | string): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.url;
    if (!networkUp.value) throw new TypeError('Failed to fetch');
    return new Response(`network:${new URL(url, ORIGIN).pathname}`, { status: 200 });
  });
  const stores = new Map<string, FakeCache>();
  for (const name of options.existingCaches ?? []) stores.set(name, new FakeCache(fetchMock));
  const caches = {
    open: vi.fn(async (name: string) => {
      const existing = stores.get(name);
      if (existing !== undefined) return existing;
      const created = new FakeCache(fetchMock);
      stores.set(name, created);
      return created;
    }),
    keys: vi.fn(async () => [...stores.keys()]),
    delete: vi.fn(async (name: string) => stores.delete(name)),
  };
  const self = {
    location: { origin: ORIGIN },
    clients: { claim: vi.fn(async () => undefined) },
    skipWaiting: vi.fn(async () => undefined),
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
  };
  const template = readFileSync(resolve(process.cwd(), 'src/pwa/service-worker.template.js'), 'utf8');
  const source = template
    .replace('__MERIDIAN_CACHE_NAME__', CACHE_NAME)
    .replace('__MERIDIAN_PRECACHE_URLS__', JSON.stringify(PRECACHE));
  // A worker resolves relative Request URLs against its own location.
  class WorkerRequest extends Request {
    constructor(input: string, init?: RequestInit) {
      super(new URL(input, ORIGIN), init);
    }
  }
  runInNewContext(source, { self, caches, fetch: fetchMock, Request: WorkerRequest, Response, URL, Promise });

  const dispatch = (type: string, event: unknown): void => {
    const handler = handlers.get(type);
    if (handler === undefined) throw new Error(`no ${type} handler`);
    handler(event);
  };

  async function install(): Promise<void> {
    let pending: Promise<unknown> = Promise.resolve();
    dispatch('install', { waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
    await pending;
  }

  async function activate(): Promise<void> {
    let pending: Promise<unknown> = Promise.resolve();
    dispatch('activate', { waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
    await pending;
  }

  /** Dispatch a fetch; resolves to the SW response, or `null` when not handled. */
  async function request(
    path: string,
    init: { readonly mode?: 'navigate' | 'cors' | 'no-cors'; readonly method?: string } = {},
  ): Promise<Response | null> {
    let responded: Promise<Response> | null = null;
    const request = {
      url: new URL(path, ORIGIN).toString(),
      method: init.method ?? 'GET',
      mode: init.mode ?? 'cors',
    };
    dispatch('fetch', { request, respondWith: (promise: Promise<Response>) => { responded = promise; } });
    return responded === null ? null : await responded;
  }

  return { self, caches, stores, fetchMock, networkUp, install, activate, request, dispatch };
}

describe('Meridian service worker template', () => {
  it('precaches the complete build list atomically, bypassing the HTTP cache, without skipping waiting', async () => {
    const worker = loadWorker();
    await worker.install();

    const cache = worker.stores.get(CACHE_NAME)!;
    expect(cache.addAllRequests.map((request) => new URL(request.url).pathname)).toEqual(PRECACHE);
    expect(cache.addAllRequests.every((request) => request.cache === 'reload')).toBe(true);
    expect([...cache.entries.keys()].sort()).toEqual([...PRECACHE].sort());
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
  });

  it('fails installation when any required resource is unavailable', async () => {
    const worker = loadWorker({ networkUp: false });
    await expect(worker.install()).rejects.toThrow();
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
  });

  it('activates only on the explicit user-mediated message', () => {
    const worker = loadWorker();
    worker.dispatch('message', { data: { type: 'SOMETHING_ELSE' } });
    worker.dispatch('message', { data: null });
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
    worker.dispatch('message', { data: { type: 'SKIP_WAITING' } });
    expect(worker.self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('removes only older Meridian shell caches on activation, then claims clients', async () => {
    const worker = loadWorker({ existingCaches: ['meridian-shell-old', 'unrelated-cache'] });
    await worker.install();
    await worker.activate();

    expect([...worker.stores.keys()].sort()).toEqual([CACHE_NAME, 'unrelated-cache'].sort());
    expect(worker.self.clients.claim).toHaveBeenCalledTimes(1);
  });

  it('serves the cached app shell for BrowserRouter deep links and the harness HTML for the harness', async () => {
    const worker = loadWorker();
    await worker.install();
    worker.networkUp.value = false;
    worker.fetchMock.mockClear();

    for (const path of ['/', '/transactions', '/budget?month=2026-08', '/goals']) {
      const response = await worker.request(path, { mode: 'navigate' });
      expect(await response!.text()).toBe('network:/index.html');
    }
    const harness = await worker.request('/src/spike/harness.html?seed=1', { mode: 'navigate' });
    expect(await harness!.text()).toBe('network:/src/spike/harness.html');
    expect(worker.fetchMock).not.toHaveBeenCalled();
  });

  it('returns the honest offline fallback for a navigation cache miss while offline', async () => {
    const worker = loadWorker();
    await worker.install();
    worker.stores.get(CACHE_NAME)!.entries.delete('/index.html');
    worker.networkUp.value = false;

    const response = await worker.request('/transactions', { mode: 'navigate' });
    expect(await response!.text()).toBe('network:/offline.html');
  });

  it('returns an explicit 503 when neither the shell nor the fallback is cached', async () => {
    const worker = loadWorker({ networkUp: false });
    const response = await worker.request('/', { mode: 'navigate' });

    expect(response!.status).toBe(503);
    const body = await response!.text();
    expect(body).toContain('cached application shell is not available');
    expect(body).toContain('local OPFS data was not changed');
  });

  it('serves precached static resources (including the SQLite worker and WASM) cache-first', async () => {
    const worker = loadWorker();
    await worker.install();
    worker.networkUp.value = false;
    worker.fetchMock.mockClear();

    for (const path of ['/assets/db.worker-abc.js', '/assets/sqlite3-abc.wasm', '/manifest.webmanifest']) {
      const response = await worker.request(path);
      expect(await response!.text()).toBe(`network:${path}`);
    }
    expect(worker.fetchMock).not.toHaveBeenCalled();
  });

  it('leaves mutations, unknown same-origin GETs, cross-origin requests and sw.js to the network', async () => {
    const worker = loadWorker();
    await worker.install();

    expect(await worker.request('/assets/main-abc.js', { method: 'POST' })).toBeNull();
    expect(await worker.request('/api/anything')).toBeNull();
    expect(await worker.request('https://example.com/assets/main-abc.js')).toBeNull();
    expect(await worker.request('/sw.js')).toBeNull();
    expect(await worker.request('/sw.js', { mode: 'navigate' })).toBeNull();
  });
});
