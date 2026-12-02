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

Phase exits require reviewable artifacts and repeatable validation. No future phase should be
implemented as part of Phase 0.

## Phase 2 status

Phase 2 is implemented on `phase/02-ai-context`, based on the recovered unpublished Phase 1 tip.
The server-backed OpenAI-compatible assistant, requirements understanding, read-only project tools,
optional reference-image input and geometry-derived room graph are in place. Native Gemini API
support, geometry mutation, solver-driven layout generation and visual self-correction remain later
work. Validation and live-provider status are in `PROGRESS.md` and `PHASE_2_REPORT.md`.
