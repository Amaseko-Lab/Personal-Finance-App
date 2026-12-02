# DESIGN_DIRECTIONS.md — Three Signature Visual Directions

> Stage 0.5. Three meaningfully different visual concepts for Meridian. Nothing is implemented yet — this is the design *decision space* to pick the primary direction from before building tokens. Each direction is defined by its own philosophy, density, type, color, surface, motion, and a single signature element.

Grounded by the product principles (calm, premium, dense, trustworthy, distinctive, modern) and the rejected-aesthetics contract (REFERENCES.md: no stock shadcn dashboard, no crypto, no glass, no gradient soup, no oversized cards, no generic-AI-SaaS).

These three are deliberately **not** three color variants of the same dashboard. They differ in their core spatial premise.

---

## Direction A — "The Instrument" (precision ledger)

**Core premise:** the app is a precision financial *instrument* you read, like a cockpit or a lab readout — data-dense, calm, and exact. Numbers are the interface; decoration retreats to near zero.

- **Typography character:** a restrained grotesque UI face with excellent tabular numerals (the nervous system of the whole product); a single characterful display face used only for the net-worth headline and page titles, in small doses. Tight letter-spacing on numeric columns.
- **Density:** high. Rows ~32–36px, hairline separators, no card chrome. Whitespace used to group, never to pad.
- **Navigation treatment:** persistent slim left rail (icons + compact labels), fixed top bar holding the single primary CTA + the global search + the live telemetry rail.
- **Dashboard composition:** a "control surface" — a slim always-visible **telemetry rail** across the top (net worth, budget remaining, month cash flow), then dense account list and month-ledger. No floating cards; regions separated by hairline rules.
- **Transaction-table treatment:** the ledger is a first-class instrument: tabular numerals, right-aligned signed amounts, sticky header, hover row highlight, inline edit, tight density, constant column alignment (no layout shift).
- **Budget treatment:** envelope rows with a thin inline progress bar and numeric over/under; overspend surfaces as a discreet attention chip.
- **Chart style:** precise, thin-stroke SVG; minimal grid; compact axis labels; the "now" divider and forecast band rendered with hairlines + low-opacity fill.
- **Color philosophy:** near-monochrome surface system (warm-neutral paper light / near-black desaturated dark); one accent reserved for the signature + the single CTA; green/red = money movement only; amber = attention. Restraint is the palette.
- **Surface philosophy:** flat, hairline-ruled panels; almost no border-radius; no shadows behind content; elevation expressed with the hairline + subtle tint, not boxes.
- **Motion philosophy:** cause-effect only — a balance "nudges" when a transaction lands; rows fade/translate 120ms; nothing decorative loops; reduced-motion → 150ms opacity crossfade.
- **Responsive behavior:** at mobile, the telemetry rail collapses to a compact "now" readout and the ledger becomes a list; the left rail becomes a bottom tab bar (≤5 items). Numbers and table remain first-class on small screens.
- **Signature element:** the **live telemetry rail** — a permanent slim strip of current net worth / budget-remaining / month-cash-flow that updates in real time with every mutation (the "pulse of the machine").

---

## Direction B — "The Statement" (warm editorial)

**Core premise:** each view reads like a well-set personal financial *statement* or planning journal — warm, calm, and legible, with an editorial hand. Relaxed whitespace grouped around meaning, but never puffy.

- **Typography character:** a confident, warm grotesque or a light serif for display headlines; a highly-legible body face; tabular numerals for all money (still mandatory). Larger display faces than A, but used with editorial restraint.
- **Density:** medium. Generous vertical rhythm around section headings; grouped whitespace that creates reading order; tables still dense enough to scan but with more breathing room than A.
- **Navigation treatment:** a quieter top navigation with a clear hierarchy; a subtle section sub-nav; calmer, more "document" feel.
- **Dashboard composition:** a composed "statement" overview — a headline month figure, then two-or-three balanced regions (income vs expense, budget pulse, recent activity) arranged like a well-set page; fewer, larger regions, each clearly labeled.
- **Transaction-table treatment:** a legible ledger — slightly larger rows, clear payee/category hierarchy, amount column tabular; emphasis on an *understandable* list over maximal density.
- **Budget treatment:** grouped by category group with clear allocated/spent/remaining columns; over/under shown with warm/attention color and gentle text, not harsh.
- **Chart style:** softer, editorial charts with rounded linework and warm palette; still precise, but visually "set" rather than instrument-like.
- **Color philosophy:** a warm paper-and-ink palette; muted, comfortable tones; the accent is warmer/earthier; green/red stay meaning-coded; a slightly more approachable emotional temperature.
- **Surface philosophy:** paper-like surfaces with soft edges considered; very slight shadows only to lift an active sheet; overall flatter but warmer than A.
- **Motion philosophy:** calm, gentle — page-level transitions and section reveals; slower, softer easing; still cause-effect and reduced-motion compliant.
- **Responsive behavior:** the "statement" composes down to a readable single-column page on mobile; tables become cards/lists; whitespace narrows gracefully.
- **Signature element:** the **month statement moment** — a designed, high-comparison "this month vs. last month" lede (income, expenses, and the delta) that is the first thing you read and carries the month's story (borrowing Monarch's *why-it-works* without its SaaS look).

