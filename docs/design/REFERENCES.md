# REFERENCES.md — Design Reference Catalogue

> Stage 0 foundation. The map of where our visual language comes from, what we deliberately borrow per user, and what we reject. This is a *research* doc that the design exploration (Stage 0b) turns into concrete `design-system/MASTER.md` tokens. See UX_RULES for the abstract rules; this doc is about the *feeling* and *materials* a visible direction has to beat.

## North star (one paragraph)

The app should feel like a **premium financial instrument**, not a billboard: calm porcelain surfaces, dense precise tabular data, restrained color that only ever means something (green/red = money movement, amber = attention), quiet motion with tasteful transitions where they explain cause-effect, and a single memorable signature moment (see "signature" below) that makes it unmistakably ours — not any commercial banking UI, not a generic SaaS dashboard.

## What we explicitly want to reference (and from whom)

| Borrowed idea | Primary source | Why it communicates "calm + trustworthy + dense" |
|---|---|---|
| Envelope-rollover **budget discipline** shown as living numbers | Actual Budget | finance-first, not flash; numbers and status do the talking |
| **Dashboard hierarchy / net-worth as the organizing metric** — glanceable overview then narrow | Monarch Money | daily-use overview; the "financial overview" rail |
| **Long-horizon timeline / scenario exploration** | ProjectionLab | shows time & scenarios without a spreadsheet feel |
| A **data-dense** ledger — tabular numerals, tight rows, high signal per pixel | Actual/desktop accounting | information-per-pixel is the product |
| **Annotation, drums-down edges**, hiding chrome (no noise), instrument-like panels | Modern OS finance / instrument UIs (e.g. Linear, Figma inspect modes, Rive finance era references) | calm + premium |

We borrow *principles*, not pixels. We do **not** use these products' exact layouts/branding/colors — we build an original canvas.

## Explicitly rejected aesthetics (hard filters at design review)

- **Generic shadcn dashboard** (centered card grid, near-copied Tailwind palette, gray-on-gray, big rounded cards everywhere). We use the tokens, not the default recipe. If a component looks like a stock `shadcn card` mid-exploration, it's back to the drawing board.
- **Crypto aesthetics** (neon purples, gradients, "Web3" glass).
- **Excessive glassmorphism** (blur should signal dismissal/legacy, not decoration).
- **Excessive gradients** & duotone hero business.
- **Oversized cards** and excessive whitespace. No giant floating value card centered with 200px of margin.
- **Generic AI-SaaS look** (purple pill "Ask AI" everywhere, sparkle icons, chat-first chrome). AI is a quiet, contextual helper.

## Palette & typography leanings (provisional, to be locked = via design-system in Stage 1)

- **Tone:** light mode = a warm-but-neutral paper, not pure #FFF zeros; dark mode = near-black desaturated (not inverted); both must hit the WCAG AA contrast floor from day one.
- **Semantic color splits:** `net` (positive/negative), `accent` used sparingly for the signature & one primary CTA; everything else quiet. Include a proper set of **discrepancy/series colors** for mixed reports (bulk & accessible).
- **Numerals:** tabular figures (prevent layout shift in a ledger that updates live) — this is a non-negotiable typography rule (see UX_RULES).
- **Type pair:** a restrained, characterful display face for the dashboard headline + a highly-legible body/UI face with tabular numeric features. Chosen in the design exploration; two candidates kept for a side-by-side.

## Visual signature candidates (the "one memorable element")

The *role* a finance product can own (pick one in exploration):
1. **Live balance "telemetry" rail** — a slim always-visible strip of the current total net worth / budget remaining that updates with every txn in real time (the pulse of the machine).
2. **The high-comparison** — a dense overlaid comparative "this month vs last month" that never shouts but is the first thing you read.
3. **A "why" drill line** — clicking any number surfaces the exact transaction set behind it (an unbroken audit thread) as the signature gesture, quiet but unmistakable.

(Signature decision → design exploration record.)

## Design exploration plan (Stage 1 input)

1. **Token research:** pick web-design-guidelines + ui-ux-pro-max recommendations into a short list of candidate palettes (3) and type pairs (2).
2. **Bespoke primitives** — build `design-system/MASTER.md` (persist via ui-ux-pro-max `--design-system`) + component primitives.
3. **Sketch / prototype (2-3 variants)** for the **Overview** screen only (the visual thesis), applying `sketch`/prototype patterns, driving differences in density/position/signature.
4. **Critique** each against the rejected-aesthetics list + the North Star paragraph; pick one to promote, redo if any reads generic.
5. **Bake into tokens** and validate page 2 (Transactions/Budget) reuses the same vocabulary; codetermine a style guide and motion tokens; the risk is a small spike test of one proposed visualization before the whole system is rebuilt.
6. Record decisions in DESIGN_SYSTEM.md / COMPONENT_LIBRARY.md / DATA_VISUALIZATION.md / MOTION.md (next Stage fills these).

## Sources to study before exploration

- Actual Budget (open source — study its *information architecture*, not its CSS).
- Modern accounting/inventory density: Linear for dense + calm reference: present on purpose; Rive/Coinbase/Spaceship for financial data-dense mobile; institutional for trust.
- Web Interface Guidelines (Vercel) & WCAG 2.2 AA as a floor (see UX_RULES).