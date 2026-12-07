import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

type BuildOutput =
  | { readonly type: 'chunk'; readonly fileName: string; readonly code: string }
  | { readonly type: 'asset'; readonly fileName: string; readonly source: string | Uint8Array };

const STATIC_URLS = [
  '/index.html',
  '/src/spike/harness.html',
  '/manifest.webmanifest',
  '/offline.html',
  '/offline.css',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32.png',
  '/icons/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  // Self-hosted fonts and their licences (public/fonts): precached so the type
  // is identical offline. The e2e suite requires every dist file in the list.
  '/fonts/OFL-inter.txt',
  '/fonts/OFL-plus-jakarta-sans.txt',
  '/fonts/inter-latin-ext.woff2',
  '/fonts/inter-latin.woff2',
  '/fonts/plus-jakarta-sans-latin-ext.woff2',
  '/fonts/plus-jakarta-sans-latin.woff2',
] as const;

/**
 * Emit a versioned, narrow service worker without taking a runtime PWA
 * dependency. The output list is built from Vite's actual bundle, which keeps
 * worker/WASM assets in the same install transaction as the application shell.
 */
export function meridianPwaPlugin(): Plugin {
  return {
    name: 'meridian-pwa',
    apply: 'build',
    // Vite emits transformed HTML in its own generateBundle hook. Run after
    // that hook so the cache fingerprint includes the bundled Android CSP.
    enforce: 'post',
    generateBundle(_options: unknown, bundle: Record<string, unknown>) {
      const root = process.cwd();
      const outputs = Object.values(bundle).filter(isBuildOutput);
      const outputUrls = outputs.map((output) => `/${output.fileName}`);
      const precacheUrls = [...new Set([...STATIC_URLS, ...outputUrls])].sort();
      const fingerprints = [
        ...outputs.map((output) => `${output.fileName}:${contentHash(output)}`),
        ...STATIC_URLS.map((url) => `${url}:${staticAssetHash(root, url)}`),
      ].sort();
      const buildId = createHash('sha256').update(fingerprints.join('\n')).digest('hex').slice(0, 16);
      const cacheName = `meridian-shell-${buildId}`;
      const template = readFileSync(resolve(root, 'src/pwa/service-worker.template.js'), 'utf8');
      const source = template
        .replace('__MERIDIAN_CACHE_NAME__', cacheName)
        .replace('__MERIDIAN_PRECACHE_URLS__', JSON.stringify(precacheUrls));

      if (source.includes('__MERIDIAN_')) {
        throw new Error('Meridian PWA service-worker placeholders were not fully replaced.');
      }

      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

function contentHash(output: BuildOutput): string {
  const hash = createHash('sha256');
  hash.update(output.type === 'chunk' ? output.code : output.source);
  return hash.digest('hex');
}

function isBuildOutput(output: unknown): output is BuildOutput {
  if (typeof output !== 'object' || output === null) return false;
  const candidate = output as { readonly type?: unknown; readonly fileName?: unknown };
  if (typeof candidate.fileName !== 'string') return false;
  if (candidate.type === 'chunk') {
    return typeof (output as { readonly code?: unknown }).code === 'string';
  }
  if (candidate.type === 'asset') {
    const source = (output as { readonly source?: unknown }).source;
    return typeof source === 'string' || source instanceof Uint8Array;
  }
  return false;
}

function staticAssetHash(root: string, url: string): string {
  const relative = url === '/index.html'
    ? 'index.html'
    : url === '/src/spike/harness.html'
      ? 'src/spike/harness.html'
      : `public${url}`;
  return createHash('sha256')
    .update(readFileSync(resolve(root, relative)))
    .digest('hex');
}
