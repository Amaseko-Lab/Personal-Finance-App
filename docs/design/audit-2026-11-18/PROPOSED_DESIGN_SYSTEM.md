# Proposed design system

**Decision requested** · Approve Ink and Brass as the next Meridian direction and approve the navigation prototype outlined in the roadmap. This proposal keeps the owner's dark-only, 17px body, 8:1 text and adjustable-text requirements. It proposes a new palette and presentation architecture within those constraints.

The product brief describes daily budgeters, newcomers with statements to import, investors and long-horizon planners. Design for quick recording on phone, monthly review across devices and detailed reconciliation on wide screens. The low-vision requirement is a direct owner constraint. The relative importance of Budget and Ask in primary navigation is a hypothesis for task testing. [Meridian product brief](../../../PRODUCT.md)

## Design directions

| Direction | Visual and structural premise | Strength | Cost |
|---|---|---|---|
| **Ink and Brass — recommended** | Warm charcoal, ivory figures and a brass action color. Start each task on a stable page with one focal number or working list. Use aligned statement rows, quiet rules and visible drill links. | Supports rapid entry and monthly review equally. The product feels like a financial record with clear actions, which suits a local-first ledger. | Requires a disciplined row system and responsive alternates for existing dense tables. |
| **Monthly briefing** | Neutral graphite, blue action color and strong type. Lead with a month narrative and short sections for changes and exceptions. Workflows sit behind the relevant insight. | Strong for episodic review and first-run orientation. | Daily entry and editing would require more movement. Narrative can obscure provenance or become repetitive. |
| **Ledger workstation** | Cool grayscale, high-contrast cyan interaction color. Desktop opens into an account register with a persistent detail pane and command-oriented shortcuts. Phone opens directly into recent activity. | Fastest for bookkeeping and multiple corrections. | Planning, budget and newcomers get less orientation. A shared navigation model across devices requires more work. |

## Reference patterns

