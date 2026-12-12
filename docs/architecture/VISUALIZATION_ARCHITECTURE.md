# VISUALIZATION_ARCHITECTURE.md — Charting, the Adapter, and Chart Semantics

> Stage 0.5. Now that **Graphify** is actually installed and inspected, this document corrects the earlier provisional "custom SVG engine (visx primitives)" note in ARCHITECTURE.md and defines how financial charts are built without coupling visualization to domain logic.

## 1. What Graphify actually is (correcting the Stage 0 assumption)

**Finding (Stage 0.5, exercised the installed tool):** `graphify` is a **codebase knowledge-graph / GraphRAG tool**, *not* a chart-rendering library. It:
- Builds a persistent knowledge graph (nodes/edges/communities) from a folder of code/docs/papers/images.
- Exposes `graphify query | path | explain`, HTML/JSON/GraphML/Neo4j/FalkorDB export, community detection, and a GRAPH_REPORT.md audit.
- Has **no** primitives for rendering financial timelines, axes, tooltips, series, canvases, or any data-viz output.

It is valuable for **developer navigation and architecture auditing** (we have already used its report + query on the Stage 0 corpus) — it is *not* a candidate for displaying net-worth curves, category bars, or projections to end users. Any plan to "render charts with Graphify" is a category error.

**Where Graphify rightly lives:** a developer/contribution tool, not a runtime or chart-stack dependency. It stays out of the product bundle and out of the financial pipeline.

## 2. Visualization boundary (the seam)

The domain must never depend on a rendering library, and no chart shape may leak into the financial model.

```
Financial engine / query output
            │  (pure, integer money, domain-shaped: balances, budgets, series)
            ▼
   Visualization selectors   …pure functions, engine-query aware
            │
            ▼
   Visualization-neutral models   …only shapes a chart needs
            │
            ▼
   Chart adapter   …turns neutral models into the chosen renderer's scene
            │
            ▼
   Chart components   (React; SVG or canvas per plot type)
```

**Rules (hard):**
1. **No chart lib imports in `engine/`.** The engine returns domain values only.
2. **Domain types never carry chart-specific shape** (no pixel coords, no series/axis config on a `Money` / transaction / budget).
3. The adapter is the only translator; it can be swapped (SVG ↔ canvas ↔ a third-party lib) without touching domain or the neutral models.

### Visualization-neutral models (the contract the adapter maps)

These types are defined by *what a chart needs to render*, not by domain structures. They live outside the engine.

```ts
type IsoDate = string;            // 'YYYY-MM-DD' — same lexical convention as the ledger

interface TimeSeriesPoint {       // a single (date, value) sample
  date: IsoDate;
  value: Money;                   // EXACT money (BigInt minor units), never a float
}
interface TimeSeries {             // monotonic samples
  label: string;
  points: TimeSeriesPoint[];
}

interface CategorySeries {        // e.g. spend by category
  label: string;
  value: number;                  // minor units
  share: number;                  // 0..1
}

interface ProjectionSeries {       // periods with a forecast flag
  label: string;
  points: Array<{ date: IsoDate; value: number; projected: boolean }>;
}

interface ScenarioSeries {         // one scenario vs baseline
  scenarioId: string;
  label: string;
  points: TimeSeriesPoint[];
}

interface RangeSeries {            // planned/uncertainty band (min/typical/max)
  label: string;
  points: Array<{ date: IsoDate; low: number; typ: number; high: number }>;
}

interface Annotation { date: IsoDate; text: string; kind: 'info' | 'goal' | 'event'; }

interface FinancialAxisFormat { style: 'currency' | 'percent' | 'count'; precisionHint: 'compact' | 'exact'; }
```

These map to what the actual product charts consume (see §5). Adding types later is cheap; the hard rule is that the engine never emits these.

*The exact types are refined when the first real chart is built; do not over-engineer the set up front.*

**Stage 10 refinement (implemented).** The first real chart was built in Stage 10 (the Overview net-worth history line), so the money boundary above is now settled and is no longer provisional:

