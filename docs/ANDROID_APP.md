# Android app: capturing bank alerts

The Android app is the same Meridian web app packaged with
[Capacitor](https://capacitorjs.com), plus a notification
listener that turns DBS card alerts into purchases to confirm and native
Google authorization for optional encrypted Drive sync. Plan and
background: [NEXT_STAGES_PLAN.md](NEXT_STAGES_PLAN.md#android-app-capturing-bank-alerts).

## What it captures, and what it does not

- **Kept:** notifications from DBS digibank (`com.dbs.sg.dbsmbanking`), POSB
  digibank (`com.dbs.sg.posbmbanking`), MariBank
  (`sg.com.maribankmobile.digitalbank`) and Google Wallet
  (`com.google.android.apps.walletnfcrel`) only when the title or text
  contains an ISO currency code or `S$` / `$` followed by a number. The list
  is exact on purpose: another app that merely starts with `com.dbs.` is
  ignored, and so is any DBS/POSB app package not on the list. If a real alert
  stops arriving after an app change, check the package name first. The native
  package and amount rules are in
  `NotificationCaptureListener` and `CurrencyAmountFilter`; the web layer
  repeats the amount check in `src/capture/alerts.ts` and removes queued alerts
  that do not contain an amount.
- **Dropped on the spot:** every other app notification and any allowlisted
  notification without a currency amount. Dropped notifications are never
  stored or logged. Amount-bearing alerts without a known parser remain in the
  queue for the person to fill in by hand or dismiss.
- **Where it goes:** an app-private queue on the phone (SharedPreferences). No
  network is involved. The app opts out of Android cloud backup and device
  transfer (`allowBackup="false"`, `data_extraction_rules.xml`), so neither
  the queue nor the ledger leaves the phone that way.
- **Into the ledger:** only after you review a purchase and press "Check and
  save" under Transactions → Captured spending. Confirming, skipping a
  duplicate or dismissing removes the alerts from the queue.

Parsers (`src/capture/alerts.ts`) read exact amounts through `Money`:

| Source | Example | Gives |
| --- | --- | --- |
| DBS digibank | `A card txn of SGD9.57 from DBS/POSB card ending 1702 to NTUC FAIRPRICE on 11 Oct 18:24 (SGT)...` | amount, currency, card last 4, merchant |
| DBS PayNow sent | `Fr DBS: Successful PayNow: S$12.30 from A/C ending 0001 to NAME (MOBILE ending 0002), 01 Dec 10:20 SGT...` | amount, currency, account last 4, payee |
| DBS money received | `You received SGD 12.30 from NAME to your A/C ending 0001 on 06 Dec 16:57 SGT...` | the same, as money in |
| DBS NETS Scan & Pay, Funds Transfer, Bill Payment | `Your NETS Scan & Pay transaction of S$8.80 from A/C ending 0001 to SHOP on 08 Dec 12:49 SGT was successful...` | amount, currency, account last 4, payee |
| Google Wallet | title `NTUC FairPrice App Payment`, text `SGD9.57 with DBS Visa Plat` | amount, currency, merchant, card name |
| MariBank | no parser yet (no real alert seen) | nothing: shown as-is to fill in by hand |

A DBS and a Wallet alert are shown as one purchase only when all of these hold:
the same exact amount, the same currency named in both alerts, within 10
minutes, and a Wallet card name that fits the DBS card (the same last four
digits if the name gives any, otherwise a name containing "DBS" or "POSB").
Anything less stays two items, because the two alerts of a merged purchase are
removed together; the second one is then caught by the duplicate check when the
first is saved. An alert no parser recognises is shown as-is to fill in by hand
or dismiss. The account you confirm a card or DBS bank account into is
remembered (by its last four digits) and pre-selected next time. A DBS alert
that names a bank account is never merged with a Wallet alert.

## Local purchase notifications

When an alert is queued, Meridian posts a local notification on the
**Purchases to confirm** channel (default importance), laid out as on the
design board. The oldest purchase gets its own notification, titled with the
currency, exact amount and merchant ("SGD 9.45 at McDonald's"); a MariBank
card authorisation that names no shop reads "SGD 81.00 card payment" and
says it is pending. Any other purchases share one "2 more purchases to
confirm" notification listing up to two of them. A DBS (or MariBank) alert and
the matching Google Wallet alert, same amount within ten minutes, count as one
purchase, as in the app. Formats it cannot read exactly use "A new card alert
is ready to review". The full alert, card digits and contact text are never
copied into Meridian's notifications. Notification content is private on the
lock screen. No server, push service or network host is involved.

Tap a notification, or **Review**, to open Transactions with Captured spending
open, whether Meridian is already running or starting from closed. This also
works before the first account is created; an account is still required to
save a purchase. **Not a purchase** takes that purchase's alerts off the queue
without opening Meridian and leaves a "Dismissed" notice with **Undo** for 30
seconds (`CaptureActionReceiver`, not exported). Confirm, skip or dismiss alerts
in the app to update the notifications; an empty queue clears them.

**Android 13+:** Captured spending shows **Turn on notifications** when
Meridian's posting permission is missing and reminders are on in Meridian. This permission is separate from
**Turn on notification access**, which lets the listener capture alerts.
Declining posting permission leaves capture working and the panel says
"Notifications are off". If permission has been permanently denied, or
notifications are disabled for the app or channel, the action opens Android's
notification settings instead. Returning to Meridian refreshes the status and
the reminder from the queue. Older Android versions use the system settings
when notifications are disabled.

**Turning reminders on or off in Meridian:** Captured spending has a
**Remind me about purchases to confirm** switch (a labelled checkbox; Space
toggles it from the keyboard). It appears only in the Android app, below the
status messages, and is **on by default**, including for people who update from
an earlier version. The choice is a device-only flag in the app's private
SharedPreferences (`meridian_capture`, key `remindersEnabled`) read by the Java
side whenever it would post or update the reminder. It is not in the ledger,
backups or sync, and an uninstall clears it.

- **Off:** no purchase reminder is posted, and a reminder already showing is
  cleared at once. Capture is unchanged: alerts still go into the queue and the
  purchases are still listed in Captured spending. The "Notifications are off"
  prompt and its **Turn on notifications** button are hidden, because the
  person chose not to be reminded.
- **Back on:** the reminder for any purchases still waiting is posted again
  straight away (if Android allows it).
- **Android still has the last word.** The switch sits on top of Android's own
  permission; it cannot override it. With the switch on but Android notifications
  blocked for Meridian or for the **Purchases to confirm** channel, no reminder
  appears and the panel shows **Turn on notifications**. The switch's help text
  says this in plain words.

## Build

Needs JDK 21 and the Android SDK (platform 36).

The Android launcher icons come from the brand pack (adaptive foreground/background/monochrome PNGs in `mipmap-*dpi`, plus `ic_capture_notification.xml` for notifications). The splash still uses the earlier mark in `scripts/splash-mark.svg` and the page background token in `src/design-system/tokens.css`; regenerate the splash PNGs with `powershell -ExecutionPolicy Bypass -File scripts/regenerate-android-assets.ps1` (Windows PowerShell and System.Drawing, no npm packages).

```bash
npm run android:sync                       # vite build --mode android + copy into android/
cd android && ./gradlew assembleDebug      # → app/build/outputs/apk/debug/app-debug.apk
```

On Windows, if Gradle fails with `Unable to establish loopback connection`,
point the JDK's socket directory at a path with no spaces, for example:
`JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:/gtmp`.

## Install on the phone (sideload)

1. On the phone: Settings → About phone → tap "Build number" seven times, then
   Developer options → turn on USB debugging. Plug in and accept the prompt.
2. `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`
3. Open Meridian → Transactions → Captured spending → "Turn on notification
   access", and switch Meridian on.
   In the same panel, choose "Turn on notifications" to get Meridian's local
   purchase reminders (Android 13+ asks for permission). The **Remind me about
   purchases to confirm** switch in the same panel turns them off again without
   changing Android's settings.
4. **Android 13+:** if the switch is greyed out ("restricted setting"), open
   Settings → Apps → Meridian → ⋮ menu → "Allow restricted settings", then
   repeat step 3.
5. **Battery:** Settings → Apps → Meridian → Battery → "Unrestricted", so the
   listener is not stopped in the background. The Captured spending panel
   shows when an alert was last kept.

## Release builds

CI builds the debug APK and runs the Java unit tests on every pull request
("Android build and unit tests"). Signed release APKs come from
`.github/workflows/android-release.yml`. Releases are automatic: when a merge
to `main` changes `CHANGELOG.md` and its newest version heading (for example
`## 1.9.0 — 2026-12-20`) has no tag yet, the workflow tags that commit
`v1.9.0`, builds the APK and publishes the GitHub Release with that version's
changelog section as its notes. Pushing a tag such as `v1.2.0` by hand still
attaches `meridian-1.2.0.apk` to that tag's GitHub Release, and a manual run
(Actions → Android release → Run workflow) keeps the APK as a workflow
artifact only. `versionCode` is the workflow run number and `versionName` is
the tag without the `v`; local builds stay `1` / `1.0`.

One-time setup by the owner:

1. Create the release keystore once, outside the repository, and back it up
   somewhere other than GitHub. If it is lost, later APKs cannot be
   installed over the existing app.

   ```bash
   keytool -genkeypair -v -keystore meridian-release.jks -alias meridian -keyalg RSA -keysize 4096 -validity 10000
   ```

2. In the repository's Settings → Secrets and variables → Actions, add the
   secrets `ANDROID_KEYSTORE_BASE64` (the keystore file in base64, for example
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("meridian-release.jks"))`
   in PowerShell), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and
   `ANDROID_KEY_PASSWORD`. The workflow stops without publishing if one is
   missing. No client ID is needed: Android sign-in is identified by package
   and signing certificate (see below).
3. Register the release key's SHA-1 as a second Android OAuth client (step 5
   of [Google Drive sync on Android](#google-drive-sync-on-android)). Get it
   with `keytool -list -v -keystore meridian-release.jks -alias meridian`.

A release-signed APK cannot install over a debug-signed one. Switching a
phone from a debug build to a release build means uninstalling first, which
deletes the app's local ledger, so turn on sync or save a backup before
uninstalling.

### Install and update with Obtainium

[Obtainium](https://github.com/ImranR98/Obtainium) installs the APK from the
repository's GitHub Releases and offers each new tag as an update. The
repository is private, so Obtainium needs a GitHub token that can read it.
The repository stays private; nothing here makes it public.

1. On GitHub: Settings → Developer settings → Personal access tokens →
   **Fine-grained tokens** → Generate new token. Resource owner
   `Amaseko-Lab`, **Only select repositories** → this repository,
   Repository permissions → **Contents: Read-only** (that covers releases
   and their assets). Give it an expiry; nothing else is needed.
2. In Obtainium: Settings → GitHub → paste the token into the personal
   access token field. Obtainium sends it only to GitHub (as an
   `Authorization` header on its GitHub API requests), and it stays on the
   phone; it never goes into Meridian, its database, backups or sync.
3. Add app → source URL `https://github.com/Amaseko-Lab/Personal-Finance-App`
   → Add. Obtainium picks the newest non-prerelease release that has an APK,
   which is `meridian-<version>.apk`; no filter is needed.
4. Install. Later tags appear as updates in Obtainium and install over the
   existing app with its data kept, because every release APK has the same
   package (`app.meridian.finance`), the same signing key and a higher
   `versionCode` (the workflow run number).

When the token expires, Obtainium's update checks fail with a GitHub
authentication error: generate a new one the same way and replace it in
Obtainium's settings. Revoking the token on GitHub cuts Obtainium's access at
once. If the release keystore is ever replaced, Android refuses the update
(different signer) and the app must be uninstalled first, which deletes the
local ledger; turn on sync or save a backup before that.

To publish the next version: push a tag such as `v1.2.0` from `main`
(`git tag v1.2.0 && git push origin v1.2.0`). The workflow attaches the APK to
that tag's release, creating it if needed; edit the release notes on GitHub
afterwards if you want more than the generated ones.

## Known limits (spike)

- The phone app has its own ledger, separate from the phone's PWA in Chrome.
  Google Drive sync now uses native Google Play services authorization,
  because Google blocks OAuth sign-in inside embedded WebViews. The owner
  must register the Android OAuth client below before testing on a phone.
  Real-phone consent, renewal and phone-to-desktop sync remain unverified.
- The bundled app now has a build-time meta CSP derived from the web policy;
  it is **not verified on a device or emulator**. Other Vercel response
  headers are not applied inside the app. See the policy review below.
- No per-source on/off switch yet, and no "clear queue" button besides
  dismissing.
- iOS has no equivalent of the notification listener.

## Google Drive sync on Android

The Android app uses an in-app Capacitor `GoogleAuthorization` plugin with
Google Play services `AuthorizationClient` (`play-services-auth:22.0.0`),
following the [Android authorization guide](https://developer.android.com/identity/authorization).
Google presents account selection and consent through a native activity result,
not a WebView redirect. It requests exactly the web scopes:
`https://www.googleapis.com/auth/drive.appdata`, `openid`, and `email`.
The web/PWA OAuth redirect remains unchanged.

### Owner setup in Google Cloud Console

1. Open **the same Google Cloud project used by the web app** (see
   [SYNC_SETUP.md](SYNC_SETUP.md)). Using a different project would give the
   app a different Drive app folder. Ensure **Google Drive API** is enabled
   under APIs & Services → Library.
2. Open Google Auth Platform → Branding, Audience and Data Access (or the
   older APIs & Services → OAuth consent screen). Keep the existing app
   information and the scopes above. If the app is in Testing, add the Google
   account used on the phone as a test user.
3. Get the signing certificate's SHA-1 for the APK you will install. From
   the repository root in PowerShell, with JDK 21 and the Android SDK set:

   ```powershell
   cd android
   .\gradlew.bat signingReport
   ```

   Copy **SHA1** from the **debug** variant, not SHA-256. Alternatively,
   inspect the default debug keystore (the PowerShell equivalent of
   `%USERPROFILE%\.android\debug.keystore`):

   ```powershell
   & "$env:JAVA_HOME/bin/keytool.exe" -list -v -alias androiddebugkey -keystore "$env:USERPROFILE/.android/debug.keystore" -storepass android -keypass android
   ```

4. Open Google Auth Platform → Clients → **Create client** (or APIs &
   Services → Credentials → Create credentials → OAuth client ID). Choose
   **Android**, name it `Meridian Android debug`, enter package name
   **`app.meridian.finance`**, paste the debug **SHA-1**, and create it.
5. For a release APK, create another Android client in the **same project**
   with the same package and the release signing key's SHA-1. For Google
   Play App Signing, use the **app signing certificate** SHA-1 from Play
   Console → App integrity, rather than the upload key.
6. Run `npm run android:sync`, then `cd android` and
   `.\gradlew.bat assembleDebug`. Install the resulting APK and open
   Settings → Sync between devices → **Sign in with Google**. Use the same
   Google account and recovery code as the desktop to join its sync.

**No client ID or client secret is needed in Android code**, and no
`google-services.json` is required. Google identifies this client by package
and signing certificate. We request access tokens only, with no backend,
server auth code, or refresh token. The web build continues to read its web
client ID from `VITE_GOOGLE_CLIENT_ID`; Android authorization does not use it.

The **Scan QR code** step for adding this phone uses the camera, so the app
declares Android's `CAMERA` permission (issue #150). Android asks the first
time the camera opens; declining leaves typing the recovery code. The camera
is optional hardware, so phones without one can still install the app.

### Token handling and security boundary

- Native results feed the existing sync engine and Drive client. The sync
  algorithm, encryption, conflict handling, ledger schema and backup format
  are unchanged. Optional engine auth hooks renew before Drive operations
  because its existing synchronous token check would otherwise stop at expiry.
- Access tokens use the existing device-only sync settings in a separate
  IndexedDB database, outside the financial SQLite database. They never enter
  ledger exports, backups, encrypted sync payloads or application logs.
  Capacitor bridge logging is disabled, including debug builds.
- Each successful authorization clears that token's Play services cache
  entry without revoking the grant, so a later authorization obtains a fresh
  token rather than assigning a new lifetime to an old cached one. Meridian
  treats the short-lived token as expired after a conservative 50 minutes.
  Renewal calls `authorize` with `silent: true`; if consent is needed, it
  does not launch UI and Settings offers **Sign in again**. Unexpected plugin
  errors use the existing plain-language sync error, without SDK details.
  Renewal is pinned to the verified connected email. A failed email lookup
  clears any previous account label; without a verified email, renewal asks
  for explicit sign-in rather than guessing another account. Pending sign-in
  is invalidated as soon as sign-out is requested, including while sync is busy.
- Sign out and Turn off sync clear local tokens and attempt native revocation
  for the connected email. If the account email could not be fetched, or
  revocation fails (for example offline), local sign-out still succeeds and
  Settings explains that access can be removed in Google account permissions.
  Revocation can affect other clients in the same Google Cloud project;
  another device may need to sign in again. Local and cloud ledger data are kept.
- No new application network hosts are added: the existing Google account
  authorization and `www.googleapis.com` Drive/userinfo destinations are used
  through Google Play services and the existing Drive client. The bundled
  meta CSP governs WebView content, not native SDK traffic; native
  authorization does not need an additional CSP host.

### Bundled Content Security Policy (issue #79)

`android:sync` builds with `--mode android`. A build-only Vite HTML plugin
adds the CSP as the first element in the emitted `<head>`, before scripts
and links. The value comes from `CONTENT_SECURITY_POLICY` in
`src/security/headers.ts`, excluding `frame-ancestors`, `report-uri` and
`sandbox`, which [meta policies ignore](https://www.w3.org/TR/CSP3/#meta-element).
Only `frame-ancestors` is present in the current header policy. Web and e2e
builds keep their existing HTML and Vercel/preview response-header policy.
The PWA plugin fingerprints the transformed HTML, so policy changes also
change the generated service worker's cache version. Because the mode is
`android`, Vite reads `.env.android` for this build, not `.env.production`;
put any `VITE_` value the APK needs in `.env.local` or `.env.android`.

Code review against Capacitor's default `https://localhost` origin found no
required policy expansion:

- App scripts, styles, fonts, SQLite worker/WASM assets and the service
  worker load from the same origin. `worker-src 'self'` covers the emitted
  worker files; no blob worker is created. `wasm-unsafe-eval` permits WASM
  compilation without enabling JavaScript eval.
- Drive, uploads and account userinfo use `www.googleapis.com`; Anthropic
  and OpenRouter use the existing allowed AI hosts. Android Google consent,
  renewal and revocation run through native `GoogleAuthorization`/Play
  services, outside WebView CSP. The web OAuth flow navigates to Google;
  it does not fetch a Google script into the page.
- React style properties use the CSSOM; linked stylesheets are same-origin.
  No inline script/style allowance is added. Receipt previews use the
  already permitted image `blob:`/`data:` sources.

Capacitor 8.5.3 installs its bridge at document start where supported. Its
fallback injects a trusted bootstrap script immediately after `<head>`,
before the bundled meta tag; the meta policy applies to subsequent content.
This is defence in depth, not a restriction on the native bridge itself.
Boot, opening the ledger and absence of CSP console violations are
**not verified on a device or emulator** and still require that check.

### Check on the owner's phone after merge

Check first consent and account choice, cancelling consent, joining the
desktop sync, confirming a captured purchase and seeing it on desktop,
renewal after 50 minutes (and after reopening the app), revoked permissions
requiring explicit sign-in, offline recovery, Sign out, and Turn off sync.
Local unit tests mock the plugin; they cannot verify Google Cloud registration,
real Play services consent UI, token issuance, or cross-device Drive access.

## App lock on Android

Settings > Security > App lock works in the Android app through a small in-app
Capacitor plugin, `AppLock` (`AppLockPlugin.java`), because the WebView cannot
make passkeys. It uses only Android's built-in APIs, so no library is added:

- Android 10 and newer: the system `BiometricPrompt`, which offers fingerprint
  or face where the phone has them and the phone's PIN, pattern or password as
  the fallback.
- Android 7 to 9: the system "confirm your screen lock" screen.

The app declares `USE_BIOMETRIC`, a normal permission, so nothing is asked at
install. App lock is offered only when the phone has a screen lock. Android
keeps nothing for Meridian; the stored id is `android-screen-lock`, and a lock
turned on in the app does not open in a web browser. Local unit tests mock the
plugin; the prompt itself is checked on the owner's phone.

## Verification

```bash
npm run typecheck
npx vitest run src/test/capture src/test/app/captured-spending-ui.test.tsx src/test/app/capture-notification-navigation.test.tsx
cd android && ./gradlew testDebugUnitTest assembleDebug
```

The TypeScript tests mock the native bridge for permission grant/denial and
retained cold-start/live tap events, including the actual Transactions route.
`CaptureNotificationTextTest` checks pure Java text/count presentation and
generic fallbacks without floating-point amounts. `CaptureNotificationsTest`
checks the rule that decides whether a reminder exists (queued alerts and the
Meridian switch on); the SharedPreferences read/write and the notification post
itself need a device and are not unit-tested. The TypeScript tests cover the
switch (on by default, keyboard toggle, failure message, hidden permission
prompt while off, absent in the web app) and the bridge call. Real-device
permission prompts, notification display, lock-screen behavior, taps, and the
switch clearing and restoring a showing reminder still need a phone check before
distribution.
