# Android app: capturing bank alerts

The Android app is the same Meridian web app packaged with
[Capacitor](https://capacitorjs.com), plus one native piece: a notification
listener that turns DBS card alerts into purchases to confirm. Plan and
background: [NEXT_STAGES_PLAN.md](NEXT_STAGES_PLAN.md#android-app-capturing-bank-alerts).

## What it captures, and what it does not

- **Kept:** notifications from the DBS / POSB digibank apps (any package
  starting `com.dbs.`) and Google Wallet (`com.google.android.apps.walletnfcrel`).
  The rule is in `NotificationCaptureListener.isAllowed` and, for the web layer,
  `sourceForPackage` in `src/capture/alerts.ts`.
- **Dropped on the spot:** every other notification. It is never stored or
  logged.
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

## Local purchase notifications

When an alert is queued, Meridian posts one local notification on the
**Purchases to confirm** channel (default importance). Further queued alerts
update the same notification with a count. For one readable alert it shows
only the currency, exact amount and merchant; other formats use "A new card
alert is ready to review". The full alert, card details and contact text are
never copied into Meridian's notification. Notification content is private
on the lock screen. No server, push service or network host is involved.

Tap it to open Transactions with Captured spending open, whether Meridian is
already running or starting from closed. This also works before the first
account is created; an account is still required to save a purchase. Confirm,
skip or dismiss alerts to update the reminder; an empty queue clears it. The
notification count reflects queued alerts, while the review panel still groups
matching DBS and Wallet alerts into one purchase.

**Android 13+:** Captured spending shows **Turn on notifications** when
Meridian's posting permission is missing. This permission is separate from
**Turn on notification access**, which lets the listener capture alerts.
Declining posting permission leaves capture working and the panel says
"Notifications are off". If permission has been permanently denied, or
notifications are disabled for the app or channel, the action opens Android's
notification settings instead. Returning to Meridian refreshes the status and
the reminder from the queue. Older Android versions use the system settings
when notifications are disabled.

## Build

Needs JDK 21 and the Android SDK (platform 36).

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
   In the same panel, choose "Turn on notifications" to get Meridian's local
   purchase reminders (Android 13+ asks for permission).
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
- A Meridian setting to turn purchase reminders on or off is a follow-up;
  Android's app/channel notification settings control them for now.
- iOS has no equivalent of the notification listener.

## Verification

```bash
npm run typecheck
npx vitest run src/test/capture src/test/app/captured-spending-ui.test.tsx src/test/app/capture-notification-navigation.test.tsx
cd android && ./gradlew testDebugUnitTest assembleDebug
```

The TypeScript tests mock the native bridge for permission grant/denial and
retained cold-start/live tap events, including the actual Transactions route.
`CaptureNotificationTextTest` checks pure Java text/count presentation and
generic fallbacks without floating-point amounts. Real-device permission
prompts, notification display, lock-screen behavior and taps still need a phone
check before distribution.
