# Phase 0 browser capability evidence

Research only; no app imports, production dependencies, application database,
authentication or transport. [Design gates](../../security/SECURE_SYNC_PHASE0_DESIGN.md)
remain controlling. Reproduce: `node docs/research/secure-sync-phase0/capabilities.cjs`
using the already installed Playwright dependency/browser. No installation was
performed. Source: [probe](capabilities.cjs); [raw results](capabilities.results.json).
The probe launches its own loopback HTTP server, synthetic-only disposable
persistent Chromium profile and origin, then closes server/browser and removes
only the checked generated temporary profile directory.

## Supported-target proposal and measured boundary

Owner target (2026-10-03): **desktop Chrome PWA and Android Chrome PWA**.
Proposed qualification matrix: installed Chrome desktop PWA on owner's Windows
and installed Android Chrome PWA on owner's actual Android device, normal profiles,
HTTPS deployment origin, foreground operation and explicit foreground retry.
Qualify the release Chrome version and previous major before naming a minimum;
OS versions/device memory floor, Chrome version floor, existing deployment-origin
continuity and mobile KDF budgets remain G2 decisions/evidence. No Safari/Edge
support commitment follows. Core app capability is not a sync-platform certificate.

| Environment | OPFS / key persistence | Lifecycle / recovery | Status |
|---|---|---|---|
| Windows loopback headless Chromium 151.0.7922.34, synthetic persistent profile | Actually measured below | Graceful browser process restart only | Preliminary capability evidence, not installed Chrome/PWA certification |
| Owner's installed Windows desktop Chrome PWA, normal profile, actual HTTPS/CSP | Must run controlled synthetic equivalent with worker and production-like SQLite SAH lifecycle | PWA close/reopen, reboot, update, low disk/quota, multi-tab/single DB owner, site-data clearing | Unmeasured; G2 blocked |
| Owner's installed Android Chrome PWA, actual Android hardware, HTTPS/CSP | Must measure OPFS, IDB CryptoKey, target primitives/KDF memory/latency | Background/screen lock/process kill/reboot, PWA shell update, offline foreground reconnect, eviction/storage pressure | Unmeasured; no real Android evidence in this run; G2 blocked |

## Actual observations

Timestamp: 2026-10-03T12:48:18.454Z (20:48:18 Asia/Singapore).
Host `win32`; user agent identifies HeadlessChrome/151.0.7922.34.
Secure context true, cross-origin isolation false, document visibility visible.

- OPFS sentinel write/read succeeded. Dedicated worker SyncAccessHandle
  write/flush/close succeeded. **Not** a SQLite-WASM SAH-pool integration test.
- AES-GCM key generation and synthetic encrypt/decrypt succeeded; altered AAD
  rejected. ECDSA P-256 and Ed25519 sign/verify succeeded. ECDH P-256 and X25519
  **generation only**, no key agreement/interoperability claim. HKDF and PBKDF2
  derivation and SHA-256 digest succeeded. PBKDF2 1,000 iterations is a synthetic
  API probe, **not a security profile or benchmark**. Argon2id not measured.
- A non-exportable AES CryptoKey stored by IndexedDB structured clone remained
  non-exportable, usable and present after page reload and graceful browser
  close/relaunch using the same isolated profile and origin. No file-format
  representation of the key was invented, no OS/hardware-backed claim.
- Same-origin code decrypted with that key. Non-exportability is not protection
  from malicious origin code using an unlocked key.
- `persisted()` false, `persist()` returned false; reported quota 10 GiB and usage
  zero initially. These are this synthetic profile's observations, not owner's
  real quota, permanent disk reservation or promise of no eviction.
- Explicit Chrome site-data clear via CDP removed the OPFS sentinel and IDB key.
  **This was not natural browser eviction**. It demonstrates one concrete loss
  path; independent kit+ciphertext copies remain necessary.

This probe records results rather than pretending to certify a suite. It collects
no real financial data or retained usable production keys. Reload/restart success
is not crash/power-loss atomicity, secure key storage, durable flush certification,
background operation or encrypted restore verification.

## Remaining experiments and their oracles

1. Install-mode and exact-origin controls: repeat same synthetic key/OPFS tests
   under target HTTPS/CSP/worker path; verify PWA/browser share expected origin,
   site-data policy and one DB owner. Origin change is migration, not sync recovery.
2. Android process kill, screen lock, memory/storage pressure: acknowledged
   durable intent survives or failure is explicit; foreground reopening drains
   pending operations idempotently. Do not require service-worker timers/network
   while suspended. Real-device tests, not mobile viewport emulation.
3. Abrupt interruption at each future write/seal/apply boundary: reopened facts,
   journal/frontier, burned sealing reservations and switch markers agree exactly.
   Requires future persistence-owned adapter and actual OPFS/WASM tests.
4. KDF/crypto interoperability: approved candidate vectors, target Android peak
   memory/time, hostile work parameters and cancellation fencing. Newer primitives
   generated locally do not establish a supported browser floor. PRF/passkey
   support is optional research; it cannot be a required unlock path yet.
5. Browser clearing/eviction/reinstall/profile loss: retained independent kit and
   ciphertext recover promised checkpoint/epoch coverage. Natural eviction and OS
   storage-pressure mechanisms must be recorded separately from manual clearing.

[Storage Standard](https://storage.spec.whatwg.org/) distinguishes storage
persistence and best-effort eviction; it does not promise survival of explicit
user clearing. [Chrome lifecycle guidance](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
describes suspension/discard limits; design foreground retry and durable state,
not reliable background sync. [SQLite persistence guidance](https://sqlite.org/wasm/doc/trunk/persistence.md)
requires attention to VFS/worker ownership; native OPFS API success does not prove
that integration. Source [capability.ts](../../../src/store/capability.ts) and
[db.worker.js](../../../src/persistence/browser/db.worker.js) already distinguish
these boundaries. No production support claim or Phase 0 exit from this probe.
