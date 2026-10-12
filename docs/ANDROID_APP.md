# Android app: capturing bank alerts

The Android app is the same Meridian web app packaged with
[Capacitor](https://capacitorjs.com), plus one native piece: a notification
listener that turns DBS card alerts into purchases to confirm. Plan and
background: [NEXT_STAGES_PLAN.md](NEXT_STAGES_PLAN.md#android-app-capturing-bank-alerts).

## What it captures, and what it does not

- **Kept:** notifications from the DBS / POSB digibank apps (any package
  starting `com.dbs.`) and Google Wallet (`com.google.android.apps.walletnfcrel`)
  only when the title or text contains an ISO currency code or `S$` / `$`
  followed by a number. The native package and amount rules are in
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
| Google Wallet | title `NTUC FairPrice App Payment`, text `SGD9.57 with DBS Visa Plat` | amount, currency, merchant, card name |

A DBS and a Wallet alert with the same amount within 10 minutes are shown as
one purchase. An alert no parser recognises is shown as-is to fill in by hand
or dismiss. The account you confirm a card into is remembered (by its last four
digits) and pre-selected next time.

## Build

Needs JDK 21 and the Android SDK (platform 36).

The Android launcher icon and splash use the mark in `public/icons/icon-512.svg` and the page background token in `src/design-system/tokens.css`; regenerate their Android PNG assets with `powershell -ExecutionPolicy Bypass -File scripts/regenerate-android-assets.ps1` (Windows PowerShell and System.Drawing, no npm packages).

```bash
npm run android:sync                       # vite build + copy into android/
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
4. **Android 13+:** if the switch is greyed out ("restricted setting"), open
   Settings → Apps → Meridian → ⋮ menu → "Allow restricted settings", then
   repeat step 3.
5. **Battery:** Settings → Apps → Meridian → Battery → "Unrestricted", so the
   listener is not stopped in the background. The Captured spending panel
   shows when an alert was last kept.

## Known limits (spike)

- The phone app has its own ledger, separate from the phone's PWA in Chrome.
  Google Drive sync sign-in inside the app has not been verified (Google
  blocks sign-in inside embedded WebViews); until it is, the phone ledger does
  not reach the desktop.
- The web build's security headers (CSP) come from Vercel and are not applied
  inside the app.
- No per-source on/off switch yet, and no "clear queue" button besides
  dismissing.
- iOS has no equivalent of the notification listener.
