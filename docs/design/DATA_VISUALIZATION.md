# DATA_VISUALIZATION.md — Index

> **Status: Stage 0.5.** The full charting architecture lives in **`docs/architecture/VISUALIZATION_ARCHITECTURE.md`**. This file is the short index + history of the correction.

## The correction (Stage 0.5)

Stage 0 noted a provisional "custom SVG engine (visx primitives)". At Stage 0.5, **Graphify** was actually installed and inspected. **Key finding:** Graphify is a **codebase knowledge-graph / GraphRAG tool, not a chart-rendering library.** It has no chart primitives (no axes, series, tooltips, canvas). It is a developer/research tool for navigating the corpus — it must **not** be used, or wrapped, as the financial visualization layer.

The authoritative design is therefore:
- **Viz-neutral models + selectors + adapter** keep the domain free of any charting dependency (the engine never imports a chart lib; domain types never carry chart shape).
- **Bespoke SVG primitives** (custom, thin) for the dense financial charts; **canvas** reserved for high-point-count cases; no big chart library (see VISUALIZATION_ARCHITECTURE §5–§6).
- **Financial chart semantics** (historical vs projected, meaning-based positive/negative, scenario comparison, precision, accessibility) — VISUALIZATION_ARCHITECTURE §3.

## Chart vocabulary (types the product charts actually need — MVP)

Net worth over time (area/line) · income vs expense (bars) · budget pulse (envelope bars) · category mix (treemap/sunburst) · cash flow (waterfall) · month-compare · projection/time-series · scenario compare · sparkline · goal progress. Plus the shared `FinancialTooltip`, `FinancialLegend`, `ProjectionBoundary` ("now" divider + forecast shading), and `ChartAnnotation`.

## Where the implementation lives

- **Models & selectors & adapter:** `src/viz/` (neutral, domain-uncoupled).
- **Chart primitives:** `src/components/charts/` (renderer-specific; SVG default, canvas where needed).
- **Neutral-model types:** see `VISUALIZATION_ARCHITECTURE.md §2` (`TimeSeries`, `CategorySeries`, `ProjectionSeries`, `ScenarioSeries`, `RangeSeries`, `Annotation`, `FinancialAxisFormat`).