- Actual Budget puts its envelope methodology up front. Borrow visible, editable budget rows and tight links to the register where figures can be checked. Meridian keeps its own rollover and availability semantics. [Actual Budget](https://actualbudget.org/)
- Monarch's mobile budget prioritizes the planned and remaining amounts, and its reports expose the transactions behind charts. Borrow phone-specific information priority and evidence drills. [Monarch Budget](https://help.monarch.com/hc/en-us/articles/360048883631-Creating-Your-Budget-in-Monarch) · [Monarch Reports](https://help.monarch.com/hc/en-us/articles/21846787088916-Using-Reports)
- ProjectionLab keeps the reference curve visible while a user compares assumptions and shows a separate change summary. Borrow the visual separation of baseline, assumptions and result for the scope of Meridian's existing Plan. [ProjectionLab](https://projectionlab.com/help/using-what-if)
- Android edge-to-edge uses system-bar and IME insets for interactive content. Use native insets to inform WebView placement and test the operating system's keyboard and gestures directly. [Android edge-to-edge](https://developer.android.com/develop/ui/views/layout/edge-to-edge)

## Typography and figures

Use the existing self-hosted Plus Jakarta Sans variable face. It supports the proposed hierarchy without another font download. Use tabular lining numerals for figures, aligned at the trailing edge, and keep sign, currency and digits together. At increased text size, move the complete amount to a new line before considering any reduction in visual emphasis.

| Role | Default size / line height | Weight | Use |
|---|---|---|---|
| Lead figure | 44 / 50 phone, 56 / 62 wide | 700 | One per summary page. Large values reflow into a full-width row. |
| Page title | 34 / 40 phone, 40 / 46 wide | 700 | One meaningful heading per route. |
| Section | 25 / 32 | 650–700 | Visible hierarchy above 17px content plus whitespace or a rule. |
| Body and row title | 17 / 25 | 450 / 600 | Instructions, account names and transaction labels. |
| Metadata and control support | 15 / 22 | 500 | Date, classification, helper text. A 14px floor applies to any labels outside these roles. |

Express the scale using relative units and apply the existing user preference to every named typography role. Treat browser zoom and Android system font scale as independent test dimensions. Keep paragraph width to 65–72 characters. Allow labels and names to use multiple lines.

## Palette

| Token | Value | Use |
|---|---|---|
| Canvas | `#151513` | Page and navigation background |
| Raised surface | `#23221E` | Field, menu, dialog and active list selection |
| Text | `#F4EFE3` | Main text, financial values |
| Secondary text | `#C5BEB0` | All lower-emphasis visible text |
| Action and focus | `#F4CA78` | Primary button, link and focus outline. Use canvas ink on filled buttons |
| Positive | `#A9D8B8` | Favorable outcome, paired with a sign or text |
| Negative | `#FFADAA` | Error or overspending, paired with a sign or text |
| Information | `#B9CFFF` | Pending and informational content, explicitly labeled |
| Attention | `#F4CA78` | Needs review with a text label and icon |
| Control boundary | `#827B6E` | Required outlines and controls. Never use as text |
| Decorative divider | `#3B3830` | Grouping where the layout already communicates separation |

Computed WCAG contrast for foregrounds on raised surface is 13.88:1 main, 8.62:1 secondary, 10.28:1 action, 10.01:1 positive, 8.95:1 negative and 10.18:1 information. Control boundary on raised surface is 3.80:1. Canvas ink on brass is 11.81:1. These are calculated token pairs. Verify actual rendered combinations, including hover, disabled, charts and user-selected accents. Use direct labels, shape or line style alongside chart color.

Preserve existing accent preference IDs and test each accent across foreground, fill and focus roles. Decide whether to introduce Brass as an additional default for new profiles during Phase 0. Existing explicit choices must carry forward. Dark ships first under the standing owner decision. A future light theme would need separate approval and a complete contrast matrix. Sample exploratory light tokens are canvas `#FAF7EF`, ink `#211E18` and action `#68450F`. The example secondary `#5A5143` is only 7.28:1 on that canvas and needs adjustment before any future theme is accepted.

## Grid, navigation and components

- Use a 4px base with steps 4, 8, 12, 16, 24, 32, 48 and 64. Use 16px phone gutters, 24px tablet and 32px desktop, with a 1,200px working width. Use single-column phone layouts, an 8-column tablet grid and a 12-column desktop grid. Cap forms at 38rem. Use logical properties and preserve DOM reading order.
- Establish phone through 599px, intermediate 600–1023px, wide from 1024px as prototype bands. Switch dense row layouts when their container fails a content fit check. Test existing 767/768 and 1023/1024 boundaries for parity. Use 48px phone hit areas and 44px standard pointer actions, with compact density reserved for explicit desktop data views where full effective targets and focus still pass.
- Prototype phone destinations Home, Activity, Budget and More, with Add as a visibly separate route-local primary action on Home and Activity. Test this against the current Home, Activity, Add, Ask, More setup before changing any owner-approved navigation. Keep Ask one step from More and contextually reachable where it helps. Wide layout groups Overview, Activity and Budget as daily tasks, Goals and Plan under Planning, and Net worth, Reports and Investments under Analysis. Put Settings and Ask in a labeled utility group. Preserve paths, query strings and external deep links.
- Use existing Lucide. Standardize 20px navigation and 18px inline icons, 2px stroke, labels for destinations, and accessible names on isolated icon controls. Use arrows for navigation, chevrons for disclosure and plus for adding a record.
- Use radii 6px for small controls, 10px for panels and 16px for modal/sheet corners. Reserve fully round shapes for circular icon controls and selected compact filters. Use no resting shadows. Allow a single overlay shadow and scrim when a dialog must visibly separate from its context.
- One filled primary action per task. Secondary actions use an outline or text link. Destructive actions use labeled danger styling at the point of confirmation. Inputs have at least 48px minimum height on touch, a durable label, explicit optional text and an associated error. Use padding and line height so controls grow with content.
- Use three presentation primitives for financial screens: section heading, labeled associated value, and a ledger row with a full-width target plus its adjacent menu. Use semantic tables for genuine wide grids, route-scoped lists for phone records and a component-level scrolling region only where two-dimensional comparisons require it.
- Use a common month control with previous, full month and year, next. Use a menu or sheet for month selection with explicit selected/current states, focus restore and live month feedback. Use named dialogs for short interruptions and a route for long edit/import steps with predictable Back behavior.
- Keep loading footprints stable, give empty states one first task, preserve progress/draft context on recoverable error, and put provenance behind a named link near the relevant amount. Use an inline message for lasting errors and a live region/toast for short confirmations. Preserve Undo where present.
- Android owns status/navigation bar and IME behavior. Consume each inset once, leave system gestures at the edges and keep the active field and save action reachable with the keyboard open. Back dismisses the most recent overlay before navigating and prompts on a dirty draft if that behavior is approved. Camera, notification access and Drive connections keep native permission and return paths.

See the [implementation roadmap](REDESIGN_PLAN.md) for component migration and visual acceptance gates.
