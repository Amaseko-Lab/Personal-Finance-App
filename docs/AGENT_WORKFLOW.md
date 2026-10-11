# Agent workflow (Orca + GitHub)

How work gets done with coding agents: a lead Claude Code session hands
GitHub issues to Claude and Codex agents running in Orca, reviews their work,
and opens pull requests. GitHub runs the tests and Codex reviews every PR. The
owner only says which issue to do next and clicks merge.

The rules every agent follows are in [AGENTS.md](../AGENTS.md). This page is
the process around them. First used on 2026-10-10 (issues #10, #11, #14;
PRs #12, #13, #15).

## The loop

1. **Issue.** One GitHub issue per task, with "Done when" criteria. Use the
   "Agent task" issue template.
2. **Agent.** The lead session starts an agent in its own Orca worktree and
   branch, from `origin/main`. The agent reads `AGENTS.md`, does the task, runs
   the typecheck and related tests, and commits locally. It does not push.
3. **Review.** The lead session reads the diff and the agent's summary, checks
   anything risky against the code, then pushes the branch and opens a PR that
   says `Closes #N`.
4. **Checks.** CI (`.github/workflows/ci.yml`: typecheck, unit tests on
   Node 24, Chromium E2E) and Codex automatic review run on the PR. Vercel
   builds a preview.
5. **Merge.** The owner says "merge". If two PRs touched the same docs
   section, the second one gets `main` merged in and the conflict fixed first.

Run at most two agents at once, on tasks that do not touch the same files.

## Starting an agent from the command line

The Orca CLI is not on `PATH`; on this machine it is
`%LOCALAPPDATA%\Programs\orca\resources\bin\orca.cmd`. Turn on Settings →
Experimental → Orchestration and register the CLI first.

```powershell
$o = "$env:LOCALAPPDATA\Programs\orca\resources\bin\orca.cmd"
& $o worktree create --repo "path:E:/Projects/Personal Finance App" `
  --name fix-something --agent claude --prompt "<one line>" `
  --base-branch origin/main --no-parent --setup run --json
```

- **The prompt must be one line.** A newline submits it early and the agent
  only gets the first line.
- Use `--agent codex` for Codex.
- Watch progress with `orca worktree ps --json` (each agent's `state` is
  `working` or `done`). `orca terminal show --terminal <handle> --json`
  shows `agentWait.reason`; a value containing `prompt` means the agent is
  waiting for an answer.
- Send a follow-up with `orca terminal send --terminal <handle> --text "<one line>" --enter`.
- Remove a finished worktree with `orca worktree rm --worktree name:<name>`
  once its PR is merged.

A good prompt names the issue, the files, what "done" means, and ends with:
read AGENTS.md; run `npm run typecheck` and the related tests; commit with a
message ending `Refs #N`; do not push; finish with a summary of files
changed, tests run and anything not verified.

## Known issues and fixes

| Problem | Fix |
|---|---|
| Repo on an exFAT drive: git says "dubious ownership"; Codex's sandbox cannot protect files | Keep the repo on an NTFS drive. It is at `E:\Projects\Personal Finance App` (moved on 2026-10-10). |
| Vercel preview fails: "Git author … must have access to the project on Vercel" | Commits must use the identity in the repo's own git config (`git config user.email`), not a global work identity; Orca worktrees share it. Vercel checks the newest commit, so one correctly authored commit unblocks a PR without rewriting history. |
| Codex: "model is not supported when using Codex with a ChatGPT account" | Update Codex (`npm install -g @openai/codex`); the default model in `~/.codex/config.toml` needs a recent CLI. |
| Codex: "windows sandbox failed: setup refresh had errors" | `[windows] sandbox = "unelevated"` in `~/.codex/config.toml`. |
| Codex asks to run `npx vitest run` outside the sandbox (`spawn EPERM`) | Expected under the unelevated sandbox; allow it for the session. |
| Codex asks to run `git add` / `git commit` outside the sandbox | Expected: a worktree's git metadata lives in the main repo's `.git`, outside the sandbox. |
| Codex reviewed a PR only when it was opened | Comment `@codex review` on the PR to have it review later commits. |
| Unit tests fail only in `src/test/persistence` on Node 22 | Those Web Locks tests need Node 24. CI uses Node 24. |
| A CI job fails on something unrelated to the change (a browser crash, a known flaky test) | Re-run the failed job once. If it fails again, run that test file alone locally before calling it a regression. |

## Also available

- **`@claude` on GitHub.** Mention `@claude` in an issue or PR comment and
  Claude works on it in GitHub Actions (`.github/workflows/claude.yml`,
  secret `CLAUDE_CODE_OAUTH_TOKEN`).
- **Not built yet:** a fully unattended GitHub queue (label an issue, Claude
  opens the PR, Claude fixes Codex's review comments). A draft workflow exists
  locally but is not committed.
