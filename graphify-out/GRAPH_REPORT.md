# Graph Report - Personal-Finance-App  (2026-12-08)

## Corpus Check
- Large corpus: 864 files · ~719,065 words. Semantic extraction will be expensive (many Claude tokens). Consider running on a subfolder.

## Summary
- 5687 nodes · 19071 edges · 230 communities (171 shown, 59 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 956 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- src/test/app: StoreProvider, OverviewProvider
- src/test/domain: state-reporter, performance.test
- src/test/persistence: errors, tab-lock
- src/components/ui: BudgetPage, MonthNav
- src/store: repositories, import-repository
- src/domain/ledger: query, ledger
- src/domain/budget: budget, errors
- src/store: backup, store
- src/app/transactions: TransactionsPage, ImportStatementPanel
- src/domain/goals: errors, large-fixture
- src/app/sync: SettingsPage, DataManagementPanel
- src/domain/planning: scenario, projection
- src/test/app: query, overview-performance.test
- src/app/transactions: commands, errors
- src/app/transactions: CapturedSpendingPanel, ReceiptScanPanel
- src/app/reports: ReportsPage, NetWorthPage
- src/persistence: transaction-ownership, oo1-connection
- e2e: helpers, budget.spec
- src/components/ui: GoalsPage, Dialog
- src/store: repositories, row-mapping
- src/persistence/browser: sahpool-open, fake-opfs
- src/app/overview: InvestmentsPage, OverviewPage
- src/import: types, csv
- src/persistence: schema, concurrent-transactions.test
- src/sync: engine, drive
- (root): package, capacitor.config
- docs/archive/design-rounds: capture-layout-follow-up, pwa-service-worker.test
- src/ai: openrouter, anthropic-receipt
- src/app/settings: data-management-ui.test, useDataManagement
- src/components/ui: RecurringItemDialog, Toast
- src/app/transactions: ImportCsvPanel, limits
- src/app/plan: PlanPage, commands
- src/test/sync: fake-drive, drive
- src/app/transactions: CategorySuggestions, AssistantPage
- src/sync: engine, state
- src/sync: google-auth, startup
- src/domain/money: errors, money
- docs/security: SYNC_DECISION, SYNC_ARCHITECTURE_OPTIONS
- src/app/assistant: engine, types
- src/app/transactions: AddScreen, AppShell
- src/components/charts: selectors, FinancialLineChart
- src/test/app: preferences, assistant-preferences.test
- src/viz: selectors, models
- src/sync: envelope, engine-replace-key-race.test
- src/app/overview: HomeParts, MobileHome
- android/app/src: GoogleAuthorizationPlugin, FileSavePlugin
- src/app/assistant: cloud, assistant-cloud.test
- src/app/investments: commands, useInvestments
- src/app/transactions: import-commands, import-history-focus.test
- src/app/theme: accent, text-size
- src/store: repositories, errors
- docs: SECURITY_PRIVACY_REVIEW, CURRENT_STATE
- .github/workflows: claude
- src/app/transactions: query, export
- docs/archive/plans: VISUALIZATION_ARCHITECTURE, CONTEXT
- src/capture: native, captured-spending-ui.test
- (root): ARCHITECTURE, PRODUCT
- src/test/app: query, plan-category-spending.test
- src/domain/recurring: recurring, recurring.test
- src/domain/ledger: errors, calendar-date
- src/receipts: file, reading
- src/sync: recovery-code, engine-replace-key.test
- docs/archive/design-rounds: PROPOSED_DESIGN_SYSTEM, DESIGN_ROUND_3_REDESIGN
- docs/archive/stages: STAGE6_REPORT, BROWSER_MATRIX_RESULTS
- src/ai: chat.test, chat
- src/ai: settings, providers
- src/capture: alerts, alerts.test
- src/domain/investments: errors, valuation
- (root): tsconfig.app
- docs: AGENT_RUNBOOK, AGENTS
- src/app/transactions: TransactionForm, money
- src/domain/ledger: historical, duplicates
- src/ai: settings, ai-providers-ui.test
- src/test/store: fixtures, backup.test
- android/app/src: CaptureNotificationTextTest, CaptureNotificationsTest
- e2e: fake-google, recurring-bills.spec
- src/test/sync: engine.test, state
- (root): tsconfig.e2e
- docs/architecture: FINANCIAL_ENGINE, DATABASE
- docs/archive/stages: STAGE8_REPORT, STAGE9_REPORT
- src/app/pwa: lifecycle
- src/app/transactions: import-preferences, csv
- src/test/app: receipt-scan-ui.test, ReceiptScanPanel
- (root): tsconfig.node
- android/app/src: CaptureQueue, CaptureNotifications
- (root): CHANGELOG, 2026-10-09T09-08-43Z__src-app
- e2e: browser-matrix-helpers, browser-matrix.spec
- src/app: App, InvestmentsRoute
- src/app/net-worth: useNetWorth, net-worth-ui.test
- android/app/src: NotificationCaptureListener, CaptureQueue
- src/app/pwa: lifecycle, PwaStatus
- src/test/persistence: sahpool-install-sim
- src/domain/investments: quantity, unit-price
- src/app/store: boot, state-reporter
- src/test/store: investments.test, holdings.test
- android/app/src: NotificationCapturePlugin
- LogoFiles: Meridian Icon System Board, meridian-mark
- src/persistence/browser: sahpool-install-guard, sahpool-install-guard.test
- src/app/transactions: category-suggestions, category-suggestions.test
- src/import: ofx, ImportStatementPanel
- src/sync: drive
- src/test/viz: selectors.test, charts.test
- src/test/ui: tokens.test
- docs/archive/design-rounds: capture-android
- docs/archive/design-rounds: DESIGN_AUDIT, ROOT_CAUSE_ANALYSIS
- docs/security: index, OFL-inter
- .github/workflows: ci
- .github/workflows: ci (2)
- src/test/security: headers, android-csp.test
- src/domain/investments: performance, holding
- src/store: write-observer, connection
- src/test/app: transactions-ui.test, repositories
- docs/archive/design-rounds: DESIGN_ROUND_2_CONTINUATION, PHONE_DECLUTTER_2026-11-05
- docs/archive/secure-sync: ENCRYPTED_BACKUP_FORMAT, SECURE_SYNC_PHASE0_DESIGN
- docs/archive/stages: STAGE10_REPORT, SAVINGS_GOALS_REPORT
- src/app/shell: nav, loading-screens.test
- src/test/audit: stage10-financial-audit.test, calendar-date
- android/app/src: MainActivity
- src/test/app: pwa-lifecycle.test, lifecycle
- src/domain/investments: scaled-decimal, quantity
- src/security: style-singleton, inline-style-guard.test
- src/test/app: category-suggestions-ui.test
- meridian-ds: DESIGN, UX_RULES
- docs/archive/audits: CODEBASE_BUG_HUNT_2026-10-10, STAGE12_LEDGER_CSV_EXPORT_PLAN
- e2e: import.spec, receipts.spec
- .github/ISSUE_TEMPLATE: agent-task
- docs/archive/audits: SECURITY_SWEEP_2026-10-14, PHONE_DECLUTTER_2026-11-05
- docs/archive/release-1.0: STAGE19_UX_REPORT, INDEPENDENT_RELEASE_VERIFICATION
- docs/archive/stages: DESIGN_SYSTEM_FOUNDATION_REPORT, STAGE12_REPORT
- docs/archive/stages: STAGE1B_REPORT, STAGE15_REPORT
- docs/drafts: agent-implement.draft
- .github/workflows: android-release
- src/pwa: vite-plugin, pwa-vite-plugin.test
- android/app/src: CaptureNotificationText, CurrencyAmountFilter
- docs/archive/secure-sync: capabilities
- .impeccable/critique: 2026-09-30T09-03-48Z__src-app, AGENTS
- docs/archive/secure-sync: SECURE_SYNC_PROTOCOL, INDEPENDENT_RELEASE_VERIFICATION
- docs/archive/release-1.0: STAGE15_PLANNING_REPORT, STAGE16_INVESTMENTS_REPORT
- docs/archive/stages: DESIGN_DIRECTIONS, REFERENCES
- docs/drafts: agent-implement.draft (2)
- e2e: pwa-offline.spec, helpers
- e2e: investments.spec
- (root): package
- src/test/ai: settings.test
- src/test/store: import-detach.test
- docs/architecture: SYNC_KEY_REPLACEMENT, CURRENT_STATE
- docs/archive/stages: PERSISTENCE_SPIKE_REPORT, STAGE13_REPORT
- docs/drafts: agent-implement.draft (3)
- .github/workflows: android-release (2)
- .github/workflows: android-release (3)
- src/test/app: error-boundary.test, ErrorBoundary
- src/test/app: pwa-lifecycle.test, lifecycle (2)
- src/security: inline-style-guard
- docs/archive: CURRENT_STATE_HISTORY, STAGE12_LEDGER_CSV_EXPORT_PLAN
- docs/archive/plans: STAGE15_INVESTMENT_HOLDINGS_PLAN, STAGE15_PLANNING_REPORT
- docs/archive/release-1.0: STAGE18_ASSISTANT_REPORT, STAGE17_DASHBOARD_REPORT
- docs/archive/release-1.0: RC1_VERIFICATION_REPORT, RECEIPT_SCANNING_REPORT
- docs/drafts: agent-implement.draft (4)
- .github/workflows: android-release (4)
- src/app/pwa: lifecycle, pwa-lifecycle.test
- src/app/transactions: useLedgerShortcuts
- src/capture: native
- src/test/app: mobile-home.test
- docs/archive/plans: STAGE13_PWA_OFFLINE_PRODUCTIZATION_PLAN, DESIGN_ROUND_3_REDESIGN
- docs/archive/plans: STAGE15_INVESTMENT_HOLDINGS_PLAN, STAGE16_INVESTMENTS_REPORT
- docs/archive/release-1.0: STAGE13_IMPORT_REPORT, RECEIPT_SCANNING_REPORT
- docs/archive/secure-sync: POST_1.0_REMAINING_WORK, README
- docs/archive/stages: DESIGN_DIRECTIONS, REFERENCES (2)
- docs/archive/stages: PRODUCTION_PERSISTENCE_REPORT, RISK_REGISTER
- docs/archive/stages: PERSISTENCE_SPIKE_REPORT, PRODUCTION_PERSISTENCE_REPORT
- docs/archive/stages: RISK_REGISTER, STAGE05_REPORT
- src/test/app: pwa-lifecycle.test, lifecycle (3)
- src/test/app: budget-ui.test
- src/test/persistence: sahpool-install-sim (2)
- docs/drafts: agent-implement.draft (5)
- scripts: regenerate-android-assets
- (root): vercel
- docs/archive/secure-sync: POST_1.0_REMAINING_WORK, SECURE_SYNC_PLAN
- docs/archive/stages: STAGE1A_REPORT, PERSISTENCE_SPIKE_REPORT
- docs/archive/stages: STAGE7_REPORT, STAGE8_REPORT
- docs/drafts: agent-implement.draft (6)
- .github/workflows: ci (3)
- src/security: aria-hidden, aria-hidden.test
- src/app/pwa: lifecycle (2)
- src/app/store: data-revision
- src/test/app: net-worth-ui.test
- src/test/app: overview-ui.test
- src/test/app: reports-ui.test
- docs/drafts: agent-implement.draft (7)
- .github/workflows: ci (4)
- src/pwa: service-worker.template
- src/test/ui: scroll-region.test
- docs/archive/release-1.0: STAGE14_REPORTING_REPORT
- docs/archive/secure-sync: SECURE_SYNC_PHASE0_DESIGN, SECURE_SYNC_PROTOCOL
- src: vite-env.d
- (root): tsconfig
- docs/archive/release-1.0: STAGE13_IMPORT_REPORT, SECURE_SYNC_STATE_INVENTORY
- docs/archive/secure-sync: ENCRYPTED_BACKUP_PLAN
- docs/archive/stages: STAGE10_REPORT, STAGE11_REPORT
- docs/archive/stages: STAGE1A_REPORT, STAGE1B_REPORT
- docs/security: CROSS_DEVICE_THREAT_MODEL, E2EE_KEY_MANAGEMENT
- .impeccable/critique: 2026-09-30T09-03-48Z__src-app, 2026-10-09T09-08-43Z__src-app
- .impeccable/critique: 2026-09-30T09-03-48Z__src-app, 2026-10-09T09-08-43Z__src-app (2)
- .impeccable/critique: 2026-09-30T09-03-48Z__src-app, 2026-10-09T09-08-43Z__src-app (3)
- docs/archive/release-1.0: INDEPENDENT_RELEASE_VERIFICATION
- docs/archive/release-1.0: RECEIPT_SCANNING_REPORT
- docs/archive/release-1.0: STAGE13_IMPORT_REPORT
- docs/archive/release-1.0: STAGE14_REPORTING_REPORT (2)
- docs/archive/release-1.0: STAGE15_PLANNING_REPORT
- docs/archive/release-1.0: STAGE16_INVESTMENTS_REPORT
- docs/archive/release-1.0: STAGE17_DASHBOARD_REPORT
- docs/archive/release-1.0: STAGE18_ASSISTANT_REPORT
- docs/archive/release-1.0: STAGE19_UX_REPORT
- docs/archive/release-1.0: STAGE20_RELEASE_REPORT
- docs/archive/stages: STAGE12_REPORT
- docs/archive/stages: STAGE13_REPORT
- docs/archive/stages: STAGE14_REPORT
- docs/archive/stages: STAGE15_REPORT
- docs/archive/stages: STAGE5_REPORT

## God Nodes (most connected - your core abstractions)
1. `Money` - 345 edges
2. `vitest` - 222 edges
3. `createMemoryStore()` - 176 edges
4. `Store` - 169 edges
5. `createAccount()` - 166 edges
6. `createTransaction()` - 166 edges
7. `Month` - 133 edges
8. `react` - 127 edges
9. `Button` - 119 edges
10. `useIsPhone()` - 109 edges

## Surprising Connections (you probably didn't know these)
- `App-private capture queue (SharedPreferences), reviewed before ledger` --semantically_similar_to--> `Rule: AI output never lands unreviewed (per-item review or ai_log)`  [INFERRED] [semantically similar]
  docs/ANDROID_APP.md → AGENTS.md
- `Data flow: command write path, derived read path` --semantically_similar_to--> `Rule: balances are derived from transactions`  [INFERRED] [semantically similar]
  docs/architecture/ARCHITECTURE.md → AGENTS.md
- `Permanent controls (repo is source of truth, invariants outrank convenience)` --semantically_similar_to--> `Tested invariants: transfers, splits, pending, provenance, import dedupe`  [INFERRED] [semantically similar]
  docs/AGENT_RUNBOOK.md → AGENTS.md
- `Rule: AI output never lands unreviewed (per-item review or ai_log)` --semantically_similar_to--> `AI principles: local-first, never silently sent, suggestion layer, auditable`  [INFERRED] [semantically similar]
  AGENTS.md → docs/architecture/AI_ARCHITECTURE.md
- `When to stop and ask (schema, dependency, network host, money semantics)` --semantically_similar_to--> `Stop conditions (baseline mismatch, unapproved decision, failed repairs)`  [INFERRED] [semantically similar]
  AGENTS.md → docs/DEVELOPMENT_WORKFLOW.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Budget UI route/hook/query/command layering** — docs_archive_stages_stage8_report_budget_page, docs_archive_stages_stage8_report_use_budget, docs_archive_stages_stage8_report_load_budget_month, docs_archive_stages_stage8_report_budget_commands, docs_archive_stages_stage8_report_spending_query [EXTRACTED 1.00]
- **Google Drive encrypted sync pipeline** — docs_security_sync_decision_engine, docs_security_sync_decision_envelope, docs_security_sync_decision_recovery_code, docs_security_sync_decision_device_state, docs_security_sync_decision_google_auth [EXTRACTED 1.00]
- **Icon system board deliverables: app, Android, web/PWA, lockup, one-colour** — logofiles_meridian_icon_system_board_app_icon, logofiles_meridian_icon_system_board_android_adaptive_icons, logofiles_meridian_icon_system_board_web_and_pwa_icons, logofiles_meridian_icon_system_board_horizontal_lockup, logofiles_meridian_icon_system_board_one_colour_versions [EXTRACTED 1.00]
- **Meridian SVG logo variants sharing one mark geometry** — meridian_ds_logo_meridian_icon_dark, meridian_ds_logo_meridian_icon_light, meridian_ds_logo_meridian_mark, meridian_ds_logo_meridian_mark_mono [EXTRACTED 1.00]
- **November 2026 design audit document set** — docs_archive_design_rounds_audit_2026_11_18_design_audit, docs_archive_design_rounds_audit_2026_11_18_evidence, docs_archive_design_rounds_audit_2026_11_18_proposed_design_system, docs_archive_design_rounds_audit_2026_11_18_redesign_plan, docs_archive_design_rounds_audit_2026_11_18_root_cause_analysis [EXTRACTED 1.00]
- **1.0.0-rc.1 release verification and repair chain** — docs_archive_release_1_0_stage20_release_report, docs_archive_release_1_0_rc1_verification_report, docs_archive_release_1_0_independent_release_verification [EXTRACTED 1.00]
- **Roadmap Stages 13-20 completion reports** — docs_archive_release_1_0_stage13_import_report, docs_archive_release_1_0_stage14_reporting_report, docs_archive_release_1_0_stage15_planning_report, docs_archive_release_1_0_stage16_investments_report, docs_archive_release_1_0_stage17_dashboard_report, docs_archive_release_1_0_stage18_assistant_report, docs_archive_release_1_0_stage19_ux_report, docs_archive_release_1_0_stage20_release_report [EXTRACTED 1.00]
- **Secure sync investigation document set** — docs_security_sync_security_review, docs_security_cross_device_threat_model, docs_security_e2ee_key_management, docs_security_sync_conflict_model, docs_security_sync_architecture_options [EXTRACTED 1.00]
- **Secure Sync Phase 0 document package** — docs_archive_secure_sync_secure_sync_phase0_design, docs_archive_secure_sync_secure_sync_protocol, docs_archive_secure_sync_secure_sync_state_inventory, docs_archive_secure_sync_secure_sync_phase0_verification, docs_archive_secure_sync_research_readme, docs_archive_secure_sync_secure_sync_plan [EXTRACTED 1.00]
- **Sync key replacement race analysis and fence design** — docs_architecture_sync_key_replacement_race_upload, docs_architecture_sync_key_replacement_race_conflict_copy, docs_architecture_sync_key_replacement_fence, docs_architecture_sync_key_replacement_intent_file [EXTRACTED 1.00]
- **Local data ownership surfaces (backup, restore, CSV export, offline)** — docs_archive_stages_stage11_report_backup_export, docs_archive_stages_stage11_report_validated_restore, docs_archive_stages_stage12_report_csv_export, docs_archive_stages_stage13_report_service_worker [INFERRED 0.75]
- **Agent task delivery and verification process** — docs_agent_workflow_the_loop, docs_agent_runbook_one_stage_procedure, docs_development_workflow_lifecycle, docs_verification_protocol_procedure [INFERRED 0.85]
- **AI data-safety guardrails (review, consent, keys, audit log)** — agents_ai_output_review_rule, docs_architecture_ai_architecture_principles, docs_architecture_ai_architecture_consent, docs_architecture_ai_architecture_ai_log, docs_security_privacy_review_ai_keys [INFERRED 0.85]
- **Successive design rounds shaping Meridian UI** — docs_archive_design_rounds_design_round_2_continuation, docs_archive_design_rounds_design_round_3_redesign, docs_archive_design_rounds_phone_declutter_2026_11_05, docs_archive_design_rounds_sidebar_and_motion_plan, docs_archive_design_rounds_audit_2026_10_25 [INFERRED 0.85]
- **SQLite-WASM/OPFS persistence stack** — docs_archive_stages_persistence_spike_report_sqlite_wasm_opfs, docs_archive_stages_persistence_spike_report_db_worker, docs_archive_stages_persistence_spike_report_int64_money_storage, docs_archive_stages_production_persistence_report_store_boundary, docs_archive_stages_persistence_spike_report_user_version_migrations [INFERRED 0.85]
- **Pure domain engines built on exact Money** — docs_archive_stages_stage1a_report_money_bigint, docs_archive_stages_stage1b_report_ledger_engine, docs_archive_stages_stage1c_report_budget_engine, docs_archive_stages_savings_goals_report_explicit_contributions [INFERRED 0.85]
- **Locked stage implementation contracts (Stages 10, 12, 13, 14)** — docs_archive_plans_2026_09_19_214049_stage10_financial_read_models_overview, docs_archive_plans_stage12_ledger_csv_export_plan, docs_archive_plans_stage13_pwa_offline_productization_plan, docs_archive_plans_stage14_reports_plan [INFERRED 0.85]

## Communities (230 total, 59 thin omitted)

### Community 0 - "src/test/app: StoreProvider, OverviewProvider"
Cohesion: 0.03
Nodes (163): react-router, @testing-library/react, @testing-library/user-event, vitest, GoalsRoute(), GoalsRouteProps, InvestmentsRoute(), asError() (+155 more)

### Community 1 - "src/test/domain: state-reporter, performance.test"
Cohesion: 0.03
Nodes (121): MarketNetWorth, PlanFolds, SEED_HOSTS, seedAllowedOn(), PORTFOLIO_MONTHS, seedPortfolio(), usd(), activeSeedKind() (+113 more)

### Community 2 - "src/test/persistence: errors, tab-lock"
Cohesion: 0.03
Nodes (64): DatabaseMissing(), IN_USE_COPY, StoreFailure(), StoreFailureProps, TechnicalDetails(), StoreRetry, openBrowserConnection(), acquireDatabaseTabLock() (+56 more)

### Community 3 - "src/components/ui: BudgetPage, MonthNav"
Cohesion: 0.04
Nodes (79): BudgetPage(), cover(), BudgetSheet(), displayRow(), PhoneRow(), POLICY_HINTS, POLICY_LABELS, RowEditor() (+71 more)

### Community 4 - "src/store: repositories, import-repository"
Cohesion: 0.04
Nodes (36): TransactionFormProps, Selection, Transaction, SqliteConnection, InvalidInputError, InvalidStoreStateError, PersistenceError, RecordNotFoundError (+28 more)

### Community 5 - "src/domain/ledger: query, ledger"
Cohesion: 0.03
Nodes (79): CategorySpendingContribution, categorySpendingTransactions(), uncategorizedSpendingTransactions(), marketNetWorth(), InvestmentAccountSection, InvestmentHoldingRow, compareAccounts(), DASHBOARD_FLOW_MONTHS (+71 more)

### Community 6 - "src/domain/budget: budget, errors"
Cohesion: 0.06
Nodes (73): copyAssignments(), undo(), coverAmount(), coverFromReady(), CoverInput, resetAssignment(), saveAssignment(), SaveAssignmentInput (+65 more)

### Community 7 - "src/store: backup, store"
Cohesion: 0.04
Nodes (79): BackupError, MoneyOutOfRangeError, INT64_MAX, INT64_MIN, asString(), BackupAssignment, BackupCategorizationProvenance, BackupCategorizationRule (+71 more)

### Community 8 - "src/app/transactions: TransactionsPage, ImportStatementPanel"
Cohesion: 0.04
Nodes (90): DateText(), downloadTextFile(), fileSave, FileSavePlugin, media(), NARROW_QUERY, PHONE_QUERY, useIsNarrow() (+82 more)

### Community 9 - "src/domain/goals: errors, large-fixture"
Cohesion: 0.05
Nodes (69): deleteContribution(), deleteGoal(), saveContribution(), saveGoal(), GoalContributionCurrencyMismatchError, GoalDeadlineImpossible, compareContributions(), compareText() (+61 more)

### Community 10 - "src/app/sync: SettingsPage, DataManagementPanel"
Cohesion: 0.04
Nodes (71): react, formatDate(), formatShortMonth(), MONTH_NAMES, monthName(), submit(), ADD_LABEL, FormBlock() (+63 more)

### Community 11 - "src/domain/planning: scenario, projection"
Cohesion: 0.05
Nodes (74): createScenario(), deleteScenario(), EventForm, fieldFor(), newId(), parseAmount(), parsePercent(), parseYears() (+66 more)

### Community 12 - "src/test/app: query, overview-performance.test"
Cohesion: 0.05
Nodes (68): loadBudgetMonth(), availabilityPulse(), loadGoals(), loadInvestments(), priceRow(), AccountPeriodDelta, compareAccounts(), loadNetWorth() (+60 more)

### Community 13 - "src/app/transactions: commands, errors"
Cohesion: 0.06
Nodes (63): confirmBill(), itemDueOn(), skipBill(), act(), applyCategorizationRules(), CategorizePlan, categorizeTransaction(), RuleApplicationResult (+55 more)

### Community 14 - "src/app/transactions: CapturedSpendingPanel, ReceiptScanPanel"
Cohesion: 0.05
Nodes (67): useAiSettings(), ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_OPTIONS, AiProvidersPanel(), KeyEntry(), modelLabel(), OpenRouterModelPicker(), AccountSetup() (+59 more)

### Community 15 - "src/app/reports: ReportsPage, NetWorthPage"
Cohesion: 0.07
Nodes (66): BudgetRoute(), gotoCurrentMonth(), formatMonthLabel(), MONTH_NAMES, monthStatusLine(), InvestmentsPage(), AccountDeltas(), dateLabel() (+58 more)

### Community 16 - "src/persistence: transaction-ownership, oo1-connection"
Cohesion: 0.06
Nodes (12): WorkerSqliteConnection, SqlRow, SqlValue, Oo1SqliteConnection, toSqlValue(), Boundary, RawSqlOps, runOwned() (+4 more)

### Community 17 - "e2e: helpers, budget.spec"
Cohesion: 0.05
Nodes (23): Proposed non-blocking Firefox CI job, ROUTES, openSettings(), CORS, AXE_TAGS, goBudget(), portfolioBudget(), ROUTES (+15 more)

### Community 18 - "src/components/ui: GoalsPage, Dialog"
Cohesion: 0.05
Nodes (58): accountLabel(), categoryLabel(), ContributionEditor(), ContributionFormState, editContributionForm(), editGoalForm(), emptyContributionForm(), emptyGoalForm() (+50 more)

### Community 19 - "src/store: repositories, row-mapping"
Cohesion: 0.07
Nodes (48): CategorizationOrigin, CategorizationProvenance, fold(), toMoneyMap(), toMoneyMapMagnitude(), toMoneyMapNegated(), RecurringItem, InvalidStoredValueError (+40 more)

### Community 20 - "src/persistence/browser: sahpool-open, fake-opfs"
Cohesion: 0.05
Nodes (47): @sqlite.org/sqlite-wasm@^3.53.0-build1, @sqlite.org/sqlite-wasm, classifyError(), handle(), init(), missingOpfsApis(), queue, refuseEmpty() (+39 more)

### Community 21 - "src/app/overview: InvestmentsPage, OverviewPage"
Cohesion: 0.08
Nodes (60): accountTypeLabel(), GoalCard(), goalStatus(), Summary(), AccountFlows(), AccountSection(), FieldErrors, fieldProps() (+52 more)

### Community 22 - "src/import: types, csv"
Cohesion: 0.08
Nodes (62): rowStatus(), DEFAULT_CURRENCY, assertSymbolCurrency(), buildCsvImportPreview(), CSV_ADAPTER_VERSION, CSV_AMOUNT_FORMATS, CSV_DATE_FORMATS, CsvImportPreview (+54 more)

### Community 23 - "src/persistence: schema, concurrent-transactions.test"
Cohesion: 0.07
Nodes (48): Listener, DatabaseTooNewError, MigrationError, Migration, MIGRATIONS, runMigrations(), SCHEMA_VERSION, getSqlite3() (+40 more)

### Community 24 - "src/sync: engine, drive"
Cohesion: 0.13
Nodes (6): DriveApi, ReplacementWaitingError, SyncDataSource, SyncEngine, VaultKeys, failingDeletes()

### Community 25 - "(root): package, capacitor.config"
Cohesion: 0.05
Nodes (50): config, dependencies, @anthropic-ai/sdk@^0.128.0, @capacitor/core@^8.5.3, lucide-react@^1.38.0, @radix-ui/react-dropdown-menu@2.2.1, @radix-ui/react-popover@1.3.1, @radix-ui/react-select@2.4.1 (+42 more)

### Community 26 - "docs/archive/design-rounds: capture-layout-follow-up, pwa-service-worker.test"
Cohesion: 0.05
Nodes (36): audit(), {chromium}, fs, path, shot(), budget, capture(), {chromium} (+28 more)

### Community 27 - "src/ai: openrouter, anthropic-receipt"
Cohesion: 0.10
Nodes (35): AnthropicReceiptClient, AnthropicReceiptOptions, buildAnthropicReceiptRequest(), defaultClient(), describeError(), fileBlock(), readReceiptWithAnthropic(), buildOpenRouterReceiptRequest() (+27 more)

### Community 28 - "src/app/settings: data-management-ui.test, useDataManagement"
Cohesion: 0.07
Nodes (33): recordBackupDownloaded(), backupFilename(), BackupSummary, BackupSummaryCounts, describeBackup(), LEGACY_FORMAT_VERSION, OPTIONAL_COLLECTIONS, errorText() (+25 more)

### Community 29 - "src/components/ui: RecurringItemDialog, Toast"
Cohesion: 0.08
Nodes (28): FieldName, FREQUENCY_LABELS, RecurringItemDialog(), RecurringItemDialogProps, RecurringSeed, seedFromItem(), BillFacts(), UpcomingBillsList() (+20 more)

### Community 30 - "src/app/transactions: ImportCsvPanel, limits"
Cohesion: 0.08
Nodes (38): commitCsvImport, createCsvImportPreview(), CsvImportApplicationPreview, undoCsvImport, AMOUNT_FORMAT_LABELS, DATE_FORMAT_LABELS, DELIMITERS, EMPTY_MAPPING (+30 more)

### Community 31 - "src/app/plan: PlanPage, commands"
Cohesion: 0.08
Nodes (34): lucide-react, ActionButton, ActionButtonProps, categoryChangeTotal(), categoryPlanAmountText(), formatPercentInput(), formFromScenario(), withoutEvent() (+26 more)

### Community 32 - "src/test/sync: fake-drive, drive"
Cohesion: 0.10
Nodes (18): CONFLICT_FILE_PREFIX, DriveError, DriveErrorKind, DriveFile, DriveRevision, FetchLike, GoogleDriveOptions, LOCK_FILE_PREFIX (+10 more)

### Community 33 - "src/app/transactions: CategorySuggestions, AssistantPage"
Cohesion: 0.08
Nodes (33): AiProviderDetails(), AssistantPage(), onKeyDown(), submit(), FactCard(), nextStep(), ProviderSettings(), Reply() (+25 more)

### Community 34 - "src/sync: engine, state"
Cohesion: 0.07
Nodes (29): useDataInvalidation(), describe(), reopenListeners, SyncConflictDialog(), SyncContext, SyncContextValue, ConflictCopy, counts() (+21 more)

### Community 35 - "src/sync: google-auth, startup"
Cohesion: 0.10
Nodes (33): googleReachable(), prepareSync(), startupCallback, takeStartupCallback(), SyncProvider(), fetchGoogleEmail(), ALLOWED_SCOPES, authorizeNative() (+25 more)

### Community 36 - "src/domain/money: errors, money"
Cohesion: 0.10
Nodes (20): CreateAccountInput, allocateMagnitude(), toNonNegativeIntegerWeight(), assertValidCurrency(), CurrencyCode, TWO_DECIMAL_CURRENCIES, AllocationError, CurrencyMismatchError (+12 more)

### Community 37 - "docs/security: SYNC_DECISION, SYNC_ARCHITECTURE_OPTIONS"
Cohesion: 0.06
Nodes (42): Backup format 2 with import provenance, Cross-device threat model, TM-012 metadata correlation by provider, TM-010 publisher/build compromise, TM-002 replay/rollback/fork by malicious service, Confidential remote storage with untrusted server, E2EE key-management direction, Standalone encrypted-backup proposal (+34 more)

### Community 38 - "src/app/assistant: engine, types"
Cohesion: 0.13
Nodes (38): afford(), answerLocally(), budget(), BUILT_IN_PROVIDER, comparison(), detectIntent(), goals(), help() (+30 more)

### Community 39 - "src/app/transactions: AddScreen, AppShell"
Cohesion: 0.07
Nodes (29): ADD_TRANSACTION_STATE, AppShellProps, BrandMark(), isTextEntry(), NavList(), NON_TEXT_INPUTS, PhoneTabs(), useTextEntryFocus() (+21 more)

### Community 40 - "src/components/charts: selectors, FinancialLineChart"
Cohesion: 0.11
Nodes (27): CashFlowChart(), CashFlowChartProps, pct(), SERIES, ChartDataTable(), ChartDataTableProps, CompositionBarProps, CompositionItem (+19 more)

### Community 41 - "src/test/app: preferences, assistant-preferences.test"
Cohesion: 0.08
Nodes (23): ANTHROPIC_MODELS, AI_REMEMBERED_KEYS_KEY, AI_SESSION_KEY, StorageAccess, browserStorage, LEGACY_MODELS, LEGACY_SESSION_KEY, LEGACY_SETTINGS_KEY (+15 more)

### Community 42 - "src/viz: selectors, models"
Cohesion: 0.09
Nodes (34): NetWorthModel, ReportsModel, MoneyBarProps, percent(), item(), usd(), CategorySeries, CategorySeriesItem (+26 more)

### Community 43 - "src/sync: envelope, engine-replace-key-race.test"
Cohesion: 0.10
Nodes (29): BackupData, LOCK_TIMEOUT_MS, deriveVaultKeys(), ENVELOPE_FORMAT, EnvelopeError, EnvelopeErrorCode, envelopeKeyMatches(), hkdf() (+21 more)

### Community 44 - "src/app/overview: HomeParts, MobileHome"
Cohesion: 0.11
Nodes (29): dailyAllowance(), CountUpRecord, DonutSlice, enterIndex(), greetingFor(), localDay(), MeridianMark(), NetWorthHero() (+21 more)

### Community 46 - "src/app/assistant: cloud, assistant-cloud.test"
Cohesion: 0.12
Nodes (26): ChatMessage, AiReadiness, aiSettingsStore(), askCloud(), assistantContext(), AssistantTurn, buildAssistantInput(), MAX_HISTORY_TURNS (+18 more)

### Community 47 - "src/app/investments: commands, useInvestments"
Cohesion: 0.12
Nodes (20): deleteHolding(), deletePrice(), HoldingInput, InvestmentField, InvestmentInputError, newId(), parseCostBasis(), parsePrice() (+12 more)

### Community 48 - "src/app/transactions: import-commands, import-history-focus.test"
Cohesion: 0.09
Nodes (27): commitImport(), createOfxImportPreview(), createQifImportPreview(), defaults, formatName(), ImportHistoryItem, ImportProviders, listImportHistory() (+19 more)

### Community 49 - "src/app/theme: accent, text-size"
Cohesion: 0.14
Nodes (18): rootElement, ACCENT_KEY, ACCENT_OPTIONS, AccentPreference, applyAccentPreference(), DEFAULT_ACCENT, isAccentPreference(), readAccentPreference() (+10 more)

### Community 50 - "src/store: repositories, errors"
Cohesion: 0.13
Nodes (9): BulkBarProps, ReceiptDuplicateChoiceProps, Category, CategorizationRule, DuplicateRecordError, CategorizationRuleRepository, CategoryRepository, SqliteCategorizationRuleRepository (+1 more)

### Community 51 - "docs: SECURITY_PRIVACY_REVIEW, CURRENT_STATE"
Cohesion: 0.09
Nodes (27): Settings sync and backup status with 30-day backup reminder (#121), CURRENT_STATE.md (what is on main, verified, known issues), Android 1.5.1 signed APK (tag v1.5.1, Obtainium), Assistant uses shared AI providers (2026-10-17), Bug hunt 2026-10-10: all P1/P2 findings fixed, Not verified: real AI provider reads, phone camera capture, crypto review of sync, 2026-12-02 repo cleanup: finished docs moved to docs/archive, Security sweep 2026-10-14 (S-04 and S-08 accepted) (+19 more)

### Community 52 - ".github/workflows: claude"
Cohesion: 0.07
Nodes (28): if, permissions, runs-on, steps, types, types, jobs, claude (+20 more)

### Community 53 - "src/app/transactions: query, export"
Cohesion: 0.10
Nodes (26): baseRow(), csvCell(), ExportRow, exportRows(), LEDGER_CSV_HEADER, LedgerCsvInput, serializeLedgerCsv(), serializeRow() (+18 more)

### Community 54 - "docs/archive/plans: VISUALIZATION_ARCHITECTURE, CONTEXT"
Cohesion: 0.11
Nodes (27): Visualization Architecture doc, Chart performance guidelines (memoize, downsample at adapter, canvas threshold), Graphify is a codebase knowledge-graph tool, not a chart renderer, lineChartGeometry / barGeometry sole Money-to-number points, Visualization-neutral models (MoneyTimeSeries, CategorySeries, etc.), Visualization primitive library (custom SVG, no chart library), CategorySeries Stage 14 refinement (signed net spending, no share), Decision: Budget treats net-refund month as positive spending vs signed net elsewhere (+19 more)

### Community 55 - "src/capture: native, captured-spending-ui.test"
Cohesion: 0.10
Nodes (16): CaptureNotificationNavigation(), CapturedSpendingPanelProps, CARD_ACCOUNTS_KEY, CapturedAlert, sourceForPackage(), CaptureQueue, CaptureStatus, nativeCaptureQueue (+8 more)

### Community 56 - "(root): ARCHITECTURE, PRODUCT"
Cohesion: 0.11
Nodes (22): AGENTS.md (instructions for coding agents), CLAUDE.md (imports AGENTS.md), AI architecture (local and cloud AI), ai_log audit trail for AI decisions that land on data, Category suggestions (first AI output that writes a category), AIProvider seam (local-webgpu, local-server, cloud, null), Architecture: system, modules, navigation, journeys, stack, Data flow: command write path, derived read path (+14 more)

### Community 57 - "src/test/app: query, plan-category-spending.test"
Cohesion: 0.11
Nodes (20): CASH_TYPES, CategorySpendingRow, DEBT_TYPES, draftScenario(), loadPlan(), PlanBaseline, PlanComparisonRow, projectScenario() (+12 more)

### Community 58 - "src/domain/recurring: recurring, recurring.test"
Cohesion: 0.19
Nodes (22): save(), UpcomingBillsListProps, addDays(), advance(), bySchedule(), createRecurringItem(), CreateRecurringItemInput, daysInMonth() (+14 more)

### Community 59 - "src/domain/ledger: errors, calendar-date"
Cohesion: 0.16
Nodes (11): DuplicateAccountIdError, DuplicateTransactionIdError, IncompatibleCurrencyError, InvalidAccountError, InvalidDateError, InvalidSplitError, InvalidTransactionError, InvalidTransferError (+3 more)

### Community 60 - "src/receipts: file, reading"
Cohesion: 0.15
Nodes (20): ReceiptDetails, blobToBase64(), bytesToBase64(), fitWithin(), isPdf(), MAX_IMAGE_FILE_BYTES, MAX_IMAGE_SIDE, MAX_PDF_FILE_BYTES (+12 more)

### Community 61 - "src/sync: recovery-code, engine-replace-key.test"
Cohesion: 0.14
Nodes (20): base32Decode(), base32Encode(), checksum(), CHECKSUM_LABEL, formatRecoveryCode(), generateVaultKey(), normalizeRecoveryCode(), parseRecoveryCode() (+12 more)

### Community 62 - "docs/archive/design-rounds: PROPOSED_DESIGN_SYSTEM, DESIGN_ROUND_3_REDESIGN"
Cohesion: 0.12
Nodes (24): Visual audit and design proposal (issue #82, Phase 0), Dark-only scope decision (2026-10-18) limits audit, Issue hypotheses vs round 3 resolution table, Finding: phone transaction rows ~170px tall, header actions uneven, Proposed design system (Account ledger), Account ledger direction (recommended), Alternative directions: Balance timeline and Monthly check-in, Shared component contracts (PageHeader, PeriodControl, Dialog, Sheet, Chart + Exact values) (+16 more)

### Community 63 - "docs/archive/stages: STAGE6_REPORT, BROWSER_MATRIX_RESULTS"
Cohesion: 0.08
Nodes (24): Stage 6 Report: Safe CSV Import, Locked CSV import policy (csv-v1), Deterministic dedupe identity, Pure CSV adapter (src/import), ImportCsvPanel five-step journey, ImportBatchRepository (commit/undo), Schema V4 import provenance tables, Manual deletion dead-ends batch undo (+16 more)

### Community 64 - "src/ai: chat.test, chat"
Cohesion: 0.11
Nodes (15): @anthropic-ai/sdk, AnthropicChatClient, buildAnthropicChatRequest(), buildOpenRouterChatRequest(), chatWithAnthropic(), chatWithOpenRouter(), defaultAnthropicClient(), describeAnthropicError() (+7 more)

### Community 65 - "src/ai: settings, providers"
Cohesion: 0.14
Nodes (17): isAiProviderId(), activeModel(), AI_PURPOSES, AI_SETTINGS_KEY, AiPurpose, browserStorage, consentKey(), createAiSettingsStore() (+9 more)

### Community 66 - "src/capture: alerts, alerts.test"
Cohesion: 0.16
Nodes (19): AlertSource, DBS_PACKAGES, Entry, exactTotal(), filterQueuedAlerts(), groupAlerts(), hasCurrencyAmount(), localDate() (+11 more)

### Community 67 - "src/domain/investments: errors, valuation"
Cohesion: 0.17
Nodes (16): HoldingValueOutOfRangeError, InvalidHoldingError, InvalidHoldingPriceError, InvalidQuantityError, InvestmentCurrencyMismatchError, InvestmentError, QUANTITY_SCALE, MAX_SCALED (+8 more)

### Community 68 - "(root): tsconfig.app"
Cohesion: 0.08
Nodes (24): compilerOptions, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleDetection (+16 more)

### Community 69 - "docs: AGENT_RUNBOOK, AGENTS"
Cohesion: 0.13
Nodes (19): Review guidelines for Codex (P0/P1 only), Agent Runbook (one-stage procedure), Finding classes: BLOCKER, REQUIRED, FOLLOW-UP, Model-cost policy: cheapest capable agent, escalate for risk, One-stage execution procedure (baseline, task, recon, plan, build, verify), Agent workflow (Orca + GitHub), Codex automatic PR review and @codex review, Orca CLI worktree agents (one-line prompt) (+11 more)

### Community 70 - "src/app/transactions: TransactionForm, money"
Cohesion: 0.14
Nodes (17): seedFromTransaction(), AmountEntry, amountFieldText(), Errors, isSignedEntry(), KIND_AMOUNT, KIND_OPTIONS, SingleKind (+9 more)

### Community 71 - "src/domain/ledger: historical, duplicates"
Cohesion: 0.13
Nodes (15): DrillParams, TransactionDraft, TransferDraft, FormCarryOver, CalendarDate, daysBetween(), AccountPoint, CreateTransactionInput (+7 more)

### Community 72 - "src/ai: settings, ai-providers-ui.test"
Cohesion: 0.15
Nodes (14): ChatDeps, ChatRequest, AiModel, AiProviderId, AiSettings, AiSettingsStore, AskCloudOptions, adoptLegacy() (+6 more)

### Community 73 - "src/test/store: fixtures, backup.test"
Cohesion: 0.17
Nodes (12): BACKUP_FORMAT_VERSION, freshStore(), freshStore(), seededStore(), acceptanceSeed(), essentialTypesSeed(), money(), seedStore() (+4 more)

### Community 74 - "android/app/src: CaptureNotificationTextTest, CaptureNotificationsTest"
Cohesion: 0.16
Nodes (3): CaptureNotificationsTest, CaptureNotificationTextTest, CurrencyAmountFilterTest

### Community 75 - "e2e: fake-google, recurring-bills.spec"
Cohesion: 0.12
Nodes (6): CORS, FakeFile, FakeGoogle, parseMultipart(), TODAY, signIn()

### Community 76 - "src/test/sync: engine.test, state"
Cohesion: 0.16
Nodes (15): MemorySyncStateStorage, makeEngine(), makeEngine(), setup(), device(), device(), addAccount(), Device (+7 more)

### Community 77 - "(root): tsconfig.e2e"
Cohesion: 0.09
Nodes (21): compilerOptions, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleDetection, moduleResolution (+13 more)

### Community 78 - "docs/architecture: FINANCIAL_ENGINE, DATABASE"
Cohesion: 0.15
Nodes (18): Schema v10 and backup format 6, Alert parsers (src/capture/alerts.ts) reading exact amounts via Money, Layers: UI over financial engine over store/import/AI adapters, Database: entities, schema, local-first storage, Entity model: Account, Transaction, Split, Category, Budget, Goal, Goals schema (V3): goals and goal_contributions, progress derived, Integer money columns, signed 64-bit range validated at adapter boundary, Financial engine (deep module) (+10 more)

### Community 79 - "docs/archive/stages: STAGE8_REPORT, STAGE9_REPORT"
Cohesion: 0.10
Nodes (19): saveAssignment / resetAssignment commands, BudgetPage / BudgetRoute, Spent drill-through auditability, loadBudgetMonth (query.ts), Net-then-magnitude spent rule (mixed-sign reconciliation), Rollover carry semantics (none/surplus_only/full), categorySpendingTransactions (spending-query.ts), Stale-month render gate (+11 more)

### Community 80 - "src/app/pwa: lifecycle"
Cohesion: 0.20
Nodes (3): errorMessage(), PwaLifecycleController, listener()

### Community 81 - "src/app/transactions: import-preferences, csv"
Cohesion: 0.16
Nodes (16): CsvPreviewRequest, CSV_MAPPINGS_KEY, headerSignature(), isStringOrUndefined(), loadSavedMapping(), readAll(), SavedCsvMapping, saveMapping() (+8 more)

### Community 82 - "src/test/app: receipt-scan-ui.test, ReceiptScanPanel"
Cohesion: 0.10
Nodes (11): LAST_RECEIPT_ACCOUNT_KEY, memoryStorage(), make(), mount(), openRouterReply(), pdf, pdfModel, photo (+3 more)

### Community 83 - "(root): tsconfig.node"
Cohesion: 0.10
Nodes (20): compilerOptions, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleDetection, moduleResolution (+12 more)

### Community 85 - "(root): CHANGELOG, 2026-10-09T09-08-43Z__src-app"
Cohesion: 0.12
Nodes (16): Budget rework: auto-save assigned amount, one meter, phone sheet (#115, #146), Fix: edited imported transactions leave their import; counts repaired, Android MariBank alerts captured (#129), Add transaction on its own phone screen (#138), Phone declutter: every screen says less (#139), Settings split into one page per section (#104), Transactions rework: two-line rows, More menu, Select mode (#110-#113), Import ownership stays consistent (PR #160) (+8 more)

### Community 86 - "e2e: browser-matrix-helpers, browser-matrix.spec"
Cohesion: 0.15
Nodes (9): missingWorkerOpfsApis(), OPFS_UNAVAILABLE_MESSAGE, REFUSAL_TITLE, removeOpfsFromDbWorker(), expectRefusedState(), AppStateReady, readAppState(), waitForAppState() (+1 more)

### Community 87 - "src/app: App, InvestmentsRoute"
Cohesion: 0.20
Nodes (17): AddRoute, App(), AssistantRoute, BudgetRoute, DesignSystemPage, GoalsRoute, InvestmentsRoute, NetWorthRoute (+9 more)

### Community 88 - "src/app/net-worth: useNetWorth, net-worth-ui.test"
Cohesion: 0.17
Nodes (13): currentGoalsMonth(), NetWorthRoute(), asError(), monthFromParams(), NetWorthData, useNetWorth(), useDataRevision(), createStore() (+5 more)

### Community 91 - "src/app/pwa: lifecycle, PwaStatus"
Cohesion: 0.19
Nodes (13): createBrowserPwaEnvironment(), createPwaController(), INITIAL_STATE(), PwaNetworkState, PwaState, PwaSupportState, PwaWorkerState, WorkerBinding (+5 more)

### Community 92 - "src/test/persistence: sahpool-install-sim"
Cohesion: 0.14
Nodes (7): domError(), FakeDir, FakeFile, [libPath, wasmPath, scenario], poolNow, removed, root

### Community 93 - "src/domain/investments: quantity, unit-price"
Cohesion: 0.14
Nodes (7): formatQuantity(), formatUnitPrice(), ASSET_CLASSES, CreateHoldingInput, CreateHoldingPriceInput, Quantity, UnitPrice

### Community 94 - "src/app/store: boot, state-reporter"
Cohesion: 0.18
Nodes (14): BootOptions, bootStore(), assertStillOurs(), handOver(), handOverListeners, onStoreHandedOver(), resetStoreBootForTests(), shouldForceBootFailure() (+6 more)

### Community 95 - "src/test/store: investments.test, holdings.test"
Cohesion: 0.18
Nodes (13): createHolding(), createHoldingPrice(), portfolio(), holding(), p(), price(), q(), h() (+5 more)

### Community 97 - "LogoFiles: Meridian Icon System Board, meridian-mark"
Cohesion: 0.19
Nodes (16): Meridian Icon System Board (PNG), Android adaptive icons (108dp, mark in 66dp safe zone), Android notification icon (24dp, transparent, white mark), App icon (1024x1024, corner radius 22%), Horizontal lockup (web sidebar, mark + Meridian wordmark, 36px), Icon legibility check at multiple sizes, Master icon mark (1024x1024 SVG, teal globe of meridian lens shapes), One-colour versions (white on dark, navy on light; mark and lockup) (+8 more)

### Community 98 - "src/persistence/browser: sahpool-install-guard, sahpool-install-guard.test"
Cohesion: 0.15
Nodes (8): definesSahPoolInstaller(), patchSahPoolInstall(), SAHPOOL_GUARD_MARKER, sahPoolInstallGuardPlugin(), LIB_DIR, LIB_ID, original, SimResult

### Community 99 - "src/app/transactions: category-suggestions, category-suggestions.test"
Cohesion: 0.19
Nodes (15): chat(), ChatInput, activeCategories(), buildSuggestionRequest(), MAX_SUGGESTION_ROWS, parseSuggestions(), suggestCategories(), SUGGESTION_INSTRUCTIONS (+7 more)

### Community 100 - "src/import: ofx, ImportStatementPanel"
Cohesion: 0.15
Nodes (14): defaultAccountName(), chooseFile(), selectStatement(), buildTree(), child(), childValue(), decodeEntities(), descendants() (+6 more)

### Community 102 - "src/test/viz: selectors.test, charts.test"
Cohesion: 0.23
Nodes (13): netWorthSeries(), point(), usd(), flowSeries(), mk(), point(), usd(), MINUS_SIGN (+5 more)

### Community 103 - "src/test/ui: tokens.test"
Cohesion: 0.14
Nodes (13): card, channel(), contrast(), ds(), dsCss, luminance(), over(), page (+5 more)

### Community 104 - "docs/archive/design-rounds: capture-android"
Cohesion: 0.31
Nodes (8): adb(), capture(), key(), nodes(), run(), scroll(), touch(), tree()

### Community 105 - "docs/archive/design-rounds: DESIGN_AUDIT, ROOT_CAUSE_ANALYSIS"
Cohesion: 0.17
Nodes (16): Chart accessibility: data table equivalent for every major chart, Meridian web and Android design audit 2026-11-18, A01 Android Back bypasses scan overlay, A02 First-run setup CTA covered by tab bar when keyboard open, A03 Month nav buttons 44x26 below 48px target, A04 Cash flow month buttons fail axe target-size, A05 Narrow Spending caption breaks reading order, Audit evidence and reproduction (+8 more)

### Community 106 - "docs/security: index, OFL-inter"
Cohesion: 0.13
Nodes (15): Firefox tab crash leaving page while store opens, TM-005 plaintext OPFS exposure on stolen device, Insertion-order dependence in goals/scenarios, Security findings SR-01 to SR-07, index.html app entry, Inter latin woff2 font preload, src/app/main.tsx module entry, PWA web manifest link (+7 more)

### Community 107 - ".github/workflows: ci"
Cohesion: 0.12
Nodes (15): name, runs-on, timeout-minutes, concurrency, cancel-in-progress, group, jobs, android (+7 more)

### Community 108 - ".github/workflows: ci (2)"
Cohesion: 0.16
Nodes (16): steps, steps, if, name, run, uses, with, working-directory (+8 more)

### Community 109 - "src/test/security: headers, android-csp.test"
Cohesion: 0.27
Nodes (11): vite, meridianPwaPlugin(), androidCspPlugin(), CONTENT_SECURITY_POLICY, contentSecurityPolicyForMeta(), SECURITY_HEADERS, artifactsForMode(), htmlForMode() (+3 more)

### Community 110 - "src/domain/investments: performance, holding"
Cohesion: 0.25
Nodes (13): InvestmentPriceRow, AssetClass, HoldingPrice, AccountPerformance, AccountValueMode, ALLOCATION_ORDER, AllocationSlice, HoldingPerformance (+5 more)

### Community 112 - "src/test/app: transactions-ui.test, repositories"
Cohesion: 0.18
Nodes (8): openingBalanceOf(), openStores, renderTransfer(), threeRows(), usd(), User, wholeFoods(), addSpend()

### Community 113 - "docs/archive/design-rounds: DESIGN_ROUND_2_CONTINUATION, PHONE_DECLUTTER_2026-11-05"
Cohesion: 0.13
Nodes (14): Financial chart semantics (historical vs projected, sign meaning, precision), Text density and alignment follow-up (A11-A18), Screen-by-screen work matrix, Design round 2 continuation, P2: mute chart colours and replace engine labels, Deferred ledger features (sortable headers, inline edit, bulk cleared), P1: trim ledger header and row actions, Round 1 outcome: critique 21/40 to 30/40 (+6 more)

### Community 114 - "docs/archive/secure-sync: ENCRYPTED_BACKUP_FORMAT, SECURE_SYNC_PHASE0_DESIGN"
Cohesion: 0.13
Nodes (13): Argon2id profile A1 (64 MiB, 3 passes, 4 lanes), Fixed binary framing (40-byte prefix, slot descriptors, wrapped DEKs, payload), Per-file DEK wrapped by passphrase and recovery KEKs (AES-256-GCM, HKDF), Deterministic bounded parser and JSON resource policy, Recovery key encoding (MBR1- plus eight hex groups), Argon2id implementation candidates (hash-wasm, argon2-browser, noble-hashes), Secure Sync Phase 0 closure gates G1-G6, Isolated Playwright capability probe (OPFS, WebCrypto, non-extractable key persistence) (+5 more)

### Community 115 - "docs/archive/stages: STAGE10_REPORT, SAVINGS_GOALS_REPORT"
Cohesion: 0.15
Nodes (13): Months-remaining rule (full months after current, month precision), Required monthly contribution = integer ceiling, availableToBudget = liquid - budget remaining - goals saved, ChartDataTable accessible equivalent for every chart, HistoricalBalances pure fold with binary-search queries, lineChartGeometry: only Money-to-number conversion point, loadOverview single fact snapshot read model, Viz-neutral models carrying exact Money (+5 more)

### Community 116 - "src/app/shell: nav, loading-screens.test"
Cohesion: 0.22
Nodes (10): ASSISTANT_NAV, MOBILE_MORE_NAV, MOBILE_NAV, NavSection, PRIMARY_NAV, SECONDARY_NAV, at(), bootingAt() (+2 more)

### Community 117 - "src/test/audit: stage10-financial-audit.test, calendar-date"
Cohesion: 0.25
Nodes (14): calendarDate(), ACCOUNT_DEFS, cents(), day(), pick(), previousDay(), randDate(), referenceBalances() (+6 more)

### Community 119 - "src/test/app: pwa-lifecycle.test, lifecycle"
Cohesion: 0.15
Nodes (6): PwaEnvironment, PwaWindow, FakeWindow, RegistrationEvent, WindowEvent, WorkerEvent

### Community 120 - "src/domain/investments: scaled-decimal, quantity"
Cohesion: 0.30
Nodes (8): InvalidUnitPriceError, fail(), assertScaledRange(), formatScaled(), parseScaledDecimal(), ScaledDecimalErrorFactory, trimScaled(), fail()

### Community 121 - "src/security: style-singleton, inline-style-guard.test"
Cohesion: 0.19
Nodes (6): styleHookSingleton(), Stylesheet, stylesheetSingleton(), styleSingleton(), supportsAdoptedSheets(), FakeSheet

### Community 122 - "src/test/app: category-suggestions-ui.test"
Cohesion: 0.14
Nodes (4): memoryStorage(), make(), model, reply()

### Community 123 - "meridian-ds: DESIGN, UX_RULES"
Cohesion: 0.18
Nodes (13): Design round 4 changes (near-black look, one typeface, no figures strip), Design rounds 1-4, replaced by Meridian design system, UX_RULES.md: Interface Rules for Meridian, WCAG 2.2 AA accessibility floor, Tasteful motion rules (transform/opacity, reduced motion), P3: net-worth chart data table misaligned and permanent, Meridian design system (meridian-ds/DESIGN.md), Design accessibility must-holds (contrast, 12px min, 44px targets) (+5 more)

### Community 124 - "docs/archive/audits: CODEBASE_BUG_HUNT_2026-10-10, STAGE12_LEDGER_CSV_EXPORT_PLAN"
Cohesion: 0.19
Nodes (13): Meridian bug hunt 2026-10-10, Bug hunt method: Haiku sweep agents, Sonnet checkers, Opus merge, Decision: restrict AccountSetup to two-decimal currencies (issue #66), P1: non-USD ledger budget save causes CurrencyMismatchError, P1: split expense lines not signed like parent amount, P1: saving open edit form undoes bulk categorisation, P1: telemetry rail shows stale numbers after same-page save, Finding: 768px telemetry rail clips and duplicates More (+5 more)

### Community 125 - "e2e: import.spec, receipts.spec"
Cohesion: 0.17
Nodes (7): openTransactionsAction(), mapAndReview(), mixed, supported, CORS, PNG, ofx

### Community 126 - ".github/ISSUE_TEMPLATE: agent-task"
Cohesion: 0.15
Nodes (12): description, label, placeholder, body, attributes, id, type, validations (+4 more)

### Community 127 - "docs/archive/audits: SECURITY_SWEEP_2026-10-14, PHONE_DECLUTTER_2026-11-05"
Cohesion: 0.21
Nodes (12): P1: replaceKey during sync conflict deletes other device's data, Security sweep 2026-10-14 (issue #64), S-01 Android notification allowlist is a prefix match, S-02 PDF receipts sent unmodified with file name, S-03 No CSP in bundled Android app, S-04 Web sign-out leaves Google grant alive (accepted, documented), S-05 Granted scopes checked for inclusion not equality, S-06/S-07/S-08 FileProvider, conflict copy names, captured alert plaintext (+4 more)

### Community 128 - "docs/archive/release-1.0: STAGE19_UX_REPORT, INDEPENDENT_RELEASE_VERIFICATION"
Cohesion: 0.17
Nodes (12): Independent release verification 1.0.0-rc.1, B1: failed worker open dereferenced as success, 1.0.0-rc.1 Release-Candidate Verification report, PWA gate on a normal Chromium profile (in-incognito workaround), CashFlowChart and CompositionBar chart components, Chart series palette tokens (--c-series-1..6), axe-core WCAG 2.2 audit as a permanent E2E gate (19 audits), Compact header More menu and honest aria-current (+4 more)

### Community 129 - "docs/archive/stages: DESIGN_SYSTEM_FOUNDATION_REPORT, STAGE12_REPORT"
Cohesion: 0.17
Nodes (12): Live telemetry rail (signature element), AppShell (sidebar, mobile tab bar, telemetry rail), /design-system developer preview route, Semantic design tokens (--c-*, spacing, radius, motion), UI primitives (Button, MoneyText, Table, EmptyState...), Drill-through transactions URL contract, Backup export (format 2, single serializer), Ledger CSV export contract (allocation rows, 18 columns) (+4 more)

### Community 130 - "docs/archive/stages: STAGE1B_REPORT, STAGE15_REPORT"
Cohesion: 0.18
Nodes (11): Account / Transaction / BudgetAssignment repositories, R1-R3 money math, transfer and split correctness risks, Authoritative financial invariants (integer money, derived balances, transfer net-zero), Net worth = sum of cleared balances of all accounts, Investment holdings with manual dated prices, Ledger engine (Ledger.from, derived balances), Opening balance as explicit transaction kind, Pending vs cleared semantics (+3 more)

### Community 131 - "docs/drafts: agent-implement.draft"
Cohesion: 0.18
Nodes (12): AGENT_PAT, EVENT, GH_TOKEN, INPUT_ISSUE, LABELED_ISSUE, steps, steps, env (+4 more)

### Community 132 - ".github/workflows: android-release"
Cohesion: 0.17
Nodes (11): concurrency, cancel-in-progress, group, jobs, name, on, push, workflow_dispatch (+3 more)

### Community 133 - "src/pwa: vite-plugin, pwa-vite-plugin.test"
Cohesion: 0.21
Nodes (8): BuildOutput, contentHash(), isBuildOutput(), STATIC_URLS, staticAssetHash(), bundle(), Emitted, generate()

### Community 135 - "docs/archive/secure-sync: capabilities"
Cohesion: 0.18
Nodes (6): { chromium }, fs, http, { once }, os, path

### Community 136 - ".impeccable/critique: 2026-09-30T09-03-48Z__src-app, AGENTS"
Cohesion: 0.22
Nodes (10): Commands: npm ci, typecheck, vitest, build, test:e2e (Node 24+), Unit tests need Node 24+ (Web Locks navigator.locks), Known workflow issues and fixes (Vercel author, Codex sandbox, Node 22), P1: three delete patterns with no undo, P1: generic composition and broken header system, P1: keyboard-first and bulk actions not implemented, P1: second tab breaks app with raw exception, P2: Transactions spends first screen on controls and loses state (+2 more)

### Community 137 - "docs/archive/secure-sync: SECURE_SYNC_PROTOCOL, INDEPENDENT_RELEASE_VERIFICATION"
Cohesion: 0.20
Nodes (10): B2 BLOCKER: overlapping transactions lose or commit independent writes, TransactionHandle ownership contract (write through tx inside callbacks), Persistence-owned outcome contract: acknowledged rollback vs uncertain commit, quarantine, Phase-specific restore outcomes (no literal every-error-preserves-old claim), Independent review findings (intentDigest, blocked resolution, closing heads, merge ancestry), Vault, identity and control-chain state machines (fork and merge control), Key epoch rotation and signed closing-head cutoff policy, Local creation, sealing and outbound states (seal reservations burn on uncertainty) (+2 more)

### Community 138 - "docs/archive/release-1.0: STAGE15_PLANNING_REPORT, STAGE16_INVESTMENTS_REPORT"
Cohesion: 0.24
Nodes (10): M1: dashboard Plan card differs from /plan baseline month, Plan read model baseline (loadBaseline, trailing averages), /plan page: live re-projection, ProjectionChart, scenario compare, project(): deterministic month-by-month BigInt projection engine, marketNetWorth: net worth at market value beside book net worth, ?seed=portfolio test corpus, Dashboard cards (market net worth, flow chart, budget pulse, goals, investments, plan), Meter UI primitive (role=progressbar, transform-only animation) (+2 more)

### Community 139 - "docs/archive/stages: DESIGN_DIRECTIONS, REFERENCES"
Cohesion: 0.22
Nodes (7): Direction B - The Statement (warm editorial), Direction C - The Horizon (charts-forward foresight), DESIGN_SYSTEM_FOUNDATION_REPORT.md (Stage 4), PERSISTENCE_SPIKE_REPORT.md (Stage 1F), PRODUCTION_PERSISTENCE_REPORT.md (Stage 2), Rejected aesthetics (shadcn dashboard, crypto, glass, gradients, generic AI-SaaS), STAGE1C_REPORT.md (Budget)

### Community 140 - "docs/drafts: agent-implement.draft (2)"
Cohesion: 0.20
Nodes (10): issue, description, required, types, on, issues, schedule, workflow_dispatch (+2 more)

### Community 141 - "e2e: pwa-offline.spec, helpers"
Cohesion: 0.20
Nodes (4): browserOffline(), waitForServiceWorkerControl(), DIST, distFiles()

### Community 142 - "e2e: investments.spec"
Cohesion: 0.29
Nodes (7): addHolding(), holdingRow(), humanDate(), openInvestments(), openSettings(), savePrice(), sidebar()

### Community 143 - "(root): package"
Cohesion: 0.20
Nodes (10): scripts, android:sync, build, dev, preview, test, test:e2e, test:e2e:matrix (+2 more)

### Community 145 - "src/test/store: import-detach.test"
Cohesion: 0.24
Nodes (9): cases, Edit, roundTrip(), row(), seeded(), stores, usd(), withSecondBatch() (+1 more)

### Community 146 - "docs/architecture: SYNC_KEY_REPLACEMENT, CURRENT_STATE"
Cohesion: 0.36
Nodes (9): Open follow-ups: Drive list-timing check (#29), Replacing the sync key across devices (design), What Drive does and does not guarantee, Write-then-check fence design (no conditional Drive operations), Intent (lock) file meridian-lock-<random>.msync with 10 minute timeout, Race 2: conflict copy created during replace keeps old key, Race 1: upload lands between last check and delete of old vault, SyncEngine (src/sync/engine.ts): replaceKey, upload, checkForRace, saveConflictCopy (+1 more)

### Community 147 - "docs/archive/stages: PERSISTENCE_SPIKE_REPORT, STAGE13_REPORT"
Cohesion: 0.25
Nodes (8): Recommendation: ADOPT WITH CONSTRAINTS, Dedicated DB Web Worker (FIFO serialized RPC), opfs-sahpool backend (single-tab, no COOP/COEP), SQLite-WASM + OPFS persistence choice, Vite worker MIME and WASM asset build traps, Offline acceptance E2E (OPFS data survives offline reload), Build-integrated service worker with atomic precache, PWA update flow (waiting worker, Reload to update)

### Community 148 - "docs/drafts: agent-implement.draft (3)"
Cohesion: 0.22
Nodes (9): BRANCH, ISSUE, RUN_URL, env, if, needs, runs-on, timeout-minutes (+1 more)

### Community 149 - ".github/workflows: android-release (2)"
Cohesion: 0.22
Nodes (9): GH_TOKEN, KEYSTORE_BASE64, steps, env, if, name, run, uses (+1 more)

### Community 150 - ".github/workflows: android-release (3)"
Cohesion: 0.22
Nodes (9): MERIDIAN_KEY_ALIAS, MERIDIAN_KEY_PASSWORD, MERIDIAN_KEYSTORE_PASSWORD, MERIDIAN_VERSION_CODE, release, env, name, runs-on (+1 more)

### Community 151 - "src/test/app: error-boundary.test, ErrorBoundary"
Cohesion: 0.25
Nodes (3): ErrorBoundary, isChunkLoadError(), failures

### Community 153 - "src/security: inline-style-guard"
Cohesion: 0.33
Nodes (5): INLINE_STYLE_SIGNATURES, inlineStyleGuardPlugin(), isPackage(), patchInlineStyles(), replaceExactlyOnce()

### Community 154 - "docs/archive: CURRENT_STATE_HISTORY, STAGE12_LEDGER_CSV_EXPORT_PLAN"
Cohesion: 0.39
Nodes (8): CURRENT_STATE history (archived 2026-10-10), Encrypted backup planning investigation, Independent release audit and repaired blockers (B2 transaction ownership, B4 stale editor), 1.0 release-candidate production verification, Roadmap Stages 13-20 delivered (version 1.0.0), Secure Sync Phase 0 design/research, Seed URL could erase local database (repaired: loopback hosts only), CSV export is not a backup and not re-import round-trip

### Community 155 - "docs/archive/plans: STAGE15_INVESTMENT_HOLDINGS_PLAN, STAGE15_PLANNING_REPORT"
Cohesion: 0.32
Nodes (8): Backup format 3 (holdings and holdingPrices arrays, legacy 1/2 restore empty), Holding lifecycle: permissive zero, strict sign, archived read-only, Schema v7: holdings, holding_prices and investment-account triggers, Plan scenario persistence (plan_scenarios, plan_events), Schema v8 and backup format 4 (cost basis, asset class, plan scenarios), Migration chain test (schema v1 to v8 with data), Encrypted backup container: candidate byte specification, Encrypted backup / vault-format investigation plan

### Community 156 - "docs/archive/release-1.0: STAGE18_ASSISTANT_REPORT, STAGE17_DASHBOARD_REPORT"
Cohesion: 0.25
Nodes (6): M2: assistant net worth mislabelled as month-end, Single loadOverview snapshot shared by page and telemetry rail, Stale Overview fix: OverviewProvider refreshes on route change, Built-in deterministic assistant engine (engine.ts), Optional cloud AI replies with exact data-slice preview, Other post-1.0 product work (recurring bills, AI categorization, Monte Carlo, lots)

### Community 157 - "docs/archive/release-1.0: RC1_VERIFICATION_REPORT, RECEIPT_SCANNING_REPORT"
Cohesion: 0.25
Nodes (8): Production verification of deployment (headers, deep links, seed gate, PWA), Deployment and live-header gate (Vercel), Seed host allowlist (seed-hosts.ts, loopback only), BLOCKER: crafted ?seed links erased local OPFS database, Settings AI providers (Anthropic or OpenRouter, own key, per-session consent), CSP connect-src addition for openrouter.ai, 2026-10-17 update: assistant moves onto shared AI providers (src/ai/chat.ts), Production security headers module (headers.ts, vercel.json, strict CSP)

### Community 158 - "docs/drafts: agent-implement.draft (4)"
Cohesion: 0.25
Nodes (7): concurrency, cancel-in-progress, group, env, GH_REPO, MAX_OPEN_AGENT_PRS, name

### Community 159 - ".github/workflows: android-release (4)"
Cohesion: 0.25
Nodes (8): with, cache, distribution, java-version, name, node-version, path, retention-days

### Community 161 - "src/app/transactions: useLedgerShortcuts"
Cohesion: 0.36
Nodes (7): focusRow(), isTypingTarget(), LedgerShortcutHandlers, LedgerShortcutOptions, NON_TYPING_INPUTS, rowElements(), useLedgerShortcuts()

### Community 164 - "docs/archive/plans: STAGE13_PWA_OFFLINE_PRODUCTIZATION_PLAN, DESIGN_ROUND_3_REDESIGN"
Cohesion: 0.38
Nodes (7): Self-hosted fonts (Plus Jakarta Sans, Sora), Stage 13 plan: PWA install and offline productization, Cache contract: custom Vite SW plugin, precache shell, no runtime data cache, E2E isolation: single context online and offline legs, Installability contract (manifest, icons, standalone), Offline contract and offline/status UX copy, User-mediated update contract (no skipWaiting, Reload to update)

### Community 165 - "docs/archive/plans: STAGE15_INVESTMENT_HOLDINGS_PLAN, STAGE16_INVESTMENTS_REPORT"
Cohesion: 0.29
Nodes (6): Stage 15 Investment Holdings Plan (locked), Holding valuation equation (BigInt quantity x price, half-up to cents), Quantity (8 dp) and UnitPrice (6 dp) scaled-decimal primitives, valueInvestments (the single valuation function), Holding costBasis and assetClass, investmentFlows and investmentPerformance, Validation chain required for future apply (whole-candidate Ledger, Budget, reader currency)

### Community 166 - "docs/archive/release-1.0: STAGE13_IMPORT_REPORT, RECEIPT_SCANNING_REPORT"
Cohesion: 0.29
Nodes (7): On-device image prep (resize to 1600px, JPEG re-encode drops EXIF), Receipt duplicate detection (same account, exact amount, within 3 days), ReceiptScanPanel scan dialog (photo, image or PDF), Cross-source possible-duplicate review (one-to-one matching), CSV dialects (separators, date and amount formats, debit/credit columns), OFX/QFX statement import (FITID dedupe), QIF register import (split lines become a note)

### Community 167 - "docs/archive/secure-sync: POST_1.0_REMAINING_WORK, README"
Cohesion: 0.48
Nodes (7): Remaining Work Plan (post-v1.0.0), archived, Phase 0 browser capability evidence, Secure Sync Phase 0 design record, Phase 0 adversarial mapping and independent review, Secure sync security-first delivery plan, Candidate durable protocol and financial convergence, Synchronized-state inventory and deterministic ordering

### Community 168 - "docs/archive/stages: DESIGN_DIRECTIONS, REFERENCES (2)"
Cohesion: 0.29
Nodes (3): REFERENCES.md (design reference catalogue), SAVINGS_GOALS_REPORT.md (Stage 3), STAGE05_REPORT.md (Stage 0.5 review)

### Community 169 - "docs/archive/stages: PRODUCTION_PERSISTENCE_REPORT, RISK_REGISTER"
Cohesion: 0.29
Nodes (7): Spike removal per-test coverage mapping (#67), Storage status: backend vs capability vs durability, Production Store (src/store) application boundary, Structured worker error codes, R7 browser persistence failure / data loss, R8 storage eviction, Storage durability and integrity UI

### Community 170 - "docs/archive/stages: PERSISTENCE_SPIKE_REPORT, PRODUCTION_PERSISTENCE_REPORT"
Cohesion: 0.38
Nodes (7): Logical JSON backup format (versioned, exact Money strings), PRAGMA user_version transactional migrations, Validated REPLACE backup/restore, R9 schema migration failure, Schema V3 goals + goal_contributions and backup extension, Validated restore with typed REPLACE confirmation, Schema v7 and backup format 3 (holdings, holding_prices)

### Community 171 - "docs/archive/stages: RISK_REGISTER, STAGE05_REPORT"
Cohesion: 0.29
Nodes (6): R12 Graphify misread as chart library, R22 scope creep into Monarch+ProjectionLab clone, Graphify is a dev knowledge-graph tool, not a chart library, Viz boundary: engine -> selectors -> neutral models -> adapter -> primitives, Engine acceptance scenario (salary, groceries, transfer, split), Dependency-aware Stage 1 phase sequence (0-22)

### Community 175 - "docs/drafts: agent-implement.draft (5)"
Cohesion: 0.33
Nodes (6): jobs, pick, issue, if, outputs, runs-on

### Community 176 - "scripts: regenerate-android-assets"
Cohesion: 0.73
Nodes (5): Draw-Mark(), Draw-RoundedRectangle(), Get-Value(), New-Graphics(), Save-LauncherImage()

### Community 177 - "(root): vercel"
Cohesion: 0.33
Nodes (5): buildCommand, headers, outputDirectory, rewrites, $schema

### Community 178 - "docs/archive/secure-sync: POST_1.0_REMAINING_WORK, SECURE_SYNC_PLAN"
Cohesion: 0.40
Nodes (4): Phases 1-8 roadmap (encrypted backups through adversarial release gate), Adversarial fixture matrix (future oracles, not passing tests), Adversarial verification matrix (test families and oracles), Phase 0-8 gate table and G1-G9 decision register

### Community 179 - "docs/archive/stages: STAGE1A_REPORT, PERSISTENCE_SPIKE_REPORT"
Cohesion: 0.40
Nodes (5): Money stored as signed 64-bit INTEGER, overflow rejected, Holding valuation: quantity 8dp x price 6dp, half-up once per holding, Largest-remainder Money allocation, Money: immutable BigInt minor units, Split reconciliation: sum(splits) equals parent

### Community 180 - "docs/archive/stages: STAGE7_REPORT, STAGE8_REPORT"
Cohesion: 0.40
Nodes (5): Deterministic categorization rules with priority, Read-only inspectable rule preview, Rule provenance cleared on manual categorization, Stage 8 Report: Budget Application UI, Stage 9 Report: Savings Goals Application

### Community 181 - "docs/drafts: agent-implement.draft (6)"
Cohesion: 0.40
Nodes (5): with, cache, fetch-depth, node-version, persist-credentials

### Community 182 - ".github/workflows: ci (3)"
Cohesion: 0.40
Nodes (5): on, pull_request, push, workflow_dispatch, branches

### Community 185 - "src/app/store: data-revision"
Cohesion: 0.40
Nodes (4): DataRevision, DataRevisionContext, DataRevisionProviderProps, NEUTRAL

### Community 190 - "docs/drafts: agent-implement.draft (7)"
Cohesion: 0.50
Nodes (4): permissions, contents, issues, pull-requests

### Community 191 - ".github/workflows: ci (4)"
Cohesion: 0.50
Nodes (4): name, runs-on, timeout-minutes, e2e

### Community 194 - "docs/archive/release-1.0: STAGE14_REPORTING_REPORT"
Cohesion: 0.67
Nodes (3): Exact BigInt ratio helpers (basis points, half-away-from-zero), Ledger.categoryIncomeForMonth income classification fold, Report periods (month, 3m, ytd, 12m) and tabbed views

### Community 195 - "docs/archive/secure-sync: SECURE_SYNC_PHASE0_DESIGN, SECURE_SYNC_PROTOCOL"
Cohesion: 0.67
Nodes (3): Candidate key reachability matrix (purpose-separated keys), Offline recovery kit model and failure table, Detached restore and recovery/succession state machines

## Ambiguous Edges - Review These
- `Master icon mark (1024x1024 SVG, teal globe of meridian lens shapes)` → `meridian-mark.svg (two-tone mark: indigo peaks with green dot)`  [AMBIGUOUS]
  LogoFiles/Meridian Icon System Board.png · relation: conceptually_related_to

## Knowledge Gaps
- **169 isolated node(s):** `RFC-4180`, `RFC-4180`, `Design critique 2026-09-30 (src/app, 21/40)`, `Design Health Score 21/40 (Nielsen heuristics, Sept)`, `P1: three delete patterns with no undo` (+164 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1515 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **59 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `src/test/app: StoreProvider, OverviewProvider` to `src/test/domain: state-reporter, performance.test`, `src/test/persistence: errors, tab-lock`, `src/components/ui: BudgetPage, MonthNav`, `src/domain/ledger: query, ledger`, `src/domain/budget: budget, errors`, `src/pwa: vite-plugin, pwa-vite-plugin.test`, `src/app/transactions: TransactionsPage, ImportStatementPanel`, `src/domain/goals: errors, large-fixture`, `src/app/sync: SettingsPage, DataManagementPanel`, `src/domain/planning: scenario, projection`, `src/test/app: query, overview-performance.test`, `src/app/transactions: commands, errors`, `src/store: backup, store`, `src/app/reports: ReportsPage, NetWorthPage`, `src/test/store: import-detach.test`, `src/components/ui: GoalsPage, Dialog`, `src/persistence/browser: sahpool-open, fake-opfs`, `src/app/overview: InvestmentsPage, OverviewPage`, `src/import: types, csv`, `src/test/app: error-boundary.test, ErrorBoundary`, `src/persistence: schema, concurrent-transactions.test`, `(root): package, capacitor.config`, `docs/archive/design-rounds: capture-layout-follow-up, pwa-service-worker.test`, `src/ai: openrouter, anthropic-receipt`, `src/app/settings: data-management-ui.test, useDataManagement`, `src/components/ui: RecurringItemDialog, Toast`, `src/app/transactions: ImportCsvPanel, limits`, `src/app/plan: PlanPage, commands`, `src/test/sync: fake-drive, drive`, `src/sync: engine, state`, `src/test/app: mobile-home.test`, `src/sync: google-auth, startup`, `src/domain/money: errors, money`, `src/app/transactions: AddScreen, AppShell`, `src/test/app: preferences, assistant-preferences.test`, `src/viz: selectors, models`, `src/sync: envelope, engine-replace-key-race.test`, `src/app/overview: HomeParts, MobileHome`, `src/app/assistant: cloud, assistant-cloud.test`, `src/app/transactions: import-commands, import-history-focus.test`, `src/app/theme: accent, text-size`, `src/capture: native, captured-spending-ui.test`, `src/security: aria-hidden, aria-hidden.test`, `src/test/app: query, plan-category-spending.test`, `src/domain/recurring: recurring, recurring.test`, `src/domain/ledger: errors, calendar-date`, `src/receipts: file, reading`, `src/sync: recovery-code, engine-replace-key.test`, `src/ai: chat.test, chat`, `src/capture: alerts, alerts.test`, `src/domain/investments: errors, valuation`, `src/domain/ledger: historical, duplicates`, `src/ai: settings, ai-providers-ui.test`, `src/test/store: fixtures, backup.test`, `src/test/sync: engine.test, state`, `src/app/transactions: import-preferences, csv`, `src/test/app: receipt-scan-ui.test, ReceiptScanPanel`, `src/app/net-worth: useNetWorth, net-worth-ui.test`, `src/app/pwa: lifecycle, PwaStatus`, `src/app/store: boot, state-reporter`, `src/test/store: investments.test, holdings.test`, `src/persistence/browser: sahpool-install-guard, sahpool-install-guard.test`, `src/app/transactions: category-suggestions, category-suggestions.test`, `src/import: ofx, ImportStatementPanel`, `src/test/viz: selectors.test, charts.test`, `src/test/ui: tokens.test`, `src/test/security: headers, android-csp.test`, `src/test/app: transactions-ui.test, repositories`, `src/app/shell: nav, loading-screens.test`, `src/test/audit: stage10-financial-audit.test, calendar-date`, `src/test/app: pwa-lifecycle.test, lifecycle`, `src/security: style-singleton, inline-style-guard.test`, `src/test/app: category-suggestions-ui.test`?**
  _High betweenness centrality (0.122) - this node is a cross-community bridge._
- **What connects `RFC-4180`, `RFC-4180`, `Design critique 2026-09-30 (src/app, 21/40)` to the rest of the system?**
  _169 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `src/test/app: StoreProvider, OverviewProvider` be split into smaller, more focused modules?**
  _Cohesion score 0.031157591056617383 - nodes in this community are weakly interconnected._
- **Why does `@playwright/test` connect `e2e: helpers, budget.spec` to `docs/archive/secure-sync: capabilities`, `e2e: fake-google, recurring-bills.spec`, `e2e: pwa-offline.spec, helpers`, `e2e: investments.spec`, `src/app/theme: accent, text-size`, `e2e: browser-matrix-helpers, browser-matrix.spec`, `(root): package, capacitor.config`, `e2e: import.spec, receipts.spec`?**
  _High betweenness centrality (0.101) - this node is a cross-community bridge._
- **Should `src/test/domain: state-reporter, performance.test` be split into smaller, more focused modules?**
  _Cohesion score 0.028585685771314515 - nodes in this community are weakly interconnected._
- **Why does `browser-matrix.spec.ts engine spec` connect `docs/archive/stages: STAGE6_REPORT, BROWSER_MATRIX_RESULTS` to `e2e: helpers, budget.spec`?**
  _High betweenness centrality (0.077) - this node is a cross-community bridge._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Master icon mark (1024x1024 SVG, teal globe of meridian lens shapes)` and `meridian-mark.svg (two-tone mark: indigo peaks with green dot)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._