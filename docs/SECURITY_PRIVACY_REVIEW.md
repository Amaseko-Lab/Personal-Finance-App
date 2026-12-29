# Security & Privacy Review (roadmap Stage 20)

Scope: the production build of Meridian as of roadmap Stage 20 (schema v9,
backup format 5). Method: code and configuration review, plus the automated
checks named below, which run in the E2E suite against the production build
served with the production headers.

## 1. What is protected

| Asset | Where it lives | Leaves the device? |
|---|---|---|
| Ledger, budgets, goals, holdings, plans | SQLite-WASM database in the browser's origin-private file system (OPFS) | Never, except in a backup file the person exports, or as the assistant's aggregate data slice when they opt in (§4) |
| Backup files | Wherever the person saves them (plain JSON) | Only as the person moves them |
| AI provider keys (optional, Anthropic or OpenRouter), used by receipt scanning, category suggestions and the assistant | `sessionStorage` by default; `localStorage`, unencrypted, only when the person ticks "Remember on this device". One entry in Settings → AI providers serves both features; the assistant has no key entry of its own. Never in the database, backups, sync or logs | Only to the provider it belongs to, as the request credential |
| Receipt photo or PDF being scanned | Memory, while the scan dialog is open; never stored. Photos are re-encoded on the device first, which drops EXIF metadata including location. PDFs are sent as chosen (contents and metadata are not removed) under the fixed file name `receipt.pdf`; the real file name is never sent. The consent text says so | Only after per-session consent naming the provider and model, to `api.anthropic.com` or `openrouter.ai` (which passes it to the model's company) |
| Transaction descriptions for category suggestions | The ledger; only the slice below leaves the device | Only when the person asks for suggestions and ticks this feature's own per-session consent naming the provider and model: each chosen row's description (memo) and whether it is money in or out, plus the active category names, numbered 1..n. No amounts, dates, balances, account names, notes or ids. The dialog previews exactly what is sent. Same two hosts as receipts; no new destination |
| Twelve Data key (optional, for automatic daily closing prices of holdings that have a symbol) | `sessionStorage` by default; `localStorage`, unencrypted, only when the person ticks "Remember on this device" (`meridian.prices.*`). Never in the database, backups, sync or logs. Sent as an `Authorization: apikey` header, never in the URL | Only to `api.twelvedata.com`, together with the holding symbols (e.g. `ANT`) being priced. Never amounts, quantities, names, accounts or cost basis. Fetched at most once a day on opening Investments, or when the person presses Refresh. Returned prices are saved only for dates with no price yet, so manual prices always win |
| Preferences (theme, CSV column mappings, AI provider and model choice, whether the assistant uses AI or the built-in answers) | `localStorage` | Never |
| When a backup was last downloaded on this device (`meridian.backup.lastDownloadedAt.v1`): one ISO timestamp, never the file, its name or any ledger data. Drives the Settings status row and the 30-day reminder | `localStorage` | Never |
| Captured bank alerts waiting for review (Android app only) | Plain JSON in the app-private native SharedPreferences (`meridian_capture`, key `alerts`): title and text (merchant, amount, card last four), package and time, up to 500 alerts, until the person saves or dismisses them. Not encrypted (S-08, accepted 2026-10-25, see §7). Excluded from backup and device transfer | Never |
| Purchase-reminder on/off switch (Android app only) | One boolean in the app-private native SharedPreferences (`meridian_capture`), not in the database, backups or sync | Never |
| In-progress import batch ids (recovery) | `sessionStorage` / `localStorage` | Never |
| Application files | Service worker cache (app shell only) | n/a, no financial data is cached |

There is no server, no account system, no analytics and no telemetry. Sync is
optional and encrypted on the device ([decision](security/SYNC_DECISION.md)).

### Google Drive sync in the Android app (2026-10-12, issue #61)

Android authorizes through the in-app Capacitor `GoogleAuthorization` plugin
and Google Play services `AuthorizationClient`, outside the WebView, with
exactly `drive.appdata`, `openid` and `email`. Package/signing-certificate
registration replaces the web client ID on Android; see
[Android setup and verification](ANDROID_APP.md#google-drive-sync-on-android).
No npm dependency, server auth code, backend or new application network host
is added; the approved Gradle dependency is `play-services-auth:22.0.0`.

Native tokens enter the existing device-only `meridian-sync` IndexedDB state,
outside the financial SQLite database. They are excluded from ledger backups
and encrypted snapshots. Plugin exceptions are reduced to plain-language
errors, and Capacitor bridge logging is disabled so debug responses cannot
print access tokens. Tokens are renewed silently before expiry through the
same grant; renewal never opens consent UI. Sign out/Turn off sync remove local
tokens and attempt revocation for the connected account; failure or a missing
account email is reported, with manual removal via Google account permissions.
Revocation may require other clients in the same project to sign in again.
Sync encryption, conflict decisions and restore rules are unchanged.

Silent renewal is pinned to the account email verified by Google's userinfo
endpoint. A failed lookup clears the previous native account identity and
requires explicit sign-in when renewal is due, so another account is never
guessed. Sign-out invalidates pending sign-in immediately, before queued
engine work finishes, to prevent a late response from reconnecting the device.

The bundled Android app now receives a build-time meta CSP derived from the
same header constant (issue #79); it is **not verified on a device or emulator**.
Native authorization is outside that policy. Google Play services manages
native Google traffic; the app's Drive and userinfo requests remain on
`www.googleapis.com`.
TypeScript tests mock the native boundary. Real-phone authorization and
phone-to-desktop sync still require owner verification after Cloud Console
setup; this is not a live-service or independent cryptographic audit.

### Google sign-out on the web is local only (2026-10-17, S-04, accepted)

On the web, **Sign out of Google** and **Turn off sync** delete the access token
and sign-in state from this device (the `meridian-sync` IndexedDB) but do not
call Google to revoke anything. The owner chose on 2026-10-17 to accept this and
say so, rather than add `https://oauth2.googleapis.com` to `connect-src`
([sweep finding S-04](archive/audits/SECURITY_SWEEP_2026-10-14.md)). Reasons:

- The web flow gets an implicit-flow access token that lasts about an hour. It
  covers `drive.appdata` (Meridian's hidden Drive folder) plus `openid email`;
  there is no refresh token on the web.
- A token that leaked before sign-out could, for that hour, list, read,
  overwrite or delete Meridian's files in the hidden folder. It cannot read the
  ledger: the files are encrypted under the vault key, which Google never sees
  and which Sign out keeps only on this device. The exposure is the cloud copy
  being deleted or replaced, which sync already repairs or flags (see
  [SYNC_DECISION.md](security/SYNC_DECISION.md), accepted risks).
- Revoking would need a new network destination in the CSP, `vercel.json` and
  this review, an owner decision under `AGENTS.md`, to shorten at most an hour.
- After signing out, Meridian stays in the person's Google Account list of apps
  with access until they remove it there. That entry lets only Meridian's own
  registered address ask Google for a new token without a prompt; no other site
  can use it.

**What a person can do:** open their Google Account's third-party access page
([myaccount.google.com/permissions](https://myaccount.google.com/permissions)),
choose Meridian and remove access. Settings → Sync says so on the web build, next
to **Sign out of Google** and in the **Turn off sync** confirmation. The Android
app is different: it asks Google to revoke through Play services (section above),
and says to use the same page if that fails.

Revisit if the CSP is widened for another reason, if the web build ever gets a
long-lived grant or refresh token, or if the sync threat model (T1) changes.

## 2. Network boundary

The Content Security Policy (`src/security/headers.ts`, served by
`vercel.json` in production and by `vite preview` in every E2E run) allows
connections only to the app's own origin, the optional AI providers
(`https://api.anthropic.com`, `https://openrouter.ai`), the optional price
source (`https://api.twelvedata.com`) and the optional Drive
sync (`https://www.googleapis.com`):

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self';
img-src 'self' data: blob:; font-src 'self';
connect-src 'self' https://api.anthropic.com https://openrouter.ai https://api.twelvedata.com https://www.googleapis.com;
worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self';
form-action 'self'; frame-ancestors 'none'
```

For Android, `npm run android:sync` uses `vite build --mode android`. The
build-only plugin prepends the meta policy before scripts and links in the
emitted HTML, removing only the directives ignored by meta delivery
(`frame-ancestors`, `report-uri`, `sandbox`; currently only the first is
present). Normal web/e2e HTML is unchanged. No host or script permission is
added. The generated service worker fingerprints the transformed HTML.
See [the Android policy review](ANDROID_APP.md#bundled-content-security-policy-issue-79)
for the `https://localhost`, worker/WASM, styles and native bridge analysis.
Android boot, ledger opening and CSP console checks are **not verified on a
device or emulator**. This policy cannot govern native SDK traffic or
Capacitor's bootstrap before the meta tag.

Also served: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
a restrictive `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`
and `X-Frame-Options: DENY`.

Verified by:
- `e2e/hardening.spec.ts`: the headers are present, and every page loads
  under the CSP with **no console errors, page errors or CSP violations**
  (SQLite WASM, both workers and the service worker included);
- `e2e/assistant.spec.ts`: the built-in assistant makes **no request** to
  anthropic.com or openrouter.ai, and an AI answer is sent only after the
  assistant's own consent (against a simulated OpenRouter, with no console
  errors or CSP violations);
- `src/test/security/headers.test.ts`: `vercel.json` and the module stay
  identical; the CSP never gains `unsafe-eval` or extra hosts; the Android
  policy removes only meta-ignored directives;
- `src/test/security/android-csp.test.ts`: real Vite fixture builds check one
  Android meta tag before scripts/links and byte-identical web/e2e HTML;
- `src/test/app/pwa-vite-plugin.test.ts`: changing emitted HTML changes the
  service worker cache version while retaining the same precache URLs.

## 3. Injection and untrusted input

- **No HTML injection surface.** No `dangerouslySetInnerHTML`, `innerHTML`,
  `eval` or `new Function` in application code (checked by search). All text,
  including imported payees and memos and model output, is rendered as React
  text. Inline scripts are also blocked by the CSP.
- **Imported files** (CSV, OFX/QFX, QIF) are parsed as data, validated row by
  row, previewed, and committed only on confirmation in one database
  transaction; an import can be undone.
- **Backups** are fully validated (format, schema version, every record,
  referential integrity) before a single transactional replace; a failed
  restore leaves the database unchanged.
- **Size limits** (new in Stage 20): statement and CSV files over 10 MB and
  backups over 100 MB are refused before being read, with advice, so a wrong
  file cannot freeze the tab (`src/import/limits.ts`).
- **URL test switches.** The browser tests use `?seed=…` corpora and the
  developer page `/src/spike/harness.html`, which both replace the whole
  database. Before the 1.0 release-candidate verification, a crafted link
  could therefore erase a person's data on any host. They now run only on a
  loopback host (`localhost`, `127.0.0.1`, `[::1]`); anywhere else they do
  nothing (`src/app/store/seed-hosts.ts`, `src/test/security/seed-gate.test.ts`,
  [`roadmap/RC1_VERIFICATION_REPORT.md`](archive/release-1.0/RC1_VERIFICATION_REPORT.md)).
  `?forceBootFailure=1` only shows the database-failure screen, and the only
  way to replace data otherwise is restore, behind a typed confirmation.
- **SQL** values are always bound parameters. The only string interpolation
  in queries is constant column lists, fixed `WHERE` fragments and `?`
  placeholder lists (reviewed in `src/store` and `src/persistence`).
  Schema-level CHECK constraints, foreign keys and triggers back up the domain
  validation.

## 4. The assistant

- The default assistant is deterministic and on-device.
- An AI provider is used only when the person has set one up in Settings → AI
  providers (provider, model and their own key), chooses "AI provider" on the
  Assistant page **and** ticks the assistant's own consent for the session. The
  page shows exactly what will be sent before anything is sent.
- The consent names the provider and model that are actually chosen, and who
  receives the data (`AI_PROVIDERS[...].recipients`): for OpenRouter that is
  OpenRouter and the company that runs the model ("Two companies see it"). It
  is kept per provider, model and feature in `sessionStorage`: agreeing to
  scan receipts does not agree to send the assistant's data summary, a
  different model or provider asks again, and forgetting a key withdraws it.
- The data slice is monthly aggregates plus, since the owner's decision of
  2026-12-29, the month's top shops and up to 20 of its largest spends, each
  with its date, description, amount and category. A description can name a
  person (a PayNow payee, for example). No account or institution names,
  notes, transaction ids or other transactions are sent
  (`src/test/app/assistant-cloud.test.ts` and
  `src/test/app/assistant-month-detail.test.ts` assert the exclusions). It also
  includes the names the person typed for categories, goals and the plan, which
  can say something personal; the consent text says so, and the preview shows
  them.
- The key is whatever Settings → AI providers holds: `sessionStorage`, or
  `localStorage` (unencrypted) only if the person ticked "Remember on this
  device". Never the database, backups, sync or logs; the assistant's own
  preference entry holds no key or consent. It is forgotten in Settings. Any
  script running in the origin could read it. The CSP's lack of inline or
  foreign scripts is the mitigation, and `connect-src` limits where it could
  be sent.
- An earlier version kept its own Anthropic key and consent in `sessionStorage`
  (`meridian.assistant.session.v1`) and its provider and model in
  `localStorage` (`meridian.assistant.settings.v1`). On the first visit to the
  Assistant after the change, the key moves into the shared settings (for the
  session only, as before), the model maps to the same tier, and both old
  entries are removed even if unreadable. The old consent is not carried over.
  The migration never overrides a key or model already set in Settings, and
  never switches someone who chose Claude to another company
  (`src/test/app/assistant-preferences.test.ts`).
- The request goes directly from the browser to `api.anthropic.com` (official
  SDK, loaded only when used) or `openrouter.ai` (`fetch`), both already in the
  CSP. No new network destination was added for the assistant moving onto the
  shared providers.
- Model output is displayed as labelled prose and never becomes a figure or a
  write (`docs/archive/release-1.0/STAGE18_ASSISTANT_REPORT.md`).

## 5. Data at rest and recovery

- The database is not encrypted by Meridian. Its protection is the browser
  profile and the operating system account, like other local browser data.
  **Backups are plain JSON** and should be stored like any financial
  document.
- Durability: the app asks for persistent storage only on request, reports the
  storage status and runs `PRAGMA integrity_check` on demand
  (Settings → Data).
- Recovery: validated restore, and a migration chain proved from every schema
  version 1–7 to 8 with data, integrity, foreign-key checks and a backup round
  trip (`src/test/persistence/migration-chain.test.ts`). A database newer than
  the build is refused rather than downgraded.

## 6. Supply chain

- Runtime dependencies: `react`, `react-dom`, `react-router`, `lucide-react`,
  `@sqlite.org/sqlite-wasm`, and `@anthropic-ai/sdk` (loaded only when Claude
  is used).
- `@capacitor/core` is the bridge between the web code and the Android app's
  native plugins (Google sign-in, notification capture). It has no network
  access of its own.
- `uqr` draws the QR code for the sync recovery code, in the browser, from the
  text it is given. It has no network access of its own.
- Headless UI primitives (design round 3, approved 2026-10-18; wrapped in
  `src/components/ui/` in batch 2b), pinned exactly: `@radix-ui/react-popover`
  1.3.1, `@radix-ui/react-dropdown-menu` 2.2.1, `@radix-ui/react-select` 2.4.1,
  `@radix-ui/react-tooltip` 1.4.1 and `vaul` 1.1.2. None makes a network
  request. Three parts of them add a `<style>` element at runtime, which
  `style-src 'self'` blocks; the CSP is **not** widened. Instead the build-time
  `inlineStyleGuardPlugin` (`src/security/inline-style-guard.ts`) aliases
  `react-style-singleton` (Radix's scroll lock) to a version that applies the
  same CSS as a constructable stylesheet (CSSOM, which the CSP allows like
  React `style` props), removes vaul's CSS insert (its rules live in
  `Drawer.css`) and Radix Select's scrollbar `<style>`. The build fails if a
  package upgrade changes the patched code or a chunk still contains one of
  them, and `e2e/primitives.spec.ts` opens each primitive under the CSP with
  no violations. The same plugin aliases `aria-hidden` so content Radix hides
  behind a modal surface is also `inert`.
- `npm audit` reported 0 vulnerabilities when dependencies were last installed
  (Stage 20).
- No third-party scripts, CDNs or trackers are loaded. Fonts are self-hosted
  (design round 3, 2026-10-18; Sora dropped in round 4): Plus Jakarta Sans, as woff2 files under
  `public/fonts/` with its SIL OFL 1.1 licence text, served from this
  origin (`font-src 'self'`) and precached by the service worker. They are
  assets, not npm dependencies, and need no CSP change; the design board's
  Google Fonts link is not used.

## 7. Residual risks and recommendations

| Risk | Current state | Recommendation |
|---|---|---|
| Backups are unencrypted | Documented; the person controls the file | Optional passphrase-encrypted backups (WebCrypto AES-GCM) |
| Android capture queue stored as plain JSON (S-08) | Accepted 2026-10-25: app-private and excluded from backup; readable only with root, a forensic extraction, or `adb run-as` on the debuggable build, which also reads the unencrypted ledger, Drive token and vault key beside it | Revisit with any decision to protect on-device data; the Keystore design is in issue #84 |
| Database unencrypted at rest | Relies on the OS and browser profile | Revisit if multi-user devices become a target |
| Web sign-out does not revoke the Google token or grant (S-04) | Accepted 2026-10-17: the token lasts about an hour and covers only the hidden app folder; Settings says sign-out is local on the web and where to remove access | Revisit if the CSP is widened for another reason or the web flow gains a long-lived grant |
| API key readable by same-origin script | Session-only; CSP blocks injected scripts | Consider a local proxy mode for keys |
| Android bundled meta CSP | Generated from the shared header policy; not verified on a device or emulator; native SDK traffic/bootstrap is outside its scope | Check boot, ledger opening and CSP console violations on Android |
| ~~`style-src 'unsafe-inline'`~~ | Dropped (2026-10-08): the offline page and persistence harness link stylesheets; React style props use the CSSOM, which CSP allows | Keep the E2E hardening check, which fails on any CSP violation |
| Browser storage eviction | Persistent-storage request and backups | Remind people to back up periodically |
| Test seeds and the persistence harness ship in the build | Inert off loopback; someone using real data on a local server could still be wiped by a `localhost` seed link | Exclude them from production builds at build time |