- The shipped neutral models live in `src/viz/models.ts` (`MoneyTimeSeries`, `MonthlyFlowSeries`, `ChartTableModel`). Every financial value is an exact `Money` (BigInt minor units) — **not** the `number` sketch shown above.
- `src/viz/selectors.ts` maps those models to table models and contains **no money arithmetic at all**; the application read models supply every derived value (including each point's `change`).
- `lineChartGeometry` is the one and only place a `Money` becomes a finite `number`, and only for SVG coordinates. Those numbers never aggregate, compare, round, or replace an accessible value; min/max are compared as integers.
- The `CategorySeries`, `ProjectionSeries`, `ScenarioSeries` and `RangeSeries` sketches remain unbuilt aspirational shapes — category-mix reports and projections are explicit non-goals of the approved stage, and no renderer consumes them today. *(Stage 10 wording; see the Stage 14 refinement below for `CategorySeries`.)*

**Stage 14 refinement (implemented).** `CategorySeries` is now built (`src/viz/models.ts`) and supersedes the `number`/`share` sketch above: each item carries an exact signed `Money` **net spending** value (charge +, net refund −) with a `SpendingDirection`, the series carries a read-model-supplied exact `total` that the items sum to, and there is deliberately **no** `share` (a float, and meaningless with net refunds). `MonthlySpendingSeries` carries exact monthly net spending. `barGeometry` joins `lineChartGeometry` as the only `Money → number` points (bar positions only); `categorySeriesTable`/`monthlySpendingTable` are pure identity mappings. The `CategoryBreakdown` primitive shipped as an accessible table with `aria-hidden` CSS bars (`MoneyBar`), not a treemap. See `docs/archive/stages/STAGE14_REPORT.md`.

## 3. Financial chart semantics (charts must mean something)

Financial charts are assertions about money, not decoration. These standards are **commitments**.

### 3.1 Historical vs projected data — never color-only

A user must instantly tell where reality ends and a projection begins. Use **at least two** of:
- **Line treatment:** solid stroke for historical, dashed for projected.
- **Opacity / band fill**: projected fill visibly lighter.
- **Regional separation**: a vertical "now" divider + shaded background region for the forecast zone.
- **Labels**: a distinct "Projected" eyebrow and axis region label.

The projection boundary is a single, shared token concept so it stays identical across every chart.

### 3.2 Positive vs. negative values — meaning, not "green = good"

Green/red are **not** universally good/bad. The sign color encodes *financial semantics decided per chart*, and is always paired with a symbol (+, −, arrow), never color alone:
- An expense is *negative* for cash flow but its color choice reflects the dimension shown.
- A larger investment contribution is a cash outflow yet positive progress — present it in the progress dimension's positive treatment, not the cash dimension.
- **Debt reduction** is negative account movement but positive financial progress — label it and use the progress palette, not a "loss" palette.

Decide each chart's semantic in its spec; record the chosen sign+color+symbol trio so it's auditable.

### 3.3 Scenario comparison — tell scenarios apart without a rainbow

Support a **baseline** (visually primary) plus a few peers. Use a combination of line weight/opacity + a **short inline label** (not a 12-entry legend) so optimistic / conservative / custom are readable on the plot itself. Bound the number of overlaid scenarios on one canvas (recommend max 3–4) to protect readability; put the rest behind a toggle.

### 3.4 Precision — compact axes, exact tooltips

- **Axes**: compact currency labels (`$10k`, `$250k`, `$1.2M`); consistent app-wide.
- **Tooltips / focus values:** exact minor units formatted per the app currency rules (tabulated, signed).
- One `FinancialAxisFormat` drives both, so compact vs exact never drifts.

### 3.5 Accessibility of charts

A chart is never the only representation of important data. Every major chart has an **accessible data table** or **textual summary** (and, if low-importance, an `aria-hidden` with a short `aria-label`). SVG shapes get `role="img"` + descriptive `aria-label`; interactive elements (hover/click points) are keyboard-reachable. Color-coded series also have a pattern/legend distinction.

## 4. Chart semantics vocabulary

The product's chart vocabulary is captured in meridian-ds/DESIGN.md (chart colours and motion) and section 7 below. Canonical types: net worth (area/line), income vs. expense (bars), budget pulse (envelope bars), category mix (treemap/sunburst), cash flow (waterfall), month-compare, projection/time-series, scenario compare, sparkline, and the goal progress ring/bars.

## 5. Visualization primitive library (the smallest useful set)

Don't build every possible chart. This is the initial, smallest set that covers the MVP, with the rendering approach each uses **and why**:

| Primitive | Use | Renderer | Why |
|-----------|-----|----------|-----|
| `FinancialLineChart` | net worth over time, account balance history, income-vs-expense trend, projection series | SVG (custom, thin) | data-dense, precise, crisp at rest; a few hundred points; easy AA + pattern treatment |
| `CashFlowChart` | monthly inflow/outflow (waterfall or bars) | SVG (custom) | bars/waterfall; simple geometry |
| `CategoryBreakdown` | category mix | SVG treemap/sunburst for primary regions; simple list as fallback | readable density; treemap is one compact primitive |
| `BudgetProgress` | envelope spend vs allocated | Bars (CSS) within existing dense components | budget pulse is UI, not a plot; CSS bars are cheapest + accessible |
| `GoalProgress` | savings goal progress | Bars/ring (CSS/SVG) | progress is a simple ratio; cheap + accessible |
| `Sparkline` | mini-trend in tables/headers | SVG (custom, unit-invisible) | lots of them; must be cheap to render |
| `ProjectionChart` | projected net worth / retirement trajectory / scenario compare | SVG (custom) with projected-region band | needs the historical-vs-projected treatment (§3) |
| `ScenarioComparison` | overlay of scenarios | SVG (custom) | bounded series + inline labels |
| `RangeSeries` | uncertainty bands | SVG (custom, band fill) | low/typ/high rendering |

Composition of the primitive: shared `FinancialTooltip`, `FinancialLegend`, `ProjectionBoundary` (the "now" divider + forecast shading), and `ChartAnnotation`. These are small shared pieces, not a framework.

**Renderer rationale:** the heavy lifting here is *dense, precise, quiet* SVG that we fully control for AA, pattern, and projected treatment. **Canvas** is reserved for the rare high-point-count cases (e.g. 30–50y daily-resolution projection, >~5k points) — the adapter makes swapping a given primitive to canvas a local change. We deliberately do **not** adopt a big chart library; the primitives are small enough to own, and owning them is the only way to get the bespoke financial look and the semantic treatment.

## 6. Performance guidelines for charts

Realistic workloads to plan for:
- 10 years of monthly history (~120 pts), 30–50 years of monthly projections (~360–600 pts).
- Daily transaction aggregates over many accounts (potentially >2k pts).
- Multiple projection scenarios + uncertainty ranges (a few bands).

Guidelines (do not prematurely optimize — but draw the boundaries now):
- **Memoize selectors** at the viz-adapter boundary: engine query output → neutral model is pure and cacheable; re-run only when the underlying query invalidates (engine signals invalidation).
- **Aggregate/downsample at the adapter**, not in the engine: batch daily points into monthly for overview charts; keep exact resolution for drill-down.
- **Bound series count and point budget per canvas.** Spikes stay in tables/sparklines.
- **Use canvas** only when a single plot exceeds roughly a few thousand points; otherwise SVG is fine and sharper.
- **Touch/hover cost:** keep tooltip recompute cheap (no re-layout per pixel); the adapter returns screen-space positions once.
- Keep the main thread budget (<16ms/frame); projection computation that gets heavy later moves to a **worker** behind the engine seam, not into React.

These boundaries are designed so optimization can be added *inside the adapter* later without touching the engine or the component markup.

## 7. Chart vocabulary and where the code lives

Charts the product needs: net worth over time (area/line), income vs expense (bars), budget pulse (envelope bars), category mix (treemap/sunburst), cash flow (waterfall), month compare, projection/time series, scenario compare, sparkline, goal progress. Shared pieces: `FinancialTooltip`, `FinancialLegend`, `ProjectionBoundary` ("now" divider plus forecast shading) and `ChartAnnotation`.

- **Models, selectors and adapter:** `src/viz/` (neutral, not coupled to the domain).
- **Chart primitives:** `src/components/charts/` (renderer-specific; SVG by default, canvas where needed).
- **Neutral model types:** see section 2 (`TimeSeries`, `CategorySeries`, `ProjectionSeries`, `ScenarioSeries`, `RangeSeries`, `Annotation`, `FinancialAxisFormat`).
