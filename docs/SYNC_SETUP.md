# Setting up Google Drive sync

Sync needs a Google OAuth **client ID** for your deployment. It is a public
identifier (not a secret), built into the app. You create it once, in your own
Google account. About 10 minutes.

How sync works and what it protects: [security/SYNC_DECISION.md](security/SYNC_DECISION.md).

## 1. Create the Google client ID

In the [Google Cloud console](https://console.cloud.google.com/), signed in
with the Google account you will sync with:

1. **Create a project** (for example "Meridian").
2. **APIs & Services → Library**: find **Google Drive API** and choose **Enable**.
3. **Google Auth Platform** (called "OAuth consent screen" in older consoles):
   - **Branding**: app name "Meridian", your email as support and developer contact.
   - **Audience**: user type **External**, publishing status **Testing**, and
     add your own Gmail address under **Test users**.
   - **Data access**: add these scopes — `.../auth/drive.appdata`, `openid`,
     `.../auth/userinfo.email`. All three are non-sensitive. Do not add any
     other Drive scope.
4. **Clients → Create client**, type **Web application**:
   - **Authorized JavaScript origins**: `https://personal-finance-app-one-omega.vercel.app`
   - **Authorized redirect URIs**: `https://personal-finance-app-one-omega.vercel.app/sync/callback`
   - For local testing you can also add `http://localhost:4173` and
     `http://localhost:4173/sync/callback`.
5. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`). No client
   secret is needed.

While the app is in Testing, Google shows a "Google hasn't verified this app"
screen at sign-in; choose **Continue**. That is expected for a personal app.

## 2. Add it to the deployment

In Vercel: **Project → Settings → Environment Variables**, add
`VITE_GOOGLE_CLIENT_ID` with the client ID for **Production** (and Preview if
you use it), then **redeploy**. The value is read at build time, so an existing
deployment does not pick it up until it is rebuilt.

For a local build: `VITE_GOOGLE_CLIENT_ID=… npm run build`, or put it in
`.env.local` (ignored by git).

Without the variable the app works as before and Settings → Sync says sync is
not set up for this copy.

## 3. Turn it on

**First device** (the one with your data):
Settings → Sync between devices → **Sign in with Google** → **Start syncing
from this device**. Save the recovery code that appears (password manager or
printed), then choose **I've saved my recovery code**.

**Each other device**: open the app (install it if you like), Settings → Sync
between devices → **Sign in with Google** with the same account. On the first
device choose **Add another device** to show a QR code; on the new device choose
**Scan QR code** (Chrome on Android) or type the recovery code, then **Join sync**.
Anything already on the new device is replaced by the synced data; a copy of it
is kept under conflict copies.

After that, sync is automatic while the app is open and online.

## Check on your devices

These cannot be measured from the development environment and should be
checked once after deploying:

- [ ] Desktop Chrome, installed app: sign in, start syncing, and come back to
      Settings with the status "Up to date".
- [ ] Android Chrome, installed app: sign in (the Google page opens inside
      the app and returns to it), scan the QR code, join.
- [ ] Add a transaction on one device; open the app on the other and see it.
- [ ] Close the app for more than an hour, reopen it: it should briefly visit
      Google and return without asking (or show "Sign in again" if Google needs you).
- [ ] Turn on airplane mode, add a transaction, turn it off: it syncs.

## If something goes wrong

- **"Sign in again"** — Google sign-ins last about an hour; the app renews them
  when it opens. Tap the button if it could not.
- **"Choose which copy of your data to keep"** — both devices changed data before
  syncing. The copy you don't choose is kept under Settings → Sync → Conflict copies.
- **"The recovery code was changed on another device"** — enter the new code
  from the device where it was replaced.
- **"Another device is replacing the recovery code"** — wait for that device
  to finish, then sync again (or let automatic sync retry). If it closed or
  lost power, sync can pause for up to ten minutes. Reopen the replacing
  device to finish or undo the interrupted replacement. Keep device clocks
  accurate: a clock off by more than five minutes can defeat coordination.
- **Lost a device, or the code may have leaked** — on a device you still have:
  Settings → Sync → More sync options → **Replace recovery code**, then enter the
  new code on your other devices. Also consider changing your Google password.
  Replace it when no other device is syncing at that moment; how replacement
  copes with devices acting at the same time is in
  [architecture/SYNC_KEY_REPLACEMENT.md](architecture/SYNC_KEY_REPLACEMENT.md).
- **Stop syncing on one device** — More sync options → **Turn off sync on this
  device**. Local data and the copy in Drive are kept.
- **Take Meridian's access out of your Google Account** — in the web app, Sign out
  and Turn off sync only forget the sign-in on that device; Google still lists
  Meridian until you remove it at
  [myaccount.google.com/permissions](https://myaccount.google.com/permissions)
  (choose Meridian, then Remove access). The Android app asks Google to remove
  it for you and tells you if that did not work.
- **Remove everything from Google** — Google Drive → Settings → Manage apps →
  Meridian → **Delete hidden app data**. This deletes all Meridian sync files,
  including tagged files left behind if a replacing device was lost. Other
  devices leave those files alone because they might be the only surviving
  vault. An older orphaned vault can prevent another device finding the
  current sync; clearing hidden app data and setting up sync again resolves
  that. Keep a local backup and recovery code before clearing hidden app
  data; an online device may recreate its sync on its next run.

## Checking a new build

Drive list timing cannot be verified with the fake Drive used in tests. On
the owner's real account, with two devices signed into the same account and
both running the new build:

- [ ] Using an authenticated Drive test client on device A, create an empty
      `meridian-lock-<random>.msync` in `appDataFolder` with `purpose=replace-key`
      and a random `holder` in `appProperties`. Do not put a recovery code or
      ledger data in the file or share access tokens.
- [ ] Immediately list locks from device B. Check that the new id and
      `createdTime` appear; record any delay. Delete that test lock afterwards.
- [ ] Repeat create → immediate list → delete ten times with fresh ids.
      Confirm each lock is visible within the three-second settle window.
- [ ] If any list lags by more than three seconds, stop rollout and use the
      id-based design in [SYNC_KEY_REPLACEMENT](architecture/SYNC_KEY_REPLACEMENT.md)
      before relying on this protection. Confirm recovery-code replacement
      makes the other device wait, then request the new code, with its local
      edits preserved as a conflict copy when joining.

Older builds ignore these locks. Update other devices before replacing the
code; ordinary uploads still use revision history to detect races.
