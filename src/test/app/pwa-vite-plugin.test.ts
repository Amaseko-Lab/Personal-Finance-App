import { describe, expect, it } from 'vitest';
import { meridianPwaPlugin } from '../../pwa/vite-plugin';

type Emitted = { readonly type: string; readonly fileName: string; readonly source: string };

function bundle(mainCode: string, html: string): Record<string, unknown> {
  return {
    'index.html': { type: 'asset', fileName: 'index.html', source: html },
    'assets/main-abc.js': { type: 'chunk', fileName: 'assets/main-abc.js', code: mainCode },
    'assets/db.worker-abc.js': { type: 'chunk', fileName: 'assets/db.worker-abc.js', code: 'worker' },
    'assets/sqlite3-abc.wasm': { type: 'asset', fileName: 'assets/sqlite3-abc.wasm', source: new Uint8Array([0, 97, 115, 109]) },
    'assets/main-abc.css': { type: 'asset', fileName: 'assets/main-abc.css', source: 'body{}' },
  };
}

function generate(mainCode: string, html = '<html></html>'): { readonly cacheName: string; readonly urls: readonly string[]; readonly source: string } {
  const emitted: Emitted[] = [];
  const plugin = meridianPwaPlugin();
  const generateBundle = plugin.generateBundle as (
    this: { emitFile(file: Emitted): void },
    options: unknown,
    output: Record<string, unknown>,
  ) => void;
  generateBundle.call({ emitFile: (file) => emitted.push(file) }, {}, bundle(mainCode, html));

  expect(emitted).toHaveLength(1);
  const sw = emitted[0]!;
  expect(sw.fileName).toBe('sw.js');
  const cacheName = /const CACHE_NAME = '([^']+)';/.exec(sw.source)?.[1];
  const urls = /const PRECACHE_URLS = (\[[^\n]*\]);/.exec(sw.source)?.[1];
  if (cacheName === undefined || urls === undefined) throw new Error('sw.js placeholders missing');
  return { cacheName, urls: JSON.parse(urls) as string[], source: sw.source };
}

describe('meridianPwaPlugin', () => {
  it('is build-only, so development never serves a stale service worker', () => {
    expect(meridianPwaPlugin().apply).toBe('build');
  });

  it('precaches every emitted output plus the static shell resources, exactly once', () => {
    const { urls, source } = generate('main');

    expect(urls).toEqual([
      '/assets/db.worker-abc.js',
      '/assets/main-abc.css',
      '/assets/main-abc.js',
      '/assets/sqlite3-abc.wasm',
      '/fonts/OFL-inter.txt',
      '/fonts/OFL-plus-jakarta-sans.txt',
      '/fonts/inter-latin-ext.woff2',
      '/fonts/inter-latin.woff2',
      '/fonts/plus-jakarta-sans-latin-ext.woff2',
      '/fonts/plus-jakarta-sans-latin.woff2',
      '/icons/apple-touch-icon.png',
      '/icons/favicon-32.png',
      '/icons/favicon.svg',
      '/icons/icon-192.png',
      '/icons/icon-512.png',
      '/icons/icon-maskable-512.png',
      '/index.html',
      '/manifest.webmanifest',
      '/offline.css',
      '/offline.html',
      '/src/spike/harness.html',
    ]);
    expect(urls).not.toContain('/sw.js');
    expect(source).not.toContain('__MERIDIAN_');
  });

  it('derives a new versioned cache name whenever build content changes', () => {
    const first = generate('main');
    const same = generate('main');
    const changed = generate('main changed');

    expect(first.cacheName).toMatch(/^meridian-shell-[0-9a-f]{16}$/);
    expect(same.cacheName).toBe(first.cacheName);
    expect(changed.cacheName).not.toBe(first.cacheName);
  });

  it('versions the cache when only the emitted HTML policy changes', () => {
    const web = generate('main');
    const android = generate('main', `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'"></head></html>`);
    expect(android.cacheName).not.toBe(web.cacheName);
    expect(android.urls).toEqual(web.urls);
  });
});
