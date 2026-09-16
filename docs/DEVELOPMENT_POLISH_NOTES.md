# Development Polish Notes

## Purpose

Keep a small research backlog for the later visual and interaction-polish phase of the Personal Finance App.

This document is intentionally non-binding. The tools and component sources below are candidates to evaluate, not approved dependencies or a replacement for the application's established design system, architecture, accessibility requirements, or verification process.

## Roadmap placement

Revisit this list during **Stage 10 — Financial Read Models, Visualization, and Overview**, when the roadmap begins substantial visualization and Overview/net-worth presentation work.

Stages 8 and 9 should remain focused on their functional contracts unless a specific UI requirement requires otherwise. Do not pull broad visual redesign or animation work forward merely because it appears in this research list.

## Candidates to evaluate

### Motion.dev

Website: https://motion.dev/

Evaluate for:

- purposeful React micro-interactions;
- enter/exit and layout transitions;
- gestures where they improve usability;
- chart or visualization transitions where animation improves comprehension;
- reduced-motion/accessibility behavior;
- bundle and runtime cost relative to CSS-only transitions.

Prefer ordinary CSS for simple effects when it is sufficient. Animation should clarify state, hierarchy, continuity, or feedback rather than decorate financial data unnecessarily.

### Manus

Website: https://www.manus.im/

Evaluate as a **development/design workflow aid**, not as an application runtime dependency.

Potential uses to investigate:

- design exploration and prototyping;
- implementation experiments;
- UI review or alternative concepts;
- accelerating isolated development tasks where outputs can be independently reviewed and verified.

Any generated implementation still has to satisfy repository architecture, financial invariants, tests, accessibility requirements, and the normal development workflow.

### Bklit UI

Research candidate noted for **UI components and design inspiration**.

Before adopting anything, verify the project's current official source, licensing, maintenance status, accessibility, framework compatibility, and dependency footprint.

Use primarily as pattern/reference material unless a concrete component is demonstrably better than extending the existing design-system primitives.

### Kokonut UI

Research candidate noted for **UI components, layouts, and interaction patterns**.

Before adopting anything, verify the project's current official source, licensing, maintenance status, accessibility, framework compatibility, and dependency footprint.

Prefer adapting useful patterns to the existing design language over importing a parallel component system.

## Evaluation rules

When Stage 10 begins, evaluate candidates against the repository as it exists at that time. In particular:

1. Preserve the established design system and existing reusable primitives.
2. Avoid introducing a second competing component system without a clear, reviewed benefit.
3. Keep financial calculations and authoritative derived values outside presentation and animation code.
4. Preserve keyboard access, semantic structure, responsive behavior, readable financial data, and reduced-motion support.
5. Measure dependency and performance cost before adopting a library for effects that CSS can handle cleanly.
6. Prefer incremental polish over a broad redesign that destabilizes completed application journeys.
7. Treat external examples as inspiration, not as architecture or product requirements.
8. Run the normal typecheck, unit/component, build, E2E, and repository-cleanliness gates for any resulting implementation.

## Stage 10 review checklist

At Stage 10 planning time:

- revisit Motion.dev, Manus, Bklit UI, and Kokonut UI;
- confirm their current capabilities, licensing, maintenance, and compatibility rather than relying on this note as current documentation;
- compare useful patterns against the app's existing design-system foundation;
- identify a small set of high-value polish opportunities;
- decide explicitly which candidates are reference-only and which, if any, justify a dependency;
- include accessibility, reduced motion, performance, and regression coverage in the implementation plan.

## Current decision

**No dependency or design-system change is approved by this document.**

The purpose of this note is to make sure these candidates are not forgotten when Stage 10 visual and interaction work is planned.