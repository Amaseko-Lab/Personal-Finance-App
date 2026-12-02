# Security sweep, 2026-10-14 (issue #64)

## Scope and method

Read-only review of `main` at `b0de4ed`. No code was changed, nothing was run
against the network, and `npm audit` was not run. Method: reading the files
named in the task with Read/Grep, after reading `AGENTS.md`,
`docs/SECURITY_PRIVACY_REVIEW.md`, `docs/security/SYNC_DECISION.md` and
`docs/ANDROID_APP.md`. Items those documents already accept are not re-reported
unless the code no longer matches them; where the code still matches, they are
listed under "Checked and fine / already documented".

Coverage: CSP and headers, every `fetch` in `src/`, AI key handling, sync
crypto and engine, Google sign-in, backup validation and restore, CSV export
and import report, receipt reading, rendering sinks, URL test switches, Android
manifest, plugins and listener, `package.json`.

Not covered: `src/import/csv.ts`, `ofx.ts`, `qif.ts` parsers line by line
(only the size gate was checked), `package-lock.json`, Android `CaptureNotifications.java`
and `CaptureNotificationText.java`, the QR scanner implementation.

Severity: P0 data leak or key exposure; P1 real exploitable weakness; P2
hardening; P3 note. **No P0 or P1 findings.**

## Findings

| ID | Sev | Area | Location | Summary |
|---|---|---|---|---|
| S-01 | P2 | Android | `NotificationCaptureListener.java:21-23` | Allowlist matches any package starting `com.dbs.` |
| S-02 | P2 | Privacy | `src/receipts/file.ts:55`, `src/ai/openrouter.ts:60` | PDF receipts go out unmodified, with their file name |
| S-03 | P2 | Android | `index.html` (no CSP), `docs/ANDROID_APP.md:112` | Bundled app has no CSP at all |
| S-04 | P3 | Sync | `src/sync/engine.ts:283-288`, `src/app/sync/SyncProvider.tsx:92` | Web sign-out does not revoke the Google grant. **Accepted and documented, 2026-10-17** |
| S-05 | P3 | Sync | `src/sync/google-auth.ts:150,222` | Token scope is checked for inclusion only |
| S-06 | P3 | Android | `res/xml/file_paths.xml:3`, `AndroidManifest.xml:40-48` | Unused FileProvider declares all external storage |
| S-07 | P3 | Sync | `src/sync/engine.ts:786-789` | Conflict copies carry unencrypted names and properties |
| S-08 | P3 | Android | `CaptureQueue.java:27,49` | Captured alert text stored as plain JSON in app prefs |

### S-01 (P2) Notification allowlist is a prefix match

`android/app/src/main/java/app/meridian/finance/NotificationCaptureListener.java:21-23`

```java
static boolean isAllowed(String packageName) {
    return WALLET_PACKAGE.equals(packageName) || packageName.startsWith("com.dbs.");
}
```

Scenario: Play package names are first come, first served, not tied to domain
ownership. Another installed app named `com.dbs.anything` that posts a
notification containing `SGD50.00` is accepted into the queue and shown as a
"Purchase to confirm". It still needs the person's review (so no silent ledger
write), but a spoofed alert can prompt a wrong entry and the notification count.
Fix: allowlist the exact DBS/POSB package names (`com.dbs.dbsmbanking`,
etc.), and mirror the change in `src/capture/alerts.ts` `sourceForPackage()`.

### S-02 (P2) PDF receipts are not minimised before sending

`src/receipts/file.ts:55`

```ts
return { kind: 'pdf', mediaType: 'application/pdf', base64: await blobToBase64(file), fileName: file.name };
```

`src/ai/openrouter.ts:60`

```ts
? { type: 'file', file: { filename: file.fileName, file_data: `data:application/pdf;base64,${file.base64}` } }
```

Scenario: photos are re-encoded (EXIF dropped), but a PDF is sent byte for byte:
author/creator metadata, embedded images and the original file name (for
example `Jane Tan NRIC receipt.pdf`) go to OpenRouter and onward to the model's
company. The review doc (section 1) describes only photos as stripped, so a
reader may assume PDFs are too. Whether the consent text names the file name is
unverified (the panel source was only searched for `filename`, no match).
Fix: send a fixed filename such as `receipt.pdf`; state in the consent text and
in section 1 that PDFs are sent as chosen.

### S-03 (P2) No CSP in the bundled Android app

