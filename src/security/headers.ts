/**
 * HTTP security headers (roadmap Stage 20) — the single source for both the
 * production host (`vercel.json`, kept identical by a unit test) and the
 * `vite preview` server that the E2E suite runs against, so every browser
 * test exercises the real policy. Android derives its bundled meta policy
 * from the same constant using contentSecurityPolicyForMeta().
 *
 * Content Security Policy, directive by directive:
 *   - scripts only from this origin, plus `wasm-unsafe-eval` to compile the
 *     SQLite WebAssembly module (no `unsafe-eval`, no inline scripts);
 *   - styles only from this origin (no `unsafe-inline`: React sets style
 *     props through the CSSOM, and the offline page links `offline.css`);
 *   - workers (database, service worker) only from this origin;
 *   - network: this origin, plus `api.anthropic.com` and `openrouter.ai` for
 *     the optional, consent-gated AI providers (assistant and receipt
 *     scanning, with the person's own key), `api.twelvedata.com` for the optional
 *     daily closing-price fetch (holding symbols and the person's own key,
 *     never amounts), and `www.googleapis.com` for the
 *     optional Google Drive sync (encrypted snapshots only; nothing else can
 *     be contacted). Google sign-in is a top-level navigation, not a request;
 *   - camera only for this origin, used solely when the person chooses
 *     "Scan QR code" while adding a device to sync;
 *   - no plugins, no framing, no foreign form targets or base URLs.
 */

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://api.anthropic.com https://openrouter.ai https://api.twelvedata.com https://www.googleapis.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Meta CSP ignores these directives (https://www.w3.org/TR/CSP3/#meta-element). */
export function contentSecurityPolicyForMeta(policy = CONTENT_SECURITY_POLICY): string {
  return policy.split(';').map((directive) => directive.trim())
    .filter((directive) => !/^(frame-ancestors|report-uri|sandbox)(?:\s|$)/i.test(directive))
    .join('; ');
}

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
};
