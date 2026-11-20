import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS, contentSecurityPolicyForMeta } from '../../security/headers';

interface VercelConfig {
  readonly headers: readonly { readonly source: string; readonly headers: readonly { readonly key: string; readonly value: string }[] }[];
  readonly rewrites: readonly { readonly source: string; readonly destination: string }[];
}

const vercel = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8')) as VercelConfig;

describe('security headers (roadmap Stage 20)', () => {
  it('the meta policy removes only frame-ancestors from the current header policy', () => {
    expect(contentSecurityPolicyForMeta()).toBe(
      CONTENT_SECURITY_POLICY.split('; ').filter((directive) => !directive.startsWith('frame-ancestors ')).join('; '),
    );
  });

  it('also removes report-uri and sandbox, which meta policies ignore', () => {
    expect(contentSecurityPolicyForMeta("default-src 'self'; report-uri /csp; sandbox; frame-ancestors 'none'; worker-src 'self'"))
      .toBe("default-src 'self'; worker-src 'self'");
  });

  it('production (vercel.json) serves exactly the headers the E2E suite runs under', () => {
    const all = vercel.headers.find((h) => h.source === '/(.*)');
    expect(Object.fromEntries(all!.headers.map((h) => [h.key, h.value]))).toEqual(SECURITY_HEADERS);
  });

  it('the CSP forbids inline and eval scripts and only reaches this origin, the opt-in assistant API and Google Drive', () => {
    const directives = new Map(CONTENT_SECURITY_POLICY.split('; ').map((d) => {
      const [name, ...values] = d.split(' ');
      return [name!, values] as const;
    }));
    expect(directives.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(directives.get('style-src')).toEqual(["'self'"]);
    expect(directives.get('connect-src')).toEqual(["'self'", 'https://api.anthropic.com', 'https://openrouter.ai', 'https://api.twelvedata.com', 'https://www.googleapis.com']);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('frame-ancestors')).toEqual(["'none'"]);
    expect(CONTENT_SECURITY_POLICY).not.toContain("'unsafe-eval'");
    expect(CONTENT_SECURITY_POLICY).not.toContain("'unsafe-inline'");
  });

  it('the service worker is revalidated and hashed assets are cached immutably', () => {
    const header = (source: string): string | undefined => vercel.headers.find((h) => h.source === source)?.headers.find((h) => h.key === 'Cache-Control')?.value;
    expect(header('/sw.js')).toBe('no-cache');
    expect(header('/assets/(.*)')).toContain('immutable');
  });

  it('deep links fall back to the app, but static files are never rewritten', () => {
    const pattern = new RegExp(`^${vercel.rewrites[0]!.source}$`);
    for (const path of ['/budget', '/plan', '/transactions', '/assistant']) expect(pattern.test(path)).toBe(true);
    for (const path of ['/assets/main-abc.js', '/icons/icon-192.svg', '/sw.js', '/manifest.webmanifest', '/offline.html']) expect(pattern.test(path)).toBe(false);
  });
});
