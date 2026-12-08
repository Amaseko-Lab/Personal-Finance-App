# Graph Report - Personal-Finance-App  (2026-12-08)

## Corpus Check
- Large corpus: 864 files · ~719,065 words. Semantic extraction will be expensive (many Claude tokens). Consider running on a subfolder.

## Summary
- 5094 nodes · 18265 edges · 192 communities (148 shown, 44 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 743 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- src/test/store: import-detach.test, import-batch-derived.test
- src/app/sections: SettingsPage, BudgetPage
- src/components/ui: Dialog, overlayBack
- src/persistence/browser: errors, tab-lock
- src/store: repositories, errors
- src/app/transactions: TransactionsPage, day-groups
- src/app/goals: GoalsPage, PlanPage
- src/domain/planning: scenario, projection
- src/app/overview: OverviewPage, HomeParts
- src/test/app: AppShell, nav
- src/viz: selectors, FinancialLineChart
- src/test/app: StoreProvider, transactions-phone-activity.test
- src/persistence: schema, store
- src/persistence: transaction-ownership, oo1-connection
- src/app/overview: query, models
- src/domain/goals: errors, goals.test
- src/test/app: mobile-home.test, overview-query.test
- src/app/transactions: ImportStatementPanel, ImportCsvPanel
- src/sync: google-auth, state
- src/sync: engine, drive
- src/store: row-mapping, plan-repository
- src/app/transactions: query, export
- src/app/store: state-reporter, boot
- src/app/transactions: CategorySuggestions, Field
- src/domain/ledger: ledger, query
- src/domain/ledger: historical, stage10-financial-audit.test
- src/app/transactions: CapturedSpendingPanel, ReceiptScanPanel
- src/domain/investments: errors, valuation
- docs/archive/design-rounds: capture-layout-follow-up, pwa-service-worker.test
- src/test/domain: transaction-form-splits.test, transfer.test
- src/import: ofx, qif
- src/app/transactions: TransactionForm, AddScreen
- src/app/reports: ReportsPage, selectors
- src/app: App, net-worth-ui.test
- src/store: backup, repositories
- src/app/assistant: engine, types
- src/import: csv, types
- src/domain/ledger: errors, ledger
- src/test/sync: fake-drive, drive
- src/store: import-repository, repositories
- src/sync: envelope, engine
- src/ai: chat.test, chat
- src/app/assistant: cloud, assistant-cloud.test
- src/app/transactions: commands, repositories
- android/app/src: GoogleAuthorizationPlugin, FileSavePlugin
- src/ai: settings, providers
- src/domain/budget: errors, month
- src/app/sync: SyncPanel, QrScanner
- src/ai: settings, category-suggestions
- src/components/ui: MonthNav, Popover
- src/test/app: usePlan, goals-ui.test
- src/app/investments: commands, useInvestments
- src/store: backup, repositories (2)
- src/domain/categorization: errors, rule
- src/store: write-observer, store
- src/test/app: preferences, assistant-preferences.test
- docs/architecture: FINANCIAL_ENGINE, AI_ARCHITECTURE
- src/domain/money: errors, currency
- src/test/sync: engine-replace-key.test, engine-abort.test
- src/app/theme: accent, text-size
- src/app/budget: commands, OverviewProvider
- src/app/goals: overview-performance.test, query
- .github/workflows: claude
- (root): package
- src/domain/budget: budget, budget-finish.test
- src/test/app: pwa-lifecycle.test, lifecycle
- src/persistence/browser: sahpool-open, sahpool-open.test
- src/app/reports: useReports, useNetWorth
- src/ai: anthropic-receipt, anthropic-receipt.test
- src/app/transactions: ImportCsvPanel, import-preferences
- src/import: types, review
- src/capture: alerts, alerts.test
- src/receipts: file, reading
- (root): package, capacitor.config
- src/app/transactions: import-commands, statement-import-commands.test
- (root): tsconfig.app
- src/test/persistence: fake-opfs, db-worker-open.test
- src/domain/recurring: recurring, recurring.test
- src/app/pwa: lifecycle, PwaStatus
- android/app/src: CaptureNotificationTextTest, CaptureNotificationsTest
- e2e: fake-google, recurring-bills.spec
- src/domain/investments: quantity, scaled-decimal
- src/sync: drive, drive.test
- src/sync: recovery-code, engine.test
- (root): tsconfig.e2e
- src/app/recurring: commands, UpcomingBills
- src/app/format: backup-status, dates
- src/app/pwa: lifecycle
- (root): tsconfig.node
- android/app/src: CaptureQueue, CaptureNotifications
- e2e: accessibility.spec, assistant.spec
- e2e: budget.spec, keyboard.spec
- e2e: helpers, multi-tab.spec
- src/app/assistant: AssistantPage, ErrorBoundary
- src/app/reports: query, ratio
- src/test/domain: performance.test, repositories
- android/app/src: NotificationCaptureListener, CaptureQueue
- src/test/persistence: sahpool-install-sim
- android/app/src: NotificationCapturePlugin
- src/persistence/browser: sahpool-install-guard, sahpool-install-guard.test
- src/test/app: data-invalidation.test, overview-refresh.test
- src/app/settings: useDataManagement, store
- src/app/settings: backup-summary, data-commands
- src/app/store: StoreFailure, errors
- src/test/ui: tokens.test
- docs/archive/design-rounds: capture-android
- e2e: data-management.spec, first-run.spec
- .github/workflows: ci
- .github/workflows: ci (2)
- src/test/security: headers, android-csp.test
- src/store: repositories, errors (2)
- src/test/store: large-fixture, transaction
- src/app/transactions: receipt-commands, AddScreen
- src/store: repositories, rule
- src/persistence/browser: db.worker, sahpool-open
- src/test/app: transactions-ui.test, repositories
- android/app/src: MainActivity
- e2e: appearance.spec, missing-database.spec
- src/test/app: data-management-ui.test, useDataManagement
- src/security: style-singleton, inline-style-guard.test
- src/store: capability, capability.test
- e2e: import.spec, receipts.spec
- .github/ISSUE_TEMPLATE: agent-task
- src/capture: native, CaptureNotificationNavigation
- docs/drafts: agent-implement.draft
- .github/workflows: android-release
- src/pwa: vite-plugin, pwa-vite-plugin.test
- android/app/src: CaptureNotificationText, CurrencyAmountFilter
- docs/archive/secure-sync: capabilities
- src/test/app: receipt-scan-ui.test
- docs/drafts: agent-implement.draft (2)
- e2e: pwa-offline.spec, helpers
- e2e: investments.spec
- (root): package (2)
- src/app/settings: download, download.test
- src/test/ai: settings.test
- docs/drafts: agent-implement.draft (3)
- e2e: browser-matrix-helpers, browser-matrix.spec
- .github/workflows: android-release (2)
- .github/workflows: android-release (3)
- src/test/app: pwa-lifecycle.test, lifecycle (2)
- src/capture: native, CapturedSpendingPanel
- src/security: inline-style-guard
- src/test/app: category-suggestions-ui.test
- src/test/app: receipt-scan-ui.test (2)
- docs/drafts: agent-implement.draft (4)
- .github/workflows: android-release (4)
- src/capture: native
- src/import: limits, limits.test
- src/test/app: budget-ui.test
- src/test/domain: budget-calc.test
- src/test/app: budget-ui.test (2)
- src/test/domain: property.test
- src/test/persistence: sahpool-install-sim (2)
- docs/drafts: agent-implement.draft (5)
- scripts: regenerate-android-assets
- src/store: repositories
- (root): vercel
- docs/drafts: agent-implement.draft (6)
- .github/workflows: ci (3)
- src/security: aria-hidden, aria-hidden.test
- src/persistence/browser: sahpool-open
- src/test/app: dashboard-ui.test
- src/test/app: net-worth-ui.test
- src/test/app: overview-ui.test
- src/test/app: reports-ui.test
- src/test/persistence: tab-takeover.test
- docs/drafts: agent-implement.draft (7)
- .github/workflows: ci (4)
- src/app/investments: format, query
- src/pwa: service-worker.template
- src/test/persistence: worker-failure.test
- src/test/ui: scroll-region.test
- src/test/app: data-management.test
- src: vite-env.d
- (root): tsconfig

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
- `Auditability and Explainability` --semantically_similar_to--> `Derived Balances (No Drift)`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/architecture/FINANCIAL_ENGINE.md
- `Local-First Data Ownership` --semantically_similar_to--> `Local-First AI Default`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/architecture/AI_ARCHITECTURE.md
- `Local-First Data Ownership` --semantically_similar_to--> `Never-Silently-Sent Consent`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/architecture/AI_ARCHITECTURE.md
- `AI as a Helper, Not the Source of Truth` --semantically_similar_to--> `AI Suggestion Layer`  [INFERRED] [semantically similar]
  PRODUCT.md → docs/architecture/AI_ARCHITECTURE.md
- `exportCsv()` --indirect_call--> `query()`  [INFERRED]
  src/app/transactions/TransactionsPage.tsx → src/test/app/transactions-export.test.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **The Three Real Seams** — docs_architecture_architecture_seam, docs_architecture_database_store, docs_architecture_ai_architecture_ai_provider [EXTRACTED 1.00]
- **Derived-State Determinism** — docs_architecture_financial_engine_derived_balances, docs_architecture_architecture_derived_state, docs_architecture_database_ledger, docs_architecture_financial_engine_invariants [INFERRED 0.85]
- **Local-First and Privacy** — product_local_first, docs_architecture_ai_architecture_local_first, docs_architecture_ai_architecture_never_silently_sent, docs_architecture_database_sqlite_store [INFERRED 0.85]

## Communities (192 total, 44 thin omitted)

### Community 0 - "src/test/store: import-detach.test, import-batch-derived.test"
Cohesion: 0.04
Nodes (96): commitImport(), createBudgetAssignment(), createCategory(), createCategorizationRule(), ACCOUNT_TYPES, archiveAccount(), createAccount(), createTransaction() (+88 more)

### Community 1 - "src/app/sections: SettingsPage, BudgetPage"
Cohesion: 0.05
Nodes (79): BudgetPage(), cover(), BudgetSheet(), displayRow(), PhoneRow(), POLICY_HINTS, POLICY_LABELS, RowEditor() (+71 more)

### Community 2 - "src/components/ui: Dialog, overlayBack"
Cohesion: 0.04
Nodes (77): react, reopenListeners, reopenSyncConflictDialog(), BadgeProps, BadgeTone, TONE_GLYPH, ButtonProps, ButtonSize (+69 more)

### Community 3 - "src/persistence/browser: errors, tab-lock"
Cohesion: 0.03
Nodes (55): openBrowserConnection(), acquireDatabaseTabLock(), deliver(), someoneIsWaiting(), AcquireDatabaseTabLockOptions, browserEnvironment(), databaseLockName(), DatabaseTabLock (+47 more)

### Community 4 - "src/store: repositories, errors"
Cohesion: 0.05
Nodes (29): TransactionFormProps, Transaction, InvalidInputError, InvalidStoreStateError, RecordNotFoundError, assertStorableMinorUnits(), guarded(), ImportCommitInput (+21 more)

### Community 5 - "src/app/transactions: TransactionsPage, day-groups"
Cohesion: 0.04
Nodes (71): DayGroup, dayLabel(), groupByDay(), localIsoDate(), MONTHS, pad(), previousDay(), WEEKDAYS (+63 more)

### Community 6 - "src/app/goals: GoalsPage, PlanPage"
Cohesion: 0.05
Nodes (69): accountLabel(), categoryLabel(), ContributionEditor(), ContributionFormState, editContributionForm(), editGoalForm(), emptyContributionForm(), emptyGoalForm() (+61 more)

### Community 7 - "src/domain/planning: scenario, projection"
Cohesion: 0.05
Nodes (71): deleteScenario(), EventForm, fieldFor(), formatPercentInput(), newId(), parseAmount(), parsePercent(), parseYears() (+63 more)

### Community 8 - "src/app/overview: OverviewPage, HomeParts"
Cohesion: 0.06
Nodes (70): monthFact(), monthStatusLine(), dailyAllowance(), BudgetMeters(), budgetTone(), DASHBOARD_BUDGET_ROWS, DASHBOARD_CATEGORY_ROWS, DASHBOARD_GOAL_ROWS (+62 more)

### Community 9 - "src/test/app: AppShell, nav"
Cohesion: 0.05
Nodes (47): react-router, @testing-library/react, @testing-library/user-event, vitest, StorageAccess, ADD_TRANSACTION_STATE, AppShell(), AppShellProps (+39 more)

### Community 10 - "src/viz: selectors, FinancialLineChart"
Cohesion: 0.06
Nodes (62): SpendingOverTime(), CashFlowChart(), CashFlowChartProps, pct(), SERIES, ChartDataTable(), ChartDataTableProps, CompositionBar() (+54 more)

### Community 11 - "src/test/app: StoreProvider, transactions-phone-activity.test"
Cohesion: 0.06
Nodes (58): OverviewProvider(), SettingsPage(), Attempt, LOADING, RetryContext, StoreBootState, StoreProvider(), StoreProviderProps (+50 more)

### Community 12 - "src/persistence: schema, store"
Cohesion: 0.06
Nodes (51): defaultScenarioInput(), Listener, DatabaseTooNewError, MigrationError, Migration, MIGRATIONS, runMigrations(), SCHEMA_VERSION (+43 more)

### Community 13 - "src/persistence: transaction-ownership, oo1-connection"
Cohesion: 0.07
Nodes (12): WorkerSqliteConnection, SqlRow, SqlValue, Oo1SqliteConnection, toSqlValue(), Boundary, RawSqlOps, runOwned() (+4 more)

### Community 14 - "src/app/overview: query, models"
Cohesion: 0.05
Nodes (60): CategorySpendingContribution, compareAccounts(), loadNetWorth(), magnitude(), MONTH_LABELS, monthLabel(), monthSequence(), NetWorthModel (+52 more)

### Community 15 - "src/domain/goals: errors, goals.test"
Cohesion: 0.08
Nodes (45): AvailabilityInput, deleteContribution(), deleteGoal(), saveContribution(), saveGoal(), GoalContributionCurrencyMismatchError, GoalsModel, asError() (+37 more)

### Community 16 - "src/test/app: mobile-home.test, overview-query.test"
Cohesion: 0.06
Nodes (32): loadPlan(), projectScenario(), startFor(), PORTFOLIO_MONTHS, seedPortfolio(), seedHistory(), QueryControl, Store (+24 more)

### Community 17 - "src/app/transactions: ImportStatementPanel, ImportCsvPanel"
Cohesion: 0.07
Nodes (52): lucide-react, accountTypeLabel(), ActionButtonProps, cancelButton(), downloadTextFile(), importedOn(), ImportHistoryPanel(), cancelConfirm() (+44 more)

### Community 18 - "src/sync: google-auth, state"
Cohesion: 0.06
Nodes (47): useDataInvalidation(), googleReachable(), prepareSync(), startupCallback, takeStartupCallback(), describe(), SyncConflictDialog(), SyncContext (+39 more)

### Community 19 - "src/sync: engine, drive"
Cohesion: 0.13
Nodes (7): BackupData, DriveApi, ReplacementWaitingError, SyncDataSource, SyncEngine, VaultKeys, failingDeletes()

### Community 20 - "src/store: row-mapping, plan-repository"
Cohesion: 0.10
Nodes (41): InvalidStoredValueError, INT64_MAX, toBigIntMinorUnits(), intColumn(), optionalMoney(), PlanScenarioRepository, SCENARIO_COLS, scenarioFromRows() (+33 more)

### Community 21 - "src/app/transactions: query, export"
Cohesion: 0.05
Nodes (50): categorySpendingTransactions(), uncategorizedSpendingTransactions(), InvestmentAccountSection, AccountPeriodDelta, OverviewAccountRow, RecurringItemDialogProps, reportDrill(), baseRow() (+42 more)

### Community 22 - "src/app/store: state-reporter, boot"
Cohesion: 0.07
Nodes (40): ReportsRoute(), BootOptions, bootStore(), assertStillOurs(), handOver(), handOverListeners, onStoreHandedOver(), resetStoreBootForTests() (+32 more)

### Community 23 - "src/app/transactions: CategorySuggestions, Field"
Cohesion: 0.07
Nodes (42): AI_PROVIDERS, aiSettingsStore(), useAiSettings(), ACCOUNT_TYPE_OPTIONS, FieldName, RecurringItemDialog(), AiProvidersPanel(), KeyEntry() (+34 more)

### Community 24 - "src/domain/ledger: ledger, query"
Cohesion: 0.06
Nodes (33): MarketNetWorth, marketNetWorth(), InvestmentsModel, buildBaseline(), CASH_TYPES, CategorySpendingRow, DEBT_TYPES, draftScenario() (+25 more)

### Community 25 - "src/domain/ledger: historical, stage10-financial-audit.test"
Cohesion: 0.07
Nodes (34): InvestmentHoldingRow, InvestmentPriceRow, ReportPeriodRange, StatementReconciliation, CalendarDate, daysBetween(), AccountPoint, ClearedSnapshot (+26 more)

### Community 26 - "src/app/transactions: CapturedSpendingPanel, ReceiptScanPanel"
Cohesion: 0.08
Nodes (44): CapturedSpendingPanel(), backToList(), check(), close(), decide(), dismiss(), finish(), review() (+36 more)

### Community 27 - "src/domain/investments: errors, valuation"
Cohesion: 0.11
Nodes (36): HoldingValueOutOfRangeError, InvalidHoldingError, InvalidHoldingPriceError, InvalidUnitPriceError, InvestmentCurrencyMismatchError, InvestmentError, ASSET_CLASSES, AssetClass (+28 more)

### Community 28 - "docs/archive/design-rounds: capture-layout-follow-up, pwa-service-worker.test"
Cohesion: 0.05
Nodes (34): audit(), {chromium}, fs, path, shot(), budget, capture(), {chromium} (+26 more)

### Community 29 - "src/test/domain: transaction-form-splits.test, transfer.test"
Cohesion: 0.04
Nodes (40): usd(), usd(), usd(), expense(), money(), usd(), usd(), usd() (+32 more)

### Community 30 - "src/import: ofx, qif"
Cohesion: 0.08
Nodes (39): defaultAccountName(), chooseFile(), selectStatement(), calendarDate(), AGGREGATES, buildOfxImportPreview(), BuildOfxImportPreviewInput, buildTree() (+31 more)

### Community 31 - "src/app/transactions: TransactionForm, AddScreen"
Cohesion: 0.07
Nodes (32): budgetStatus(), seedFromTransaction(), acceptAmount(), AddRoute(), AddScreen(), type(), currencyDecimals(), dateButtonLabel() (+24 more)

### Community 32 - "src/app/reports: ReportsPage, selectors"
Cohesion: 0.10
Nodes (39): formatMonthLabel(), ACCOUNT_TYPE_LABELS, incomeDrill(), REPORT_PERIODS, accessibleNames(), CashFlowView(), CategoryBreakdown(), categoryLedgerLink() (+31 more)

### Community 33 - "src/app: App, net-worth-ui.test"
Cohesion: 0.08
Nodes (34): AddRoute, App(), AssistantRoute, BudgetRoute, DesignSystemPage, GoalsRoute, InvestmentsRoute, NetWorthRoute (+26 more)

### Community 34 - "src/store: backup, repositories"
Cohesion: 0.10
Nodes (38): readStringField(), BackupError, INT64_MIN, asString(), BackupAssignment, BackupCategorizationProvenance, BackupCategorizationRule, BackupCategory (+30 more)

### Community 35 - "src/app/assistant: engine, types"
Cohesion: 0.14
Nodes (37): afford(), answerLocally(), budget(), BUILT_IN_PROVIDER, comparison(), detectIntent(), goals(), help() (+29 more)

### Community 36 - "src/import: csv, types"
Cohesion: 0.11
Nodes (33): CsvPreviewRequest, SavedCsvMapping, AmountOrientation, assertSymbolCurrency(), buildCsvImportPreview(), BuildCsvImportPreviewInput, ColumnMapping, CSV_ADAPTER_VERSION (+25 more)

### Community 37 - "src/domain/ledger: errors, ledger"
Cohesion: 0.10
Nodes (24): CreateAccountInput, DuplicateAccountIdError, DuplicateTransactionIdError, IncompatibleCurrencyError, InvalidAccountError, InvalidDateError, InvalidSplitError, InvalidTransactionError (+16 more)

### Community 38 - "src/test/sync: fake-drive, drive"
Cohesion: 0.11
Nodes (21): CONFLICT_FILE_PREFIX, DriveError, DriveErrorKind, DriveFile, DriveRevision, FetchLike, GoogleDriveOptions, LOCK_FILE_PREFIX (+13 more)

### Community 39 - "src/store: import-repository, repositories"
Cohesion: 0.07
Nodes (12): CategorizationProvenance, ImportBatchRepository, SqliteImportBatchRepository, CategorizationProvenanceRepository, SqliteCategorizationProvenanceRepository, dump(), names(), schemaSignature() (+4 more)

### Community 40 - "src/sync: envelope, engine"
Cohesion: 0.08
Nodes (29): ConflictCopy, counts(), PendingConflict, SyncAbortedError, SyncConflict, SyncCounts, SyncEngineOptions, deriveVaultKeys() (+21 more)

### Community 41 - "src/ai: chat.test, chat"
Cohesion: 0.09
Nodes (27): AnthropicChatClient, buildAnthropicChatRequest(), buildOpenRouterChatRequest(), chat(), chatWithAnthropic(), chatWithOpenRouter(), describeAnthropicError(), openRouterReply() (+19 more)

### Community 42 - "src/app/assistant: cloud, assistant-cloud.test"
Cohesion: 0.11
Nodes (29): ChatDeps, ChatMessage, AiReadiness, askCloud(), AskCloudOptions, assistantContext(), AssistantTurn, buildAssistantInput() (+21 more)

### Community 43 - "src/app/transactions: commands, repositories"
Cohesion: 0.10
Nodes (27): DrillParams, addTransaction(), addTransfer(), deleteEntries(), editTransaction(), editTransfer(), newTransferId(), removeTransaction() (+19 more)

### Community 45 - "src/ai: settings, providers"
Cohesion: 0.12
Nodes (25): AI_PROVIDER_IDS, AiProviderInfo, ANTHROPIC_MODELS, DEFAULT_ANTHROPIC_MODEL, isAiProviderId(), activeModel(), AI_PURPOSES, AI_REMEMBERED_KEYS_KEY (+17 more)

### Community 46 - "src/domain/budget: errors, month"
Cohesion: 0.17
Nodes (21): CreateBudgetAssignmentInput, CategoryMonthResult, indexByCategory(), validateAssignments(), BudgetError, DuplicateBudgetAssignmentError, InvalidBudgetAssignmentError, InvalidMonthError (+13 more)

### Community 47 - "src/app/sync: SyncPanel, QrScanner"
Cohesion: 0.11
Nodes (27): useLiveSummaries(), formatSyncTime(), SyncStatusText, syncStatusText(), QrCode(), BarcodeDetectorCtor, BarcodeDetectorLike, canScanQr() (+19 more)

### Community 48 - "src/ai: settings, category-suggestions"
Cohesion: 0.10
Nodes (25): ChatInput, ChatRequest, AiModel, AiProviderId, AiSettingsStore, adoptLegacy(), AiProvidersPanelProps, isCategorizable() (+17 more)

### Community 49 - "src/components/ui: MonthNav, Popover"
Cohesion: 0.12
Nodes (22): OverlaysSection(), Drawer(), DrawerProps, MONTH_NAMES, MonthNav(), MonthNavProps, monthOf(), MonthPicker() (+14 more)

### Community 50 - "src/test/app: usePlan, goals-ui.test"
Cohesion: 0.10
Nodes (24): GoalsRoute(), InvestmentsRoute(), createScenario(), PlanRoute(), asError(), usePlan(), useStore(), renderAssistant() (+16 more)

### Community 51 - "src/app/investments: commands, useInvestments"
Cohesion: 0.13
Nodes (21): deleteHolding(), deletePrice(), HoldingInput, InvestmentField, InvestmentInputError, newId(), parseCostBasis(), parsePrice() (+13 more)

### Community 52 - "src/store: backup, repositories (2)"
Cohesion: 0.13
Nodes (22): formatQuantity(), loadInvestments(), categoryLabel(), loadOverview(), labelOf(), loadBaseline(), useTransactions(), exportBackup() (+14 more)

### Community 53 - "src/domain/categorization: errors, rule"
Cohesion: 0.15
Nodes (24): applyCategorizationRules(), CategorizePlan, RuleApplicationResult, suggestReceiptCategory(), CreateCategoryInput, restoreCategory(), CategorizationError, InvalidCategorizationProvenanceError (+16 more)

### Community 54 - "src/store: write-observer, store"
Cohesion: 0.09
Nodes (6): SqliteConnection, normalizeBackend(), SqliteStore, assertOpen(), observeWrites(), wrap()

### Community 55 - "src/test/app: preferences, assistant-preferences.test"
Cohesion: 0.09
Nodes (18): browserStorage, LEGACY_MODELS, LEGACY_SESSION_KEY, LEGACY_SETTINGS_KEY, LegacyEntries, loadAnswerWith(), PREFERENCE_KEY, readJson() (+10 more)

### Community 56 - "docs/architecture: FINANCIAL_ENGINE, AI_ARCHITECTURE"
Cohesion: 0.10
Nodes (11): AI Audit Trail, AIProvider Seam, Real Seams and Adapters, Integer Money in Schema, Ledger-Style Transactions, SQLite-WASM Store, Store Repository Seam, Financial Engine (Deep Module) (+3 more)

### Community 57 - "src/domain/money: errors, currency"
Cohesion: 0.14
Nodes (12): allocateMagnitude(), toNonNegativeIntegerWeight(), assertValidCurrency(), CurrencyCode, DEFAULT_CURRENCY, TWO_DECIMAL_CURRENCIES, AllocationError, CurrencyMismatchError (+4 more)

### Community 58 - "src/test/sync: engine-replace-key.test, engine-abort.test"
Cohesion: 0.11
Nodes (19): MemorySyncStateStorage, makeEngine(), makeEngine(), NOW, opened, setup(), lock(), addAccount() (+11 more)

### Community 59 - "src/app/theme: accent, text-size"
Cohesion: 0.15
Nodes (18): rootElement, ACCENT_KEY, ACCENT_OPTIONS, AccentPreference, applyAccentPreference(), DEFAULT_ACCENT, isAccentPreference(), readAccentPreference() (+10 more)

### Community 60 - "src/app/budget: commands, OverviewProvider"
Cohesion: 0.15
Nodes (24): BudgetRoute(), gotoCurrentMonth(), copyAssignments(), undo(), coverAmount(), coverFromReady(), resetAssignment(), saveAssignment() (+16 more)

### Community 61 - "src/app/goals: overview-performance.test, query"
Cohesion: 0.13
Nodes (24): AvailabilityPulse, availabilityPulse(), LIQUID_ACCOUNT_TYPES, liquidClearedBalances(), GoalDeadlineImpossible, PendingDelete, compareContributions(), compareText() (+16 more)

### Community 62 - ".github/workflows: claude"
Cohesion: 0.07
Nodes (28): if, permissions, runs-on, steps, types, types, jobs, claude (+20 more)

### Community 63 - "(root): package"
Cohesion: 0.09
Nodes (28): dependencies, @anthropic-ai/sdk@^0.128.0, @capacitor/core@^8.5.3, lucide-react@^1.38.0, @radix-ui/react-dropdown-menu@2.2.1, @radix-ui/react-popover@1.3.1, @radix-ui/react-select@2.4.1, @radix-ui/react-tooltip@1.4.1 (+20 more)

### Community 64 - "src/domain/budget: budget, budget-finish.test"
Cohesion: 0.16
Nodes (13): CoverInput, MONTH_NAMES, BudgetMonthModel, BudgetRow, BudgetData, GoalsRouteProps, BudgetAssignment, Budget (+5 more)

### Community 65 - "src/test/app: pwa-lifecycle.test, lifecycle"
Cohesion: 0.08
Nodes (10): PwaEnvironment, PwaRegistration, PwaServiceWorker, PwaWindow, FakeRegistration, FakeWindow, FakeWorker, RegistrationEvent (+2 more)

### Community 66 - "src/persistence/browser: sahpool-open, sahpool-open.test"
Cohesion: 0.15
Nodes (22): assertSahPoolFree(), DatabaseLockedError, DatabaseUnreadableError, describeError(), findPoolFiles(), hasPresenceMarker(), isNotFound(), OpenedSahPool (+14 more)

### Community 67 - "src/app/reports: useReports, useNetWorth"
Cohesion: 0.11
Nodes (17): currentGoalsMonth(), asError(), monthFromParams(), NetWorthData, useNetWorth(), isReportPeriod(), ReportPeriod, asError() (+9 more)

### Community 68 - "src/ai: anthropic-receipt, anthropic-receipt.test"
Cohesion: 0.13
Nodes (20): @anthropic-ai/sdk, AnthropicReceiptClient, AnthropicReceiptOptions, buildAnthropicReceiptRequest(), defaultClient(), describeError(), fileBlock(), readReceiptWithAnthropic() (+12 more)

### Community 69 - "src/app/transactions: ImportCsvPanel, import-preferences"
Cohesion: 0.14
Nodes (25): commitCsvImport, undoCsvImport, CSV_MAPPINGS_KEY, headerSignature(), isStringOrUndefined(), loadSavedMapping(), readAll(), saveMapping() (+17 more)

### Community 70 - "src/import: types, review"
Cohesion: 0.17
Nodes (21): rowStatus(), applyLedgerMatches(), excludedRowsReport(), LedgerMatchOptions, pickCandidate(), stripMatch(), RFC-4180, AcceptedImportRow (+13 more)

### Community 71 - "src/capture: alerts, alerts.test"
Cohesion: 0.15
Nodes (20): AlertSource, CapturedPurchase, DBS_PACKAGES, Entry, exactTotal(), filterQueuedAlerts(), groupAlerts(), hasCurrencyAmount() (+12 more)

### Community 72 - "src/receipts: file, reading"
Cohesion: 0.16
Nodes (20): blobToBase64(), bytesToBase64(), fitWithin(), isPdf(), MAX_IMAGE_FILE_BYTES, MAX_IMAGE_SIDE, MAX_PDF_FILE_BYTES, prepareReceiptFile() (+12 more)

### Community 73 - "(root): package, capacitor.config"
Cohesion: 0.08
Nodes (24): config, devDependencies, @axe-core/playwright@^4.13.0, @capacitor/android@^8.5.3, @capacitor/cli@^8.5.3, jsdom@^30.0.1, @playwright/test@^1.62.1, @testing-library/react@^16.3.3 (+16 more)

### Community 74 - "src/app/transactions: import-commands, statement-import-commands.test"
Cohesion: 0.13
Nodes (22): createCsvImportPreview(), createOfxImportPreview(), createQifImportPreview(), CsvImportApplicationPreview, defaults, formatName(), ImportApplicationPreview, ImportProviders (+14 more)

### Community 75 - "(root): tsconfig.app"
Cohesion: 0.08
Nodes (24): compilerOptions, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleDetection (+16 more)

### Community 76 - "src/test/persistence: fake-opfs, db-worker-open.test"
Cohesion: 0.12
Nodes (9): FakePool, loadWorker(), Resp, WorkerOptions, domError(), FakeDirectory, FakeFile, poolFiles() (+1 more)

### Community 77 - "src/domain/recurring: recurring, recurring.test"
Cohesion: 0.22
Nodes (20): save(), addDays(), advance(), bySchedule(), createRecurringItem(), CreateRecurringItemInput, daysInMonth(), dueDatesThrough() (+12 more)

### Community 78 - "src/app/pwa: lifecycle, PwaStatus"
Cohesion: 0.14
Nodes (14): createBrowserPwaEnvironment(), createPwaController(), INITIAL_STATE(), PwaController, PwaNetworkState, PwaState, PwaSupportState, PwaWorkerState (+6 more)

### Community 79 - "android/app/src: CaptureNotificationTextTest, CaptureNotificationsTest"
Cohesion: 0.16
Nodes (3): CaptureNotificationsTest, CaptureNotificationTextTest, CurrencyAmountFilterTest

### Community 80 - "e2e: fake-google, recurring-bills.spec"
Cohesion: 0.12
Nodes (6): CORS, FakeFile, FakeGoogle, parseMultipart(), TODAY, signIn()

### Community 81 - "src/domain/investments: quantity, scaled-decimal"
Cohesion: 0.17
Nodes (10): InvalidQuantityError, fail(), Quantity, assertScaledRange(), formatScaled(), parseScaledDecimal(), ScaledDecimalErrorFactory, trimScaled() (+2 more)

### Community 82 - "src/sync: drive, drive.test"
Cohesion: 0.14
Nodes (5): escapeQuery(), GoogleDrive, Call, client(), file

### Community 83 - "src/sync: recovery-code, engine.test"
Cohesion: 0.17
Nodes (18): base32Decode(), base32Encode(), checksum(), CHECKSUM_LABEL, formatRecoveryCode(), generateVaultKey(), normalizeRecoveryCode(), parseRecoveryCode() (+10 more)

### Community 84 - "(root): tsconfig.e2e"
Cohesion: 0.09
Nodes (21): compilerOptions, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleDetection, moduleResolution (+13 more)

### Community 85 - "src/app/recurring: commands, UpcomingBills"
Cohesion: 0.18
Nodes (15): confirmBill(), itemDueOn(), skipBill(), FREQUENCY_LABELS, RecurringSeed, seedFromItem(), BillFacts(), UpcomingBillsList() (+7 more)

### Community 86 - "src/app/format: backup-status, dates"
Cohesion: 0.19
Nodes (14): formatDate(), formatMonth(), formatShortMonth(), MONTH_NAMES, monthName(), DateText(), submit(), BackupStatus (+6 more)

### Community 87 - "src/app/pwa: lifecycle"
Cohesion: 0.20
Nodes (3): errorMessage(), PwaLifecycleController, listener()

### Community 88 - "(root): tsconfig.node"
Cohesion: 0.10
Nodes (20): compilerOptions, exactOptionalPropertyTypes, forceConsistentCasingInFileNames, isolatedModules, lib, module, moduleDetection, moduleResolution (+12 more)

### Community 90 - "e2e: accessibility.spec, assistant.spec"
Cohesion: 0.11
Nodes (6): ROUTES, CORS, AUGUST_ROWS, gotoShell(), openMoreAndSample(), @axe-core/playwright

### Community 91 - "e2e: budget.spec, keyboard.spec"
Cohesion: 0.11
Nodes (4): AXE_TAGS, goBudget(), portfolioBudget(), pickMonth()

### Community 92 - "e2e: helpers, multi-tab.spec"
Cohesion: 0.14
Nodes (9): AppState, AppStateReady, gotoSeededTransactions(), MONTH_NAMES, OFFLINE_CONDITIONS, ONLINE_CONDITIONS, readAppState(), ServiceWorkerReadiness (+1 more)

### Community 93 - "src/app/assistant: AssistantPage, ErrorBoundary"
Cohesion: 0.18
Nodes (13): AiProviderDetails(), AssistantPage(), onKeyDown(), submit(), FactCard(), nextStep(), ProviderSettings(), Reply() (+5 more)

### Community 94 - "src/app/reports: query, ratio"
Cohesion: 0.19
Nodes (16): balanceClassOf(), compareAccounts(), compareByValue(), loadReports(), flowOf(), netSpendingOf(), spendingItems(), sumBuckets() (+8 more)

### Community 95 - "src/test/domain: performance.test, repositories"
Cohesion: 0.12
Nodes (13): createHoldingPrice(), HoldingPriceRepository, portfolio(), usd(), p(), price(), accounts, holdings (+5 more)

### Community 98 - "src/test/persistence: sahpool-install-sim"
Cohesion: 0.14
Nodes (7): domError(), FakeDir, FakeFile, [libPath, wasmPath, scenario], poolNow, removed, root

### Community 100 - "src/persistence/browser: sahpool-install-guard, sahpool-install-guard.test"
Cohesion: 0.15
Nodes (8): definesSahPoolInstaller(), patchSahPoolInstall(), SAHPOOL_GUARD_MARKER, sahPoolInstallGuardPlugin(), LIB_DIR, LIB_ID, original, SimResult

### Community 101 - "src/test/app: data-invalidation.test, overview-refresh.test"
Cohesion: 0.15
Nodes (14): useOverview(), NetWorthProbe(), createStore(), openStores, Surfaces(), seedCurrent(), usd(), Figures() (+6 more)

### Community 102 - "src/app/settings: useDataManagement, store"
Cohesion: 0.17
Nodes (12): readLastDownloadedAt(), recordBackupDownloaded(), BackupSummary, ExportResult, restoreValidatedBackup(), DataManagementData, ExportPhase, IntegrityPhase (+4 more)

### Community 103 - "src/app/settings: backup-summary, data-commands"
Cohesion: 0.21
Nodes (11): backupFilename(), BackupSummaryCounts, describeBackup(), formatByteSize(), LEGACY_FORMAT_VERSION, OPTIONAL_COLLECTIONS, errorText(), exportBackupForDownload() (+3 more)

### Community 104 - "src/app/store: StoreFailure, errors"
Cohesion: 0.22
Nodes (13): DatabaseMissing(), IN_USE_COPY, StoreFailure(), StoreFailureProps, TechnicalDetails(), StoreBootOptions, StoreRetry, DatabaseInUseReason (+5 more)

### Community 105 - "src/test/ui: tokens.test"
Cohesion: 0.14
Nodes (13): card, channel(), contrast(), ds(), dsCss, luminance(), over(), page (+5 more)

### Community 106 - "docs/archive/design-rounds: capture-android"
Cohesion: 0.31
Nodes (8): adb(), capture(), key(), nodes(), run(), scroll(), touch(), tree()

### Community 108 - ".github/workflows: ci"
Cohesion: 0.12
Nodes (15): name, runs-on, timeout-minutes, concurrency, cancel-in-progress, group, jobs, android (+7 more)

### Community 109 - ".github/workflows: ci (2)"
Cohesion: 0.16
Nodes (16): steps, steps, if, name, run, uses, with, working-directory (+8 more)

### Community 110 - "src/test/security: headers, android-csp.test"
Cohesion: 0.27
Nodes (11): vite, meridianPwaPlugin(), androidCspPlugin(), CONTENT_SECURITY_POLICY, contentSecurityPolicyForMeta(), SECURITY_HEADERS, artifactsForMode(), htmlForMode() (+3 more)

### Community 111 - "src/store: repositories, errors (2)"
Cohesion: 0.26
Nodes (6): BulkBarProps, ReceiptDuplicateChoiceProps, Category, DuplicateRecordError, CategoryRepository, SqliteCategoryRepository

### Community 112 - "src/test/store: large-fixture, transaction"
Cohesion: 0.16
Nodes (14): TransactionSplit, ACCOUNTS, cents(), daysInMonth(), EXPENSE_ACCOUNT_IDS, EXPENSE_ACCOUNT_WEIGHTS, EXPENSE_CATEGORY_IDS, INCOME_CATEGORY_IDS (+6 more)

### Community 113 - "src/app/transactions: receipt-commands, AddScreen"
Cohesion: 0.23
Nodes (13): save(), writeLastAccount(), categorizeTransaction(), categorizeTransactions(), draftToTransaction(), saveTransaction(), fillMissingFromReceipt(), recordCategory() (+5 more)

### Community 114 - "src/store: repositories, rule"
Cohesion: 0.29
Nodes (3): CategorizationRule, CategorizationRuleRepository, SqliteCategorizationRuleRepository

### Community 115 - "src/persistence/browser: db.worker, sahpool-open"
Cohesion: 0.27
Nodes (13): classifyError(), handle(), init(), missingOpfsApis(), queue, refuseEmpty(), release(), reqIsInit() (+5 more)

### Community 116 - "src/test/app: transactions-ui.test, repositories"
Cohesion: 0.20
Nodes (7): openingBalanceOf(), openStores, renderTransfer(), threeRows(), usd(), User, wholeFoods()

### Community 118 - "e2e: appearance.spec, missing-database.spec"
Cohesion: 0.21
Nodes (5): openSettings(), waitForAppState(), waitForReadyState(), gotoSeed(), openPhone()

### Community 119 - "src/test/app: data-management-ui.test, useDataManagement"
Cohesion: 0.18
Nodes (8): RESTORE_CONFIRMATION_WORD, newStore(), NOW(), openStores, panelOptions(), renderPanel(), uploadBackup(), validateBackup()

### Community 120 - "src/security: style-singleton, inline-style-guard.test"
Cohesion: 0.19
Nodes (6): styleHookSingleton(), Stylesheet, stylesheetSingleton(), styleSingleton(), supportsAdoptedSheets(), FakeSheet

### Community 121 - "src/store: capability, capability.test"
Cohesion: 0.27
Nodes (12): classifyDurability(), DurabilityState, hasOpfsSupport(), hasSecureContext(), hasWorkerSupport(), inspectStorage(), privateModeRiskOf(), readCapability() (+4 more)

### Community 122 - "e2e: import.spec, receipts.spec"
Cohesion: 0.17
Nodes (7): openTransactionsAction(), mapAndReview(), mixed, supported, CORS, PNG, ofx

### Community 123 - ".github/ISSUE_TEMPLATE: agent-task"
Cohesion: 0.15
Nodes (12): description, label, placeholder, body, attributes, id, type, validations (+4 more)

### Community 124 - "src/capture: native, CaptureNotificationNavigation"
Cohesion: 0.24
Nodes (10): CaptureNotificationNavigation(), sourceForPackage(), CaptureStatus, isNativeApp(), nativeCaptureQueue, onCaptureNotificationTap(), plugin, RawAlert (+2 more)

### Community 125 - "docs/drafts: agent-implement.draft"
Cohesion: 0.18
Nodes (12): AGENT_PAT, EVENT, GH_TOKEN, INPUT_ISSUE, LABELED_ISSUE, steps, steps, env (+4 more)

### Community 126 - ".github/workflows: android-release"
Cohesion: 0.17
Nodes (11): concurrency, cancel-in-progress, group, jobs, name, on, push, workflow_dispatch (+3 more)

### Community 127 - "src/pwa: vite-plugin, pwa-vite-plugin.test"
Cohesion: 0.21
Nodes (8): BuildOutput, contentHash(), isBuildOutput(), STATIC_URLS, staticAssetHash(), bundle(), Emitted, generate()

### Community 129 - "docs/archive/secure-sync: capabilities"
Cohesion: 0.18
Nodes (6): { chromium }, fs, http, { once }, os, path

### Community 130 - "src/test/app: receipt-scan-ui.test"
Cohesion: 0.22
Nodes (8): mount(), openRouterReply(), pdf, pdfModel, photo, reachDuplicate(), usd(), visionModel

### Community 131 - "docs/drafts: agent-implement.draft (2)"
Cohesion: 0.20
Nodes (10): issue, description, required, types, on, issues, schedule, workflow_dispatch (+2 more)

### Community 132 - "e2e: pwa-offline.spec, helpers"
Cohesion: 0.20
Nodes (4): browserOffline(), waitForServiceWorkerControl(), DIST, distFiles()

### Community 133 - "e2e: investments.spec"
Cohesion: 0.29
Nodes (7): addHolding(), holdingRow(), humanDate(), openInvestments(), openSettings(), savePrice(), sidebar()

### Community 134 - "(root): package (2)"
Cohesion: 0.20
Nodes (10): scripts, android:sync, build, dev, preview, test, test:e2e, test:e2e:matrix (+2 more)

### Community 135 - "src/app/settings: download, download.test"
Cohesion: 0.20
Nodes (7): DataManagementPanelProps, DownloadAction, fileSave, FileSavePlugin, UseDataManagementOptions, TransactionsPageOptions, native

### Community 137 - "docs/drafts: agent-implement.draft (3)"
Cohesion: 0.22
Nodes (9): BRANCH, ISSUE, RUN_URL, env, if, needs, runs-on, timeout-minutes (+1 more)

### Community 138 - "e2e: browser-matrix-helpers, browser-matrix.spec"
Cohesion: 0.33
Nodes (5): missingWorkerOpfsApis(), OPFS_UNAVAILABLE_MESSAGE, REFUSAL_TITLE, removeOpfsFromDbWorker(), expectRefusedState()

### Community 139 - ".github/workflows: android-release (2)"
Cohesion: 0.22
Nodes (9): GH_TOKEN, KEYSTORE_BASE64, steps, env, if, name, run, uses (+1 more)

### Community 140 - ".github/workflows: android-release (3)"
Cohesion: 0.22
Nodes (9): MERIDIAN_KEY_ALIAS, MERIDIAN_KEY_PASSWORD, MERIDIAN_KEYSTORE_PASSWORD, MERIDIAN_VERSION_CODE, release, env, name, runs-on (+1 more)

### Community 142 - "src/capture: native, CapturedSpendingPanel"
Cohesion: 0.22
Nodes (3): CapturedSpendingPanelProps, CapturedAlert, CaptureQueue

### Community 143 - "src/security: inline-style-guard"
Cohesion: 0.33
Nodes (5): INLINE_STYLE_SIGNATURES, inlineStyleGuardPlugin(), isPackage(), patchInlineStyles(), replaceExactlyOnce()

### Community 146 - "docs/drafts: agent-implement.draft (4)"
Cohesion: 0.25
Nodes (7): concurrency, cancel-in-progress, group, env, GH_REPO, MAX_OPEN_AGENT_PRS, name

### Community 147 - ".github/workflows: android-release (4)"
Cohesion: 0.25
Nodes (8): with, cache, distribution, java-version, name, node-version, path, retention-days

### Community 149 - "src/import: limits, limits.test"
Cohesion: 0.46
Nodes (5): assertFileSize(), FileTooLargeError, MAX_BACKUP_FILE_BYTES, MAX_IMPORT_FILE_BYTES, megabytes()

### Community 150 - "src/test/app: budget-ui.test"
Cohesion: 0.32
Nodes (5): expense(), income(), MONTH, openStores, usd()

### Community 151 - "src/test/domain: budget-calc.test"
Cohesion: 0.43
Nodes (7): asg(), CategoryResult, checking, expense(), ledgerOf(), money(), monthResultsBuilder()

### Community 153 - "src/test/domain: property.test"
Cohesion: 0.57
Nodes (6): asg(), at(), atDate(), build(), checking, money()

### Community 155 - "docs/drafts: agent-implement.draft (5)"
Cohesion: 0.33
Nodes (6): jobs, pick, issue, if, outputs, runs-on

### Community 156 - "scripts: regenerate-android-assets"
Cohesion: 0.73
Nodes (5): Draw-Mark(), Draw-RoundedRectangle(), Get-Value(), New-Graphics(), Save-LauncherImage()

### Community 158 - "(root): vercel"
Cohesion: 0.33
Nodes (5): buildCommand, headers, outputDirectory, rewrites, $schema

### Community 159 - "docs/drafts: agent-implement.draft (6)"
Cohesion: 0.40
Nodes (5): with, cache, fetch-depth, node-version, persist-credentials

### Community 160 - ".github/workflows: ci (3)"
Cohesion: 0.40
Nodes (5): on, pull_request, push, workflow_dispatch, branches

### Community 169 - "docs/drafts: agent-implement.draft (7)"
Cohesion: 0.50
Nodes (4): permissions, contents, issues, pull-requests

### Community 170 - ".github/workflows: ci (4)"
Cohesion: 0.50
Nodes (4): name, runs-on, timeout-minutes, e2e

### Community 171 - "src/app/investments: format, query"
Cohesion: 0.50
Nodes (3): formatUnitPrice(), priceRow(), serializeHoldingPrice()

## Knowledge Gaps
- **5 isolated node(s):** `RFC-4180`, `RFC-4180`, `Budget Rollover Semantics`, `SQLite-WASM Store`, `WCAG 2.2 AA + WebUI Floor`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1344 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **44 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `src/test/app: AppShell, nav` to `src/test/store: import-detach.test, import-batch-derived.test`, `src/app/sections: SettingsPage, BudgetPage`, `src/components/ui: Dialog, overlayBack`, `src/persistence/browser: errors, tab-lock`, `src/app/transactions: TransactionsPage, day-groups`, `src/app/goals: GoalsPage, PlanPage`, `src/domain/planning: scenario, projection`, `src/app/overview: OverviewPage, HomeParts`, `src/viz: selectors, FinancialLineChart`, `src/test/app: StoreProvider, transactions-phone-activity.test`, `src/persistence: schema, store`, `src/domain/goals: errors, goals.test`, `src/test/app: mobile-home.test, overview-query.test`, `src/app/transactions: ImportStatementPanel, ImportCsvPanel`, `src/sync: google-auth, state`, `src/app/transactions: query, export`, `src/app/store: state-reporter, boot`, `src/domain/ledger: ledger, query`, `src/domain/ledger: historical, stage10-financial-audit.test`, `src/domain/investments: errors, valuation`, `docs/archive/design-rounds: capture-layout-follow-up, pwa-service-worker.test`, `src/test/domain: transaction-form-splits.test, transfer.test`, `src/import: ofx, qif`, `src/app/reports: ReportsPage, selectors`, `src/app: App, net-worth-ui.test`, `src/import: csv, types`, `src/domain/ledger: errors, ledger`, `src/test/sync: fake-drive, drive`, `src/sync: envelope, engine`, `src/ai: chat.test, chat`, `src/app/assistant: cloud, assistant-cloud.test`, `src/app/transactions: commands, repositories`, `src/ai: settings, providers`, `src/domain/budget: errors, month`, `src/ai: settings, category-suggestions`, `src/components/ui: MonthNav, Popover`, `src/test/app: usePlan, goals-ui.test`, `src/app/investments: commands, useInvestments`, `src/domain/categorization: errors, rule`, `src/test/app: preferences, assistant-preferences.test`, `src/domain/money: errors, currency`, `src/test/sync: engine-replace-key.test, engine-abort.test`, `src/app/theme: accent, text-size`, `src/app/budget: commands, OverviewProvider`, `src/app/goals: overview-performance.test, query`, `(root): package`, `src/domain/budget: budget, budget-finish.test`, `src/test/app: pwa-lifecycle.test, lifecycle`, `src/persistence/browser: sahpool-open, sahpool-open.test`, `src/ai: anthropic-receipt, anthropic-receipt.test`, `src/import: types, review`, `src/capture: alerts, alerts.test`, `src/receipts: file, reading`, `(root): package, capacitor.config`, `src/app/transactions: import-commands, statement-import-commands.test`, `src/test/persistence: fake-opfs, db-worker-open.test`, `src/domain/recurring: recurring, recurring.test`, `src/app/pwa: lifecycle, PwaStatus`, `src/sync: drive, drive.test`, `src/sync: recovery-code, engine.test`, `src/app/format: backup-status, dates`, `src/app/reports: query, ratio`, `src/test/domain: performance.test, repositories`, `src/persistence/browser: sahpool-install-guard, sahpool-install-guard.test`, `src/test/app: data-invalidation.test, overview-refresh.test`, `src/app/settings: backup-summary, data-commands`, `src/app/store: StoreFailure, errors`, `src/test/ui: tokens.test`, `src/test/security: headers, android-csp.test`, `src/test/app: transactions-ui.test, repositories`, `src/test/app: data-management-ui.test, useDataManagement`, `src/security: style-singleton, inline-style-guard.test`, `src/store: capability, capability.test`, `src/capture: native, CaptureNotificationNavigation`, `src/pwa: vite-plugin, pwa-vite-plugin.test`, `src/test/app: receipt-scan-ui.test`, `src/app/settings: download, download.test`, `src/import: limits, limits.test`, `src/test/app: budget-ui.test`, `src/test/domain: budget-calc.test`, `src/test/domain: property.test`, `src/security: aria-hidden, aria-hidden.test`?**
  _High betweenness centrality (0.127) - this node is a cross-community bridge._
- **What connects `RFC-4180`, `RFC-4180`, `Budget Rollover Semantics` to the rest of the system?**
  _5 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `src/test/store: import-detach.test, import-batch-derived.test` be split into smaller, more focused modules?**
  _Cohesion score 0.04422332780541736 - nodes in this community are weakly interconnected._
- **Why does `Money` connect `src/app/overview: query, models` to `src/test/store: import-detach.test, import-batch-derived.test`, `src/app/sections: SettingsPage, BudgetPage`, `src/components/ui: Dialog, overlayBack`, `src/test/app: receipt-scan-ui.test`, `src/store: repositories, errors`, `src/test/domain: property.test`, `src/app/goals: GoalsPage, PlanPage`, `src/domain/planning: scenario, projection`, `src/app/overview: OverviewPage, HomeParts`, `src/test/app: AppShell, nav`, `src/viz: selectors, FinancialLineChart`, `src/test/app: StoreProvider, transactions-phone-activity.test`, `src/persistence: schema, store`, `src/domain/goals: errors, goals.test`, `src/test/app: mobile-home.test, overview-query.test`, `src/app/transactions: ImportStatementPanel, ImportCsvPanel`, `src/store: row-mapping, plan-repository`, `src/app/transactions: query, export`, `src/app/store: state-reporter, boot`, `src/app/transactions: CategorySuggestions, Field`, `src/domain/ledger: ledger, query`, `src/domain/ledger: historical, stage10-financial-audit.test`, `src/app/transactions: CapturedSpendingPanel, ReceiptScanPanel`, `src/domain/investments: errors, valuation`, `src/test/app: budget-ui.test`, `src/test/domain: transaction-form-splits.test, transfer.test`, `src/import: ofx, qif`, `src/app/transactions: TransactionForm, AddScreen`, `src/app/reports: ReportsPage, selectors`, `src/app: App, net-worth-ui.test`, `src/store: backup, repositories`, `src/app/assistant: engine, types`, `src/import: csv, types`, `src/domain/ledger: errors, ledger`, `src/app/assistant: cloud, assistant-cloud.test`, `src/app/transactions: commands, repositories`, `src/domain/budget: errors, month`, `src/ai: settings, category-suggestions`, `src/test/app: usePlan, goals-ui.test`, `src/app/investments: commands, useInvestments`, `src/store: backup, repositories (2)`, `src/domain/categorization: errors, rule`, `src/domain/money: errors, currency`, `src/test/sync: engine-replace-key.test, engine-abort.test`, `src/app/budget: commands, OverviewProvider`, `src/app/goals: overview-performance.test, query`, `src/domain/budget: budget, budget-finish.test`, `src/import: types, review`, `src/capture: alerts, alerts.test`, `src/app/transactions: import-commands, statement-import-commands.test`, `src/domain/recurring: recurring, recurring.test`, `src/app/recurring: commands, UpcomingBills`, `src/app/reports: query, ratio`, `src/test/domain: performance.test, repositories`, `src/test/app: data-invalidation.test, overview-refresh.test`, `src/app/settings: backup-summary, data-commands`, `src/test/store: large-fixture, transaction`, `src/test/app: transactions-ui.test, repositories`, `src/test/domain: budget-calc.test`?**
  _High betweenness centrality (0.086) - this node is a cross-community bridge._
- **Should `src/app/sections: SettingsPage, BudgetPage` be split into smaller, more focused modules?**
  _Cohesion score 0.04794079794079794 - nodes in this community are weakly interconnected._
- **Why does `react` connect `src/components/ui: Dialog, overlayBack` to `src/app/sections: SettingsPage, BudgetPage`, `src/app/transactions: TransactionsPage, day-groups`, `src/app/goals: GoalsPage, PlanPage`, `src/app/overview: OverviewPage, HomeParts`, `src/test/app: AppShell, nav`, `src/viz: selectors, FinancialLineChart`, `src/test/app: StoreProvider, transactions-phone-activity.test`, `src/domain/goals: errors, goals.test`, `src/test/app: mobile-home.test, overview-query.test`, `src/app/transactions: ImportStatementPanel, ImportCsvPanel`, `src/sync: google-auth, state`, `src/app/store: state-reporter, boot`, `src/app/transactions: CategorySuggestions, Field`, `src/app/transactions: CapturedSpendingPanel, ReceiptScanPanel`, `src/app/transactions: TransactionForm, AddScreen`, `src/app/reports: ReportsPage, selectors`, `src/app: App, net-worth-ui.test`, `src/app/assistant: cloud, assistant-cloud.test`, `src/ai: settings, providers`, `src/domain/budget: errors, month`, `src/app/sync: SyncPanel, QrScanner`, `src/components/ui: MonthNav, Popover`, `src/test/app: usePlan, goals-ui.test`, `src/app/investments: commands, useInvestments`, `src/test/app: preferences, assistant-preferences.test`, `src/app/theme: accent, text-size`, `src/app/budget: commands, OverviewProvider`, `(root): package`, `src/domain/budget: budget, budget-finish.test`, `src/app/reports: useReports, useNetWorth`, `src/app/pwa: lifecycle, PwaStatus`, `src/app/recurring: commands, UpcomingBills`, `src/app/format: backup-status, dates`, `src/app/assistant: AssistantPage, ErrorBoundary`, `src/test/app: data-invalidation.test, overview-refresh.test`, `src/app/settings: useDataManagement, store`, `src/app/settings: backup-summary, data-commands`, `src/app/store: StoreFailure, errors`, `src/security: style-singleton, inline-style-guard.test`, `src/capture: native, CaptureNotificationNavigation`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Should `src/components/ui: Dialog, overlayBack` be split into smaller, more focused modules?**
  _Cohesion score 0.03519599666388657 - nodes in this community are weakly interconnected._