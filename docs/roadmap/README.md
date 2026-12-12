# Product roadmap Stages 13–20

After repository Stage 15 (investment holdings), the owner set a product
roadmap of eight stages. Their numbers overlap with repository stage numbers,
so they are always called **roadmap Stage N**. Their reports are archived in
[../archive/release-1.0/](../archive/release-1.0/).

| Roadmap stage | Theme | Builds on (repository stages) | Report |
|---|---|---|---|
| 13 | Import / data portability | 6 (CSV import), 11 (backup), 12 (CSV export) | [STAGE13_IMPORT_REPORT.md](../archive/release-1.0/STAGE13_IMPORT_REPORT.md) |
| 14 | Reporting & analytics | 10 (Overview), 14 (spending reports) | [STAGE14_REPORTING_REPORT.md](../archive/release-1.0/STAGE14_REPORTING_REPORT.md) |
| 15 | Planning & projections | 8 (budget), 9 (goals) | [STAGE15_PLANNING_REPORT.md](../archive/release-1.0/STAGE15_PLANNING_REPORT.md) |
| 16 | Investment tracking | 15 (holdings) | [STAGE16_INVESTMENTS_REPORT.md](../archive/release-1.0/STAGE16_INVESTMENTS_REPORT.md) |
| 17 | Dashboard / finance overview | 10 (Overview) | [STAGE17_DASHBOARD_REPORT.md](../archive/release-1.0/STAGE17_DASHBOARD_REPORT.md) |
| 18 | AI financial assistant | — (AI_ARCHITECTURE provider seam) | [STAGE18_ASSISTANT_REPORT.md](../archive/release-1.0/STAGE18_ASSISTANT_REPORT.md) |
| 19 | UX / design-system polish | 4 (design system) | [STAGE19_UX_REPORT.md](../archive/release-1.0/STAGE19_UX_REPORT.md) |
| 20 | Production hardening / release | all | [STAGE20_RELEASE_REPORT.md](../archive/release-1.0/STAGE20_RELEASE_REPORT.md) |

**All eight roadmap stages are complete.** The release checklist is in
[STAGE20_RELEASE_REPORT.md](../archive/release-1.0/STAGE20_RELEASE_REPORT.md) and the security and
privacy review in [../SECURITY_PRIVACY_REVIEW.md](../SECURITY_PRIVACY_REVIEW.md).
The 1.0 release-candidate verification, including what still blocks
promotion, is in [RC1_VERIFICATION_REPORT.md](../archive/release-1.0/RC1_VERIFICATION_REPORT.md).

Repository reports `docs/archive/stages/STAGE13_REPORT.md`, `docs/archive/stages/STAGE14_REPORT.md` and
`docs/archive/stages/STAGE15_REPORT.md` keep their original meaning (PWA, spending reports,
holdings).

## After 1.0.0

Candidate next work is listed in [../NEXT_STAGES_PLAN.md](../NEXT_STAGES_PLAN.md).

- [CROSS_BROWSER_E2E.md](CROSS_BROWSER_E2E.md): the E2E suite in Firefox and WebKit (issue 131): Firefox passes; WebKit is blocked (no OPFS in Playwright's WebKit).
The earlier multi-phase Secure Sync plan (POST_1.0_REMAINING_WORK.md) was
superseded by the simple Google Drive sync and is archived in
[../archive/secure-sync/](../archive/secure-sync/).

How the app looks is defined only by the Meridian design system,
[meridian-ds/DESIGN.md](../../meridian-ds/DESIGN.md); design round 4 (PRs #153
and #154) was replaced by it. Rounds 2 and 3 are archived in
[../archive/design-rounds/](../archive/design-rounds/).

Post-1.0 features:

- [Receipt scanning](../archive/release-1.0/RECEIPT_SCANNING_REPORT.md) (2026-10-10).
