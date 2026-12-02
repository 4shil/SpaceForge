# Roadmap

| Phase | Outcome | Boundary |
|---|---|---|
| 0 — Foundation | Audited upstream architecture, contracts, roadmap, benchmark plan and verified baseline | No provider calls, solver or redesign |
| 1 — Workspace | SpaceForge branding, project dashboard and AI design workspace | Preserve established editor flows |
| 2 — AI and context | One provider adapter, validated requirements, server orchestration and selective spatial context | No paid calls in Phase 0; provider-independent contracts |
| 3 — Geometry and generation | Typed geometry tools, candidate transactions and constraint-based single-floor generation | Native editable project geometry |
| 4 — Validation and optimization | Deterministic geometry checks, scoring and alternative optimization | Hard constraints gate acceptance |
| 5 — Visual feedback | Render candidate, multimodal critique and bounded correction | Two or three correction iterations by default |
| 6 — Editing and content | Conversation edits, furnishing and templates | All edits transactional and undoable |
| 7 — Evaluation and release | Benchmark, stabilization, compatibility and v1.0.0 | No certification claim |

Phase exits require reviewable artifacts and repeatable validation. Do not implement later phases
while completing an earlier one.

## Phase 2 status

Phase 2 is implemented on `phase/02-ai-context-completion`, based on merged main.
The server-backed OpenAI-compatible assistant, requirements understanding, read-only project tools,
optional reference-image input and geometry-derived room graph are in place. Native Gemini API
support, model-authored geometry mutation and visual self-correction remain later work. Validation
and live-provider status are in `PROGRESS.md` and `PHASE_2_REPORT.md`.

## Phase 3 status

Phase 3 adds a bounded deterministic TypeScript layout search, versioned candidates, hard geometry
checks, native conversion and transactional acceptance. It does not add model-authored geometry
calls. See `PHASE_3_REPORT.md` and `PROGRESS.md` for validation and publication status.

## Phase 4 status

Phase 4 adds geometry-derived candidate scoring, weight-based ranking, evidence-grounded observations,
comparison previews, candidate-only analysis overlays, and best-feasible-per-strategy row-grid
search. The deterministic TypeScript solver remains the generator; benchmark evidence is a single-run
modest score gain at roughly double search time. See
`PHASE_4_REPORT.md` and `PROGRESS.md` for benchmark evidence, limitations and publication status.

## Phase 5 status

Phase 5 adds candidate-only 2D image capture, a validated vision critique contract, typed correction
operations, a bounded self-correction loop (two iterations by default), a server-side
`/api/ai/inspect` route, a Visual review workspace tab, and a labelled deterministic offline critique.
The 9-case deterministic benchmark accepted no corrections; live vision validation remains pending
credentials and spending authorization. See `PHASE_5_REPORT.md`.
