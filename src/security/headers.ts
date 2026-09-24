/**
 * HTTP security headers (roadmap Stage 20) — the single source for both the
 * production host (`vercel.json`, kept identical by a unit test) and the
 * `vite preview` server that the E2E suite runs against, so every browser
 * test exercises the real policy.
 *
 * Content Security Policy, directive by directive:
 *   - scripts only from this origin, plus `wasm-unsafe-eval` to compile the
 *     SQLite WebAssembly module (no `unsafe-eval`, no inline scripts);
 *   - styles from this origin and inline (React style attributes, the static
 *     offline page's `<style>`);
 *   - workers (database, service worker) only from this origin;
 *   - network: this origin, plus `api.anthropic.com` for the optional,
 *     consent-gated assistant provider (nothing else can be contacted);
 *   - no plugins, no framing, no foreign form targets or base URLs.
 */

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://api.anthropic.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};
