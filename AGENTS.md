# AGENTS.md

Instructions for coding agents (Claude Code, Codex, Hermes and others)
working on Meridian, a local-first personal finance web app: React +
TypeScript + Vite, SQLite-WASM on OPFS in the browser, deployed to Vercel.
Everything a person enters stays on their device unless they turn on Google
Drive sync (encrypted) or send something to an AI provider they chose.

## Read first

1. [CURRENT_STATE.md](CURRENT_STATE.md): what is on `main`, what is verified,
   known issues.
2. [docs/NEXT_STAGES_PLAN.md](docs/NEXT_STAGES_PLAN.md): candidate work.
   [meridian-ds/DESIGN.md](meridian-ds/DESIGN.md): the design system, and
   [meridian-ds/SCREENS.md](meridian-ds/SCREENS.md): the owner's approved
   screens (2026-12-14), one board file each in `meridian-ds/board/`. These
   are the only source for how the app looks. For any UI change, open the
   board file for that screen and match it.
3. The architecture doc for the area you touch, in `docs/architecture/`
   (`FINANCIAL_ENGINE.md`, `DATABASE.md`, `AI_ARCHITECTURE.md`, ...), and
   [docs/design/UX_RULES.md](docs/design/UX_RULES.md) for any UI.
4. [docs/AGENT_RUNBOOK.md](docs/AGENT_RUNBOOK.md) for the full stage
   procedure. Its "Permanent controls" apply to every change.
5. [docs/AGENT_WORKFLOW.md](docs/AGENT_WORKFLOW.md): how tasks reach you
   (GitHub issue, Orca worktree, review, PR, CI and Codex review).

## Commands

Use Node 24 or later (the Web Locks unit tests need `navigator.locks`).

```bash
npm ci                            # install
npm run typecheck                 # app, node and e2e projects
npx vitest run                    # unit tests
npx vitest run src/test/receipts  # one folder
npm run build                     # typecheck + production build
npm run test:e2e                  # Chromium E2E (needs `npx playwright install chromium`)
```

CI skips the browser tests on pull requests to save GitHub Actions minutes.
Run `npm run test:e2e` locally before you push wherever a Chromium is
available, and say in the PR when it wasn't. The full CI run, browser tests
included, is started by hand (workflow_dispatch) before a release.

Some UI tests are load-sensitive under a full parallel run (see
CURRENT_STATE); re-run a single failing file alone before calling it a
regression.

## Rules

- **Money is exact.** Amounts are integer minor units through `Money`
  (`src/domain/money/`). Never use floating point for money, never round
  silently, never mix currencies.
- **Balances are derived** from transactions. Do not store or patch derived
  figures.
- **Transfers, splits, pending status, provenance and import dedupe** are
  tested invariants. Change them only on purpose, with tests.
- **Schema or backup-format changes** need a migration in
  `src/persistence/migrations.ts`, a backup-format decision, tests for
  migrating from every older version, and a note in CURRENT_STATE. Ask
  first (see "When to stop").
- **No new network destinations** without adding them to the CSP in
  `src/security/headers.ts` (and `vercel.json`) and to
  `docs/SECURITY_PRIVACY_REVIEW.md`. Never send ledger data anywhere the
  person did not choose.
- **AI output never lands on data unreviewed.** Either the person reviews
  each item before it is saved, or the change is recorded in `ai_log`
  (see `docs/architecture/AI_ARCHITECTURE.md`). API keys never go into the
  database, backups, sync or logs.
- **UI:** the look comes only from the Meridian design system
  ([meridian-ds/DESIGN.md](meridian-ds/DESIGN.md)); its tokens file
  `meridian-ds/meridian-tokens.css` is the single source of values and is
  imported once at the app root. Use `--m-*` tokens (or the `--c-*` aliases in
  `src/design-system/tokens.css`, which only point at them); never put a raw
  colour, font size under 12px or hand-made animation timing in component CSS.
  Reuse the shared components in `src/components/ui/` and `PageHeader` from
  `src/app/shell/AppShell.tsx` for behaviour. Plain language, no engine jargon;
  WCAG 2.2 AA (keyboard, focus, labels, contrast, 44px targets). Keep the 375px
  layout working. Do not restore older looks from git history or archived docs.
  When the approved board screen and the current code or a UI test disagree,
  the board wins: change the code, and update the test to the board in the
  same change (an approved design change, not a weakened test).
- **Tests:** add or strengthen tests for every behaviour change. Never weaken
  or delete a valid test to make it pass.
- **Docs:** on a task branch (a GitHub issue), do **not** edit
  `CHANGELOG.md` or `CURRENT_STATE.md`: parallel PRs all add to the top of
  both files and conflict. Instead, for a user-visible change, end your
  summary (and the PR description) with a **Docs entries** section that
  holds the exact text to add: the CHANGELOG line(s) for "Unreleased"
  (with the heading, e.g. Fixed or Added), a short dated CURRENT_STATE
  section, and any change to the summary at the top of CURRENT_STATE. The
  lead session adds the entries for the whole batch to the batch PR (see
  [docs/AGENT_WORKFLOW.md](docs/AGENT_WORKFLOW.md)). Other docs your change
  affects (architecture docs, README) are still updated in the task branch.
- **Scope:** do only what the task asks. Note anything else you find as a
  follow-up in the PR description instead of fixing it.
- **Git:** never push to `main`, never force-push, never edit
  `.github/workflows/`. Never commit `.env*` files or `dist/`. Task
  agents never push or merge. Only the lead session may merge, and only a PR
  whose CI checks have all passed and whose Codex review has no open
  comments (the owner's standing approval, 2026-10-11); anything else is
  held for the owner.

## Secrets (the repository is public)

This repository is public, so anything committed, on any branch, in any pull
request or commit message, can be read and copied by anyone, and stays in
history even after it is deleted. Never commit, paste or print any secret:
API keys, tokens, passwords, signing keystores (`.jks`, `.keystore`) or their
passwords, service-account or `google-services.json` files, `.env*` files,
OAuth client secrets, or real bank, card or account numbers. Signing keys and
tokens live only in GitHub Actions secrets or on the owner's own device.
Test data uses obviously fake values (like `sk-ant-test`). Before every
commit, check the staged diff for secrets. If a secret is ever committed,
stop and tell the owner at once: deleting it in a later commit is not
enough, so the secret has to be revoked and replaced.

## When to stop and ask

Stop and ask (in the issue or PR) instead of guessing when the task needs:
a schema or backup-format change; a new dependency; a new network host; a
change to money, transfer, split or dedupe semantics; deleting user data; or
a product decision the task and docs do not settle. Ask a short, specific
question and offer a recommended answer.

## Review guidelines

For reviewers (Codex code review reads this section). Report only issues
that matter (P0/P1):

- Money handled with floating point, lost precision, mixed currencies, or a
  wrong sign on a debit, credit, refund or transfer leg.
- Ledger data, keys or personal data sent to a network destination the
  person did not choose, logged, or written into backups or sync where it
  should not be; a CSP widened without need.
- AI output saved to the ledger without a per-item review or an `ai_log`
  record.
- A schema change without a migration, or a migration that can lose or
  corrupt existing data; restore or import paths that can partially write.
- Anything that can delete or overwrite the person's local database.
- Tests weakened, skipped or deleted to make a change pass.
- Accessibility regressions: unlabeled controls, keyboard traps, lost focus
  management in dialogs.
- Changes outside the task's scope.
