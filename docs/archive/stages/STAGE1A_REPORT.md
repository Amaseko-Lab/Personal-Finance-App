# STAGE1A_REPORT.md — Stage 1A Completion Report

> Stage 1A: minimum production-quality foundation + the authoritative `Money` primitive. **No later-domain concepts.** Stopped for review before Stage 1B.

## 1. Files created (important)

```
package.json            # scripts: dev / build / test / test:watch / typecheck
tsconfig.json           # solution references
tsconfig.app.json       # strict app config (src) — all requested compiler safeguards
tsconfig.node.json      # node-tooling config (vite/vitest config)
vite.config.ts          # Vite SPA, static dist/ (Vercel-ready)
vitest.config.ts        # Vitest, node environment (pure domain tests; DOM later)
index.html
.gitignore              # + node_modules/, dist/, *.local
src/app/main.tsx        # React root mount (StrictMode)
src/app/App.tsx         # minimal shell proving scaffold runs + Money smoke
src/domain/money/index.ts         # module barrel (no React)
src/domain/money/money.ts         # Money class + BigInt rationale
src/domain/money/parse.ts         # strict canonical-decimal parser
src/domain/money/allocate.ts      # BigInt-exact deterministic allocation
src/domain/money/currency.ts      # ISO 4217 code + default (USD)
src/domain/money/serialization.ts # MoneySerialized shape
src/domain/money/errors.ts        # MoneyError | InvalidMoneyError | CurrencyMismatchError | AllocationError
src/test/domain/money/parse.test.ts
src/test/domain/money/money.test.ts
src/test/domain/money/allocate.test.ts
src/test/domain/money/serialization.test.ts
```

`src/components/` and `src/styles/` are intentionally **not** created yet (no UI work this stage; they land with the design/token stage to avoid empty dirs).

## 2. Dependencies added (why)

| Dep | Kind | Why |
|-----|------|-----|
| `react`, `react-dom` ^19.2 | runtime | Render layer. |
| `vite` | dev | Build/dev server (SPA). |
| `@vitejs/plugin-react` | dev | React Fast Refresh + JSX transform. |
| `typescript` | dev | Strict compiler + typecheck gate. |
| `vitest` | dev | Unit/property tests (node env for the pure domain). |
| `@types/react`, `@types/react-dom` | dev | React typings. |
| `@types/node` | dev | Node typings for the vite/vitest config files (they typecheck under `tsconfig.node.json`). |

**Deliberately not added yet:** Next.js, state-management libs, charting, AI, database, Graphify, large component libraries — all deferred to the stages that justify them.

## 3. Money design

- **Representation:** `BigInt` **minor units** (100 per major unit) inside an **immutable, framework-independent class**. `BigInt` chosen over `number` to remove the `2^53` safe-integer ceiling across decades of aggregates and long-horizon projections, and to guarantee exact integer arithmetic with explicit lossless serialization. Full rationale is the header comment in `money.ts`. `minorUnits` is readonly; the constructor is private; all construction goes through validated factories.
- **Public API:** `Money.zero / fromMinorUnits / fromDecimalString / fromJSON`; `isZero / isPositive / isNegative / isNonZero / sign`; `plus / minus / negated / abs`; `equals / compareTo / isGreaterThan…`; `allocate / allocateEqually`; `toDecimalString / toIntegerMinorUnitsString / toJSON`; `format(locale)`.
- **Parsing policy:** strict canonical decimal (`"10.99"` → 1099n). Rejects **more than two decimal places** (no silent rounding), surrounding whitespace, currency symbols, thousands separators, scientific notation, empty/NaN input. The domain parser never guesses locale; locale-aware input parsing is a UI-boundary responsibility later.
- **Allocation policy:** `allocate(weights)` / `allocateEqually(n)` use **BigInt-exact largest-remainder** with an index tie-break — deterministic and always `sum(parts) === original` (no minor unit created/lost). Supports equal, weighted, negative, zero, and single-recipient splits.
- **Serialization:** `toJSON()` emits `{ minorUnits: "<exact integer string>", currency }`; `fromJSON` validates and round-trips losslessly (BigInt is not JSON-native, so the string form is explicit and exact).

## 4. Tests — 4 files, 83 cases, 0 failures

- **parse.test.ts** — valid/invalid decimals, extra decimals, whitespace, negatives, symbols, grouping, scientific notation, large-beyond-2^53 exactness.
- **money.test.ts** — construction (zero/+/−/unsafe-int), sign checks, equality/comparison (+ cross-currency throws, negative ordering, `-0` safe antisymmetry), arithmetic (add/sub/neg/abs, zero identities, no operand mutation), property-style identities over a sample grid (`add∘sub` inverse, negation involution, `abs`, antisymmetry).
- **allocate.test.ts** — equal & uneven-remainder splits, weighted splits, one-recipient, zero, negative, currency preservation, and a **grid invariant check** (sum === total across many weight×total combos).
- **serialization.test.ts** — decimal cannon form, JSON round-trip/lossless, malformed-JSON rejection, formatting boundary (exact `$10.99`, no mutation, locale/currency).

Every named production concern in the Stage 1A brief is covered.

## 5. Verification (all commands pass)

| Gate | Result |
|------|--------|
| `npm install` | clean, 0 vulnerabilities |
| `npm run typecheck` | exit 0 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `forceConsistentCasing…`) |
| `npm test` (`vitest run`) | **4 files · 83 tests · 0 failures** |
| `npm run build` | production build OK → static `dist/` (no server runtime) — Vercel-ready |
| Dev-server smoke | served `index.html` HTTP 200, root + `main.tsx` transform OK |

Lint was **not** configured this stage (avoided speculative tooling; the brief permits skipping it). A `lint` script is not present, so no script references a nonexistent tool.

## 6. Architecture notes / assumption changes

- **One Stage 0.5 assumption changed:** the provisional `Money` shown in `FINANCIAL_ENGINE.md` was `number`-backed (`cents`), flagged "bigint for later." Stage 1A **committed to BigInt now** (stronger for this product; cheapest time to lock a representation that is expensive to reverse). `FINANCIAL_ENGINE.md` Money model updated to match, with the type renamed `cents` → `minorUnits` to reflect the 100-per-major-unit convention.
- Everything else (deep-module engine, integer money, seams for storage/AI/import, Graphify-as-dev-tool, Vite SPA decision) is unchanged and carried.
- **Boundaries honored:** `src/domain/**` contains no React, no lifecycle, no DOM — it is pure TS and runs under Vitest's node env. The app shell (`src/app/`) consumes the domain via `Money.format` for the smoke.

## 7. Exact next task (Stage 1B — NOT begun)

**Implement the `Transaction` + `Ledger` model, account balance derivation, and transfer semantics using `Money`, with the engine acceptance scenario as the first automated test** (checking/savings/transfer/split, asserting balances/net-worth/ordinary-spending — STAGE1_PLAN Phases 2–3). Stopped here for review.