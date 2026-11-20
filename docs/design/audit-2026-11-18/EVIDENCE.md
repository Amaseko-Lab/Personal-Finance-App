# Audit evidence and reproduction

This directory contains the November 18 design audit. The screenshot groups `production/` and `local/` carry separate browser profiles and fixtures. The two JSON manifests map filenames to routes, viewport, captured text, control dimensions, overflow and capture attempts.

## Reproduce web captures

From the repository root, use Node 24, the installed project Playwright package and its matching Chromium. Run `npm exec -- vite build` for the local production build. Then run `node docs/design/audit-2026-11-18/capture-web.cjs local` or pass `production`. If Chromium is installed outside the default package cache, set `PLAYWRIGHT_BROWSERS_PATH` to that cache. The local capture server uses loopback port 5176 and starts and stops with the capture script. Each run uses fresh browser contexts. The production capture opens empty contexts and only previews forms. The local capture seeds synthetic data on loopback.

**Useful comparisons** · [Wide populated Overview](local/desktop/home.png) · [Tablet populated Reports](local/tablet/reports.png) · [Phone populated Activity](local/phone/transactions.png) · [Phone Add](local/phone/add.png) · [Extra large Accounts](local/phone/xl-settings-accounts.png) · [Production empty Home](production/phone/home.png) · [Production first-run import](production/phone/import-chooser.png).

## Tool verification

| Requested tool | Result and verification |
|---|---|
| Impeccable | Installed upstream Codex skill via manual payload copy using the Codex installer. Read the Windows launcher and verified its pinned engine reports 4.9.2. The install used the standalone payload, with no design hook. [Upstream](https://github.com/pbakaus/impeccable#installation) |
| UI/UX Pro Max | Installed the upstream full skill payload using the Codex installer. Verified the local Python search returns entries from the UX guidance data. [Upstream](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) |
| UX Audit | Installed the upstream skill directory and verified its readable `SKILL.md`. The Claude-specific slash commands were not installed. [Upstream](https://github.com/paulunemoon/ux-audit-skill) |
| Better Layout | Installed the upstream Better Layout skill and verified its readable `SKILL.md` and referenced guides. [Upstream](https://github.com/jakubkrehel/skills) |
| Android testing | Installed both upstream Android skill directories as standalone skills. Checked the Android emulator QA helper CLI and used Android's official CLI tools and release verification. [Plugin source](https://github.com/openai/plugins/tree/main/plugins/test-android-apps) |
| Playwright | Used existing project Playwright 1.62.1 and installed Chromium. Verified actual navigation, interactions and PNG output. [Playwright](https://playwright.dev/) |

Standalone skills were installed to `C:/Users/klive/.agents/skills`. Their files and the verification commands were available immediately. A new Codex session or skill reload is required for discovery and invocation as active skills. The audit does not claim this session auto-loaded them.

## Android attempt and build comparison

- The release tag resolves to `2031f2f`. The downloaded signed `meridian-1.1.0.apk` is 4,703,547 bytes and matches GitHub's published SHA-256. `aapt dump badging` confirms version name 1.1.0, version code 2, min SDK 24, target SDK 36 and launch activity `app.meridian.finance.MainActivity`.
- Asset names inside the package include `AppShell-Red6enO0.css`, `AppShell-B01VPC7L.js`, `main-DD1R3016.css` and `main-BpNe8Pzo.js`. These differ from both tested web builds. The release predates PR #153, and the APK does not package an independently named `AddScreen-` asset. A filename or source check cannot establish runtime visual parity.
- The host has Android Emulator 36.6.11, ADB 37 and usable WHPX. The API 35 Google APIs x86_64 image was downloaded with Google SDK tools verified against Google's published SHA-256. The AVD is a disposable Pixel 5 profile, named `MeridianAudit35`. [Android SDK tools](https://developer.android.com/studio#command-tools)
- Android guest checks from the initial boot timed out after ADB listed the emulator as connected. Shell boot property, trivial shell command, screenshot and emulator-console probes all timed out. Render-based findings require an observed launch.
