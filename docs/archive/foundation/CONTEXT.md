# CONTEXT.md — Project Context & Decisions

> Living document. Updated at each Stage. Fast to read: goal, constraints, decisions, open questions.

## Goal (Stage 0 scope)

Design the foundation for a **local-first personal finance application** inspired by Actual Budget, Monarch Money, and ProjectionLab. **Stage 0 delivers product/architecture/UX foundation documents only — no production code.**

## Repository state (at Stage 0 start)

- Empty `src/` (no `package.json`).
- Vercel deployment scaffolding present (`.vercel/`, `.env.local` with a Vercel OIDC token).
- `README.md` is a stub. `.gitignore` excludes `.vercel` and `.env*`.
- `docs/` seeds already created: architecture (`ARCHITECTURE`, `DATABASE`, `FINANCIAL_ENGINE`, `AI_ARCHITECTURE`) and design (`DESIGN_SYSTEM`, `COMPONENT_LIBRARY`, `DATA_VISUALIZATION`, `MOTION`, `REFERENCES`, `UX_RULES`).

## Constraints & assumptions

- **Tech posture:** Vercel/React tooling is present; assume a modern React web app is intended. Working assumption in this Stage 0: **React + TypeScript, Vite or Next.js, deployed on Vercel**, deployed to a PWA for the local-first experience. Confirm in Stage 1.
- **Local-first ≠ no-server.** The app is fully functional locally. Vercel hosts the static/PWA shell and any optional cloud-AI relay; core computation and data live on-device.
- **Local AI** must be a real option (on-device inference for categorization; optional local model server for dialogue). **Cloud AI** is optional, opt-in, bring-your-own-key only.
- **No high-fidelity tech decisions yet.** Stack options are *provisional* here and finalized in Stage 1.
- The three named apps are conceptual inspirations, but we build our own visual language — no cloned branding/layouts.

## Provisional decisions (Stage 0)

1. **Money model:** all currency stored and computed in integer minor units (cents). No floating point for money. See FINANCIAL_ENGINE.
2. **Ledger shape:** double-entry-ish transaction model — a transaction references account + category and can split; transfers link accounts. Deterministic balances derivable solely from transactions (no stored balance drift).
3. **Storage:** local-first canonical store, **SQLite (WASM, OPFS)** for the MVP **with a storage-adapter seam** (repository interfaces) so an IndexedDB fallback or sync backend can be swapped. See DATABASE.
4. **Financial engine:** a pure, framework-agnostic core (no React) with a small command/query surface; UI talks to it only through that boundary. See FINANCIAL_ENGINE & ARCHITECTURE.
5. **AI:** an AI-provider seam (interface `AIProvider`) with **local-first default and never-silent approach** to cloud. Local on-device inference for categorization; cloud optional for richer assistance. See AI_ARCHITECTURE.
6. **Design direction:** a bespoke, data-dense visual language — **not** the stock shadcn/Tailwind default dashboard. Design exploration plan in `docs/design/DESIGN_SYSTEM.md` & `REFERENCES.md`.
7. **Accessibility & guidelines:** Web Interface Guidelines + Web Content WG AA as a hard floor from day one. See UX_RULES.

## Open questions (resolve before/at Stage 1 gates)

See CURRENT_STATE for the full list. Most urgent:
1. **Build target:** Next.js (RSC) vs Vite SPA. (We lean SPA-first for a local-first app.)
2. **Investment & projection depth in MVP**: manual-price holdings vs full holdings engine — affects DATABASE & engine size.
3. **Local AI model choice / hardware floor** — WebGPU ONNX browser inference may not be available with old devices; a fallback to "rules-only" auto-categorization must still shine.
4. **Currency**: single-currency MVP vs multi-currency from day one.

## Reference material

- Inspired by Actual Budget (envelope budgets), Monarch (net-worth/overview), ProjectionLab (projections/scenarios).
- Design guidelines & skills consulting as listed in CURRENT_STATE.