`index.html` contains no `<meta http-equiv="Content-Security-Policy">` (search
of `index.html` found only the manifest link, icon link and the module script).
The CSP is delivered only by Vercel headers, so the Capacitor build has none.
`docs/ANDROID_APP.md:112` and `SECURITY_PRIVACY_REVIEW.md` section 1 already
record this as a known limitation; it is listed because the app holds the
Drive token and vault key and the plugin bridge is reachable from any script
that runs in the page. No injection sink was found (see below), so this is
defence in depth only. Fix: add a meta CSP equal to `CONTENT_SECURITY_POLICY`
minus `frame-ancestors` (which meta ignores), injected at build time so the unit
test that keeps `vercel.json` identical can cover it.

### S-04 (P3) Web sign-out leaves the Google grant and token alive

`src/sync/engine.ts:283-288`

```ts
const disconnect = this.auth?.signOut(this.state.googleEmail ?? null);
await this.update({}, ['token']);
```

`src/app/sync/SyncProvider.tsx:92`

```ts
...(usesNativeGoogleAuth() ? { auth: nativeGoogleAuth } : {}),
```

On the web `auth` is undefined, so sign-out and Turn off sync only delete the
local copy. The implicit-flow access token remains valid at Google until its
expiry (about an hour) and the app grant stays in the Google account. Android
does revoke. Impact is low (token is short lived, only `drive.appdata`).
Fix: call `https://oauth2.googleapis.com/revoke` for the token (needs a CSP
entry and doc update, so an owner decision) or document that web sign-out is
local only.

