# MOTION.md — Stage 0 Status

> **Status: Stage 0 (foundation).** Placeholder. Full motion spec is generated alongside the design system in Stage 1.

## Direction (from UX_RULES)

- Tasteful, cause-effect motion; transform/opacity only; one or two key elements per view.
- Shared tokens: enter slower, exit ~60% of enter; springs/ease; consistent everywhere.
- Respects `prefers-reduced-motion` (opacity-only 150ms crossfade).
- Signature: the number-dance — balances/budget-remaining update live with a subtle slide/emphasis when a mutation lands (the "why"-thread stays quiet otherwise).

## For Stage 1

- Exact durations/easings as tokens; entrance stagger policy; shared-element transition spec for the drilldown; reduced-motion rules; performance budget (<16ms main thread).