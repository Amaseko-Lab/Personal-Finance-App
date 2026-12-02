# 1.0.0-rc.1 Release-Candidate Verification

## Outcome

**1.0.0 release gate not yet passed.** The version stays `1.0.0-rc.1`.

- The normal-profile PWA gate is **passed** in headless Chromium 141 (evidence below). The browser's own install control is still a manual check (deployment step 6).
- The verification found and repaired one **release-blocking data-loss defect** (below). The candidate to promote is therefore the commit that carries that repair, not `9ad1d0d`.
- The **Vercel deployment and live-header gate is unresolved.** The verification environment had no Vercel credentials, and its network policy blocked `vercel.com`, `api.vercel.com` and `*.vercel.app`. No deployment was made or checked.

## Baseline

- Commit `9ad1d0d97e09870e408873598d02b37a2ec72788` (merge of roadmap Stage 20, PR #1). It has the same tree as `origin/main` and `7cf345d`.
- Clean working tree. Version `1.0.0-rc.1` in `package.json` and `package-lock.json`.
- Baseline gates:
  - typecheck: pass.
  - `npm test`: 112 files / 1,035 tests.
  - build: pass.
  - `npm run test:e2e`: 81 of 82. The only failure was `pwa-offline.spec.ts:50` with `in-incognito`.
  - `npm audit`: 0 vulnerabilities.
  - `git diff --check`: clean.

## Defect found and repaired (BLOCKER)

**Crafted links erased the local database.** A link with any `?seed=1|history|large|reports|portfolio` value replaced the person's whole OPFS database with test data, on any host, with no confirmation. The shipped developer page `/src/spike/harness.html?seed=1` did the same: it opened the production file `meridian.db`. Both paths begin with `store.backup.restore()` of an empty backup. This was reproduced on the production build, and independently reproduced by the verifier on a non-loopback hostname.

**Repair** (no change to schema, backup format or financial semantics):

- `src/app/store/seed-hosts.ts` allows seeding only on `localhost`, `127.0.0.1` and `[::1]`, the hosts of the dev and `vite preview` servers that the tests use.
- `activeSeedKind()` returns `null` on any other host.
- The harness refuses before opening storage on any other host.

**Evidence for the repair:**

- Regression test: `src/test/security/seed-gate.test.ts` (4 tests). Against the pre-repair application code, the two behaviour tests fail.
- In a normal Chromium profile on `127.0.0.2`, a secure context that is not an allowed seed host:
  - The person's own account and transaction survived all five seed links and the harness link.
  - The harness reported `The persistence harness runs only on a local development host.`
- The E2E seeds still work on `localhost`: 81 of 82 pass, with the same single `in-incognito` exception.

A separate hygiene fix: commit `f8dd78f` had fused `playwright-report/` and `*.tsbuildinfo` into one `.gitignore` line, which un-ignored both. They are two lines again.

## PWA gate on a normal Chromium profile (PASS)

Playwright's default browser context is off the record, and Chromium reports that as the installability error `in-incognito`. This verification ran `e2e/pwa-offline.spec.ts` in the default context of `chromium.launchPersistentContext(userDataDir)`, a real on-disk profile with a `Default/Service Worker` store. The spec was a verbatim copy; only its import line changed to supply that context, and every assertion is unchanged. Results:

| Check | Result |
|---|---|
| `pwa-offline.spec.ts` (all 3 tests, including `installabilityErrors` = `[]` and manifest errors = `[]`) | 3 / 3 pass |
| Full browser-process relaunch with no network, then all 10 routes (`/`, `/net-worth`, `/transactions`, `/budget`, `/goals`, `/plan`, `/reports`, `/investments`, `/assistant`, `/settings`) as direct deep links | pass: each boots the same OPFS Store (4 accounts, 136 transactions); 0 console errors, page errors or CSP violations |
| Cache Storage after offline use | one `meridian-shell-*` cache; its 68 entries are exactly the precache list and byte-identical to `dist/`; `localStorage` empty |
| Service-worker update | the new worker waits (`installed`), the page does not reload, and it activates only after **Reload to update**; data intact |

**Browser:** headless Chromium 141 (r1194). The pinned Playwright revision (r1234) is not installed in this environment.

**Not exercised:** the browser's own install prompt and UI. After deployment, confirm the install control in a desktop Chrome on a normal profile.

## Deployment and live-header gate (UNRESOLVED)

The repository is connected to Vercel through Git: a preview of `7cf345d` was deployed for PR #1. The exact release candidate still has to be deployed and checked. The owner should:

1. Deploy the commit that carries the repair above, either through the Git integration or with `vercel deploy --prod` from a linked checkout.
2. `curl -sI https://<deployment>/` must show:
   - the `Content-Security-Policy` from `src/security/headers.ts`;
   - `X-Content-Type-Options: nosniff`;
   - `Referrer-Policy: no-referrer`;
   - `X-Frame-Options: DENY`;
   - the `Permissions-Policy` and `Cross-Origin-Opener-Policy: same-origin` values from `src/security/headers.ts`.
3. `curl -sI https://<deployment>/sw.js` must show `Cache-Control: no-cache`. An `/assets/*` file must show `public, max-age=31536000, immutable`.
4. Load `/net-worth`, `/transactions`, `/budget`, `/goals`, `/reports`, `/investments`, `/plan`, `/assistant` and `/settings` directly. Each should load the app, not a 404.
5. `https://<deployment>/?seed=1` must leave existing data untouched. `https://<deployment>/src/spike/harness.html?seed=1` must show "The persistence harness runs only on a local development host."
6. In desktop Chrome on a normal profile, after one visit, the install control must appear and the installed app must open.

**Exposure note:** any deployment built before the repair still carries the data-wipe defect. Installed copies keep that shell until the person accepts the update. Check which deployments are public.

## Independent verification

A fresh read-only verifier, which made no repairs, reviewed the work. It re-ran the gates:

- typecheck: pass;
- `npm test`: 113 files / 1,039 tests;
- build: pass;
- E2E: 81 of 82;
- normal-profile PWA: 5 of 5;
- migration and backup: 8 files / 77 tests, covering schema v1 to v8 and backup formats 1 to 4.

It also ran adversarial checks on both builds.

**Findings:**

| Finding | Severity | Status |
|---|---|---|
| Seed-link data wipe | BLOCKER | repaired |
| Documentation did not describe the surface or the evidence | REQUIRED | repaired by this report and the related documentation updates |

**Five FOLLOW-UP findings** (not release blockers):

- Seeds and the harness still ship in the bundle, protected at run time. Excluding them at build time would be stronger.
- There is no browser-level test on a non-loopback host.
- The exposure of pre-repair deployments needs to be checked.
- Serving the harness path depends on Vercel's rule that static files take precedence over rewrites.
- The `.gitignore` fix above.
