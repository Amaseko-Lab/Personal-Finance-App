import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { androidCspPlugin } from '../../security/android-csp-plugin';
import { contentSecurityPolicyForMeta } from '../../security/headers';
import { meridianPwaPlugin } from '../../pwa/vite-plugin';

const root = mkdtempSync(join(tmpdir(), 'meridian-android-csp-'));
writeFileSync(join(root, 'index.html'), '<!doctype html><html><head><meta charset="UTF-8"><link rel="icon" href="data:,"></head><body><script type="module" src="/main.js"></script></body></html>');
writeFileSync(join(root, 'main.js'), 'console.log("app");');
afterAll(() => rmSync(root, { recursive: true, force: true }));

async function artifactsForMode(mode: string, withPolicy = true): Promise<{ html: string; sw: string }> {
  const result = await build({
    configFile: false, root, mode, logLevel: 'silent',
    plugins: [...(withPolicy ? [androidCspPlugin(mode)] : []), meridianPwaPlugin()],
    build: { write: false },
  });
  if (Array.isArray(result) || !('output' in result)) throw new Error('Expected one build output');
  const html = result.output.find((output) => output.type === 'asset' && output.fileName === 'index.html');
  if (html?.type !== 'asset' || typeof html.source !== 'string') throw new Error('Missing built HTML');
  const sw = result.output.find((output) => output.type === 'asset' && output.fileName === 'sw.js');
  if (sw?.type !== 'asset' || typeof sw.source !== 'string') throw new Error('Missing service worker');
  return { html: html.source, sw: sw.source };
}

async function htmlForMode(mode: string, withPolicy = true): Promise<string> {
  return (await artifactsForMode(mode, withPolicy)).html;
}

describe('Android build meta CSP', () => {
  it('adds exactly one policy as the first head element before scripts and links', async () => {
    const html = await htmlForMode('android');
    expect(html.match(/http-equiv="Content-Security-Policy"/g)).toHaveLength(1);
    expect(html).toMatch(/<head>\s*<meta http-equiv="Content-Security-Policy"/);
    // Vite escapes attribute quotes; the browser decodes them before parsing CSP.
    const policy = /content="([^"]+)"/.exec(html)?.[1]?.replaceAll('&#39;', "'");
    expect(policy).toBe(contentSecurityPolicyForMeta());
    expect(html.indexOf('http-equiv="Content-Security-Policy"')).toBeLessThan(html.indexOf('<script'));
    expect(html.indexOf('http-equiv="Content-Security-Policy"')).toBeLessThan(html.indexOf('<link'));
  });

  it.each(['production', 'e2e'])('leaves %s HTML byte-for-byte unchanged', async (mode) => {
    const before = await htmlForMode(mode, false);
    const after = await htmlForMode(mode);
    expect(after).not.toContain('Content-Security-Policy');
    expect(after).toBe(before);
  });

  it('fingerprints the final meta policy in the generated service worker cache version', async () => {
    const before = await artifactsForMode('android', false);
    const after = await artifactsForMode('android');
    expect(/const CACHE_NAME = '[^']+'/.exec(after.sw)?.[0])
      .not.toBe(/const CACHE_NAME = '[^']+'/.exec(before.sw)?.[0]);
    expect(after.sw).toContain('/index.html');
    expect(after.sw).not.toContain('__MERIDIAN_');
    expect(/const PRECACHE_URLS = [^\n]+/.exec(after.sw)?.[0])
      .toBe(/const PRECACHE_URLS = [^\n]+/.exec(before.sw)?.[0]);
  });
});