---

## Direction C — "The Horizon" (charts-forward foresight)

**Core premise:** a forward-looking planning surface where the *timeline* is the hero — projections, scenarios, and uncertainty bands are the organizing visual, presented with the calm of a flight instrument but the ambition of a projection plan. Best as the "Plan / Projections" and net-worth-forward posture.

- **Typography character:** a modern, slightly geometric face with strong tabular numerals; display usage concentrated on horizon figures and the "now / projected" boundary; clarity of time labels matters most.
- **Density:** variable — dense tables when needed, but generous where the chart needs room. Charts get the premium real estate.
- **Navigation treatment:** same core rail as A/B but with a stronger "Plan" surface; scenario switching is a prominent, well-organized control.
- **Dashboard composition:** net worth / projection curve is the dominant element, with the forecast region clearly separated; supporting metrics arranged beneath; scenario selector is always visible near the chart.
- **Transaction-table treatment:** secondary to the chart; a clean functional ledger that supports the timeline, not the other way around.
- **Budget treatment:** still envelope rows, but a small "projected month" hint can tint at the future edge.
- **Chart style:** the most developed — uncertainty **bands**, dashed projection, scenario overlays, and a clear historical-vs-projected boundary built in. This is where the *RangeSeries* and *ScenarioSeries* shine.
- **Color philosophy:** slightly cooler; can support a dual-mode expression of net worth (positive/negative) and scenario hues; still restrained, but allowed to be more "alive" at the projection horizon.
- **Surface philosophy:** flatter, more spatial; depth implied by layering the forecast band over the historical line rather than by boxes.
- **Motion philosophy:** slightly more expressive — a projection curve could draw in subtly; scenario transitions ease; still transform/opacity + reduced-motion compliant.
- **Responsive behavior:** the horizon chart collapses to a focused single-plot view on mobile; scenario rules become a sheet.
- **Signature element:** the **forecast horizon line** — the dashed "where you're headed" curve with its uncertainty band and scenario overlay, making foresight the unmistakable identity.

---

## Comparison

| Axis | A — The Instrument | B — The Statement | C — The Horizon |
|------|--------------------|--------------------|-----------------|
| Premise | precision ledger | warm editorial statement | charts-forward forecast |
| Density | very high | medium | variable (chart-forward) |
| Typography mood | quiet, exact | warm, legible | modern, time-coded |
| Color | near-monochrome + 1 accent | warm paper-and-ink | slightly cooler, scenario hues |
| Charts | precise, thin | soft, editorial | the hero, with bands |
| Motion | cause-effect minimal | gentle, calm | a little more expressive |
| Best fit | daily use, budget/ledger, trust | comfort + onboarding | long-horizon planning |
| Weakness | can read austere | less "instrument-crisp" | chart-dominant, less calm for day-to-day |

## Recommendation: **Direction A — "The Instrument"** as the primary identity

It is the strongest fit for:
- **Personal finance / budgeting / investing:** the daily ledger and budgets *are* dense data tables; A makes density and exactness the feature, which is exactly the trust a finance tool must communicate.
- **Forecasting / projections:** C's chart-forwardness is valuable — but it can be adopted later as a *surface* within A (the "Plan" view), not the whole identity. A's calm, precise base makes the projection horizon feel deliberate rather than flashy.
- **AI assistance:** A's "quiet, contextual helper" posture is the best home for AI — it never dominates.
- **Desktop use + future mobile:** A's high density and side-rail translate cleanly to desktop and to a bottom-tab mobile without losing the number-first ethos.
- **"Premium financial instrument, not a startup dashboard":** A passes the rejected-aesthetics test hardest and is the least likely to read generic.

**How the other two still contribute (explicitly, not as identity resets):** borrow B's *grouped-whitespace reading order* and warm light-mode paper tone to keep A from becoming austere, and bring C's *projection horizon + uncertainty band* treatment into the future "Plan" surface so forecasting gets the chart-forward ambition it deserves — all under A's instrument discipline.

The direction is a decision the user owns: the note below records that this is a recommendation awaiting approval before tokens are locked in Stage 1.