**Status: accepted and documented (owner lean, recorded 2026-10-17).** Web
sign-out stays local only; no network host or CSP change. Recorded in
[SECURITY_PRIVACY_REVIEW.md](../../SECURITY_PRIVACY_REVIEW.md#google-sign-out-on-the-web-is-local-only-2026-10-17-s-04-accepted)
(with the reasoning, what the person can do, and when to revisit),
[security/SYNC_SECURITY_REVIEW.md](../../security/SYNC_SECURITY_REVIEW.md) and
[security/SYNC_DECISION.md](../../security/SYNC_DECISION.md). Settings → Sync now says,
on the web build only, that sign-out is local and links to the Google Account
permissions page, next to Sign out of Google and in the Turn off sync
confirmation (`GoogleAccessNote` in `src/app/sync/SyncPanel.tsx`).

### S-05 (P3) Granted scopes are checked for inclusion, not equality

`src/sync/google-auth.ts:150` `include_granted_scopes: 'true',` and `:222`

```ts
if (!scope.split(' ').includes('https://www.googleapis.com/auth/drive.appdata')) {
```

If the same OAuth client was ever granted a broader scope, the returned token
carries it and is accepted. The app only calls appData endpoints, so nothing
uses the extra scope. Fix: drop `include_granted_scopes` and/or reject tokens
with scopes outside the expected set.

### S-06 (P3) FileProvider exposes a wide path map it does not use

`android/app/src/main/res/xml/file_paths.xml:3`

```xml
<external-path name="my_images" path="." />
```

`AndroidManifest.xml:40-44` declares the provider with `android:exported="false"`
and `grantUriPermissions="true"`. A search of `android/app` for `FileProvider`
and `getUriForFile` finds only the manifest, so nothing issues URIs today. This
is the Capacitor template default. If a future change shares a file, the map
would permit any file under external storage. Fix: remove the provider, or
narrow the paths.

### S-07 (P3) Conflict copies leak a little metadata

`src/sync/engine.ts:786-789`

```ts
const name = `${CONFLICT_FILE_PREFIX}${savedAt.replace(/[:.]/g, '-')}-${source}.msync`;
...
await this.drive.createFile(name, sealed, { savedAt, source });
```

File name and `appProperties` (save time, which side) are readable by Google
without the key, as is the envelope's key-check and size. This is within
SYNC_DECISION.md's "Google can see that a sync exists, its size and when".
Listed only so the doc can name conflict events explicitly.

### S-08 (P3) Capture queue is plain JSON in SharedPreferences

`android/.../CaptureQueue.java:27,49`

```java
return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
...
.putString(KEY_ALERTS, alerts.toString())
```

Alert title/text (merchant, card last four, amount) is kept unencrypted until
reviewed, up to 500 alerts. App-private and excluded from backup and transfer
(`allowBackup="false"`, `data_extraction_rules.xml`), so exposure needs a rooted
device. Matches the doc; noted for completeness.

**Status (2026-10-25): accepted by the owner (option a), documented in `SECURITY_PRIVACY_REVIEW.md` sections 1 and 7; no code change.** History (2026-10-17): The
options are written up in issue #84: (a) accept and document, (b) encrypt
the stored JSON with the platform Android Keystore (AES-GCM, no new
dependency), (c) `androidx.security:security-crypto` (a new dependency, which
`AGENTS.md` sends to the owner, and a library Google now marks deprecated).
Recommendation: (a) for now, with (b) as the design if the owner wants it. Two
facts from that review refine the finding above: the build the Android docs tell
the owner to sideload is `assembleDebug`, which is debuggable, so the file can
also be read with `adb shell run-as` when USB debugging is on, without root; and
the ledger, the Drive token and the vault key sit unencrypted in the same app
folder (WebView storage), so encrypting this queue alone protects the least
sensitive of them.

## Checked and fine / already documented

- **CSP and headers**: `src/security/headers.ts` and `vercel.json` carry the
  same policy; no `unsafe-inline`/`unsafe-eval`; `connect-src` lists exactly
  self, `api.anthropic.com`, `openrouter.ai`, `www.googleapis.com`, each used by
  code and each in the review doc. `frame-ancestors 'none'`, `object-src 'none'`,
  `base-uri`/`form-action` self, nosniff, no-referrer, COOP, XFO present.
  `camera=(self)` is applied site-wide but only needed for QR scan (documented).
- **Network destinations**: only five `fetch` call sites in `src/`
  (`openrouter.ts:46,107`, `drive.ts:86,192`, `startup.ts:39`) plus the
  Anthropic SDK; no XHR, WebSocket, beacon or EventSource. Drive requests use
  constant hosts. The startup probe (`startup.ts:39`) is `no-cors`, sends no
  data. No `console.*` calls in application code.
- **AI keys**: session storage by default, `localStorage` only on "Remember on
  this device" (documented, `settings.ts:143-161`); never in SQLite, backup or
  sync; inputs are `type="password"`, `autoComplete="off"`. Error messages are
  fixed strings. Assistant key is session-only (`useAssistant.ts:115-119`).
- **Sync crypto**: AES-256-GCM, random 96-bit nonce per envelope, HKDF-SHA-256
  with separated keys, header authenticated as AAD, key check checked before
  decrypt, 256 MiB decompression cap, payload shape check, then full
  `validateBackup` on restore (`store.ts:236`, `backup.ts:1262`). Rollback is
  detected via the authenticated `sequence` (`engine.ts:617-628`). Vault key and
  token are in a separate IndexedDB, not in backups or snapshots. Recovery code
  has a checksum and the 32-byte key is random, not password derived.
- **Google sign-in**: random `state` checked, 10 minute pending TTL, fragment
  removed before render, `returnTo` restricted to same-origin paths
  (`google-auth.ts:242`).
- **Backups and imports**: validated fully before one transaction; size limits
  of 10 MB and 100 MB; CSV export and the excluded-rows report apply
  `spreadsheetSafeText` to text columns (`export.ts:139`, `review.ts:164`).
- **Receipts and AI output**: reply parsed field by field, hidden characters
  stripped, total regex bounded, only pre-fills a form (`reading.ts`). Photos
  re-encoded through a canvas (`file.ts:73`).
- **Rendering**: no `dangerouslySetInnerHTML`, `innerHTML`, `insertAdjacentHTML`,
  `eval` or `new Function` in non-test source; the one dynamic `src` is a blob
  URL for the receipt preview; external link `href` is a constant with
  `rel="noreferrer noopener"`.
- **Test switches**: `?seed=` and the harness are gated by `seedAllowedOn`
  (`state-reporter.ts:111`, `harness-main.ts:52`). The harness and seeds still
  ship in the production build (`vite.config.ts:31-34`), exactly as the review
  doc's residual-risk table says. `?forceBootFailure=1` only shows the failure
  screen.
- **Service worker**: same-origin GET only, caches the precache list, never API
  or ledger responses (`service-worker.template.js:52-62`).
- **Android**: only `INTERNET` and `POST_NOTIFICATIONS`; launcher activity is
  the only exported activity; listener service is exported but protected by
  `BIND_NOTIFICATION_LISTENER_SERVICE`; `allowBackup="false"` plus extraction
  rules; `allowMixedContent: false`; bridge logging off; plugin errors are
  fixed strings; no `addJavascriptInterface` or custom WebView settings.
- **Dependencies** (`package.json`): runtime set is react, react-dom,
  react-router, lucide-react, sqlite-wasm, `@anthropic-ai/sdk`,
  `@capacitor/core` and `uqr`; the last two are not named in the review doc's
  section 6 list (doc drift, P3). No install scripts or git/URL dependencies.
  Release builds have `minifyEnabled false` (`build.gradle:21`), irrelevant to
  secrecy since the web bundle is public.
