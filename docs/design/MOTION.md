# MOTION.md — Motion Foundation (implemented Stage 4)

> **Status: Stage 4 — foundation locked.** Tokens live in
> `src/design-system/tokens.css`; the reduced-motion contract is global
> (`src/design-system/global.css`).

## Tokens

| Token | Value | Use |
|---|---|---|
| `--dur-fast` | 80ms | hover/press tints, nav transitions |
| `--dur-base` | 140ms | small state changes |
| `--dur-enter` | 160ms | entrances (menus, disclosures — future) |
| `--ease-out` | cubic-bezier(0.22, 1, 0.36, 1) | default |
| `--ease-in-out` | cubic-bezier(0.4, 0, 0.2, 1) | shimmer/looping only |

Rules: animate **transform/opacity only**; exits faster than enters; motion
expresses cause-effect, never decoration; no animated financial values.

## Reduced motion

Global `@media (prefers-reduced-motion: reduce)` clamps every duration to
**150ms** and restricts transitions to **opacity** — the documented crossfade
downgrade. Interruptible by construction (CSS transitions only; input is never
blocked).

## Signature (reserved)

The **number-dance**: balances/telemetry readings will get a subtle emphasis
when a mutation lands. Implemented when the query layer makes values live
(post Stage 4). The telemetry rail it was meant for was removed in design round 4.

## Performance

CSS transitions only (no JS animation loops); transform/opacity compositor
properties; no layout-affecting animation anywhere in the shell.
