# Phase 3 report — Agentic floor plan generation

## Status

Implementation and local validation are complete on `phase/03-generation`, based on `main` at
`38eb262b4ddc5de57c8160b3134941ad0af5504c` (Phase 2 PR #6 and #7 merge). [PR #8](https://github.com/4shil/SpaceForge/pull/8)
targets `main`; its live CI and merge status are tracked on GitHub. No direct push or merge to
`main` is permitted.

## Implementation

- `src/lib/models/layoutCandidate.ts` defines version-2 `LayoutCandidate` data and a CPU-only,
  integer-centimetre bounded row-grid search. Up to three alternatives are ordered as balanced,
  compact and privacy-focused; the search uses deterministic ordering and a reproducible seed.
- The candidate stores project/floor/revision IDs, rectangular envelope provenance, room rectangles,
  minimum and preferred dimensions, public/private/circulation zones, adjacency results, shared
  wall references, doors/windows, circulation connections, assumptions and solver diagnostics.
- The search supports up to 18 total spaces, a bounded timeout (maximum 2 seconds), cancellation
  between candidate partition checks (canceled runs return no partial proposal), and 10–30 cm
  configurable wall thickness. It does not silently omit required rooms. Unsupported
  hard constraints return infeasibility rather than an unverified plan.
- `validateLayoutCandidate` checks dimensions, overlap, containment, closed wall-loop coverage,
  unique IDs, wall ownership, opening hosts/fit/clearance, exterior window placement, entry door,
  and door-graph reachability from the entry space.
- Candidate conversion creates native `Wall`, `Room`, `Door` and `Window` objects, remaps stable
  candidate IDs to collision-resistant native IDs, preserves room metadata against the detected
  loop, then verifies with `readProject` and `resolveRooms`.
- `src/lib/utils/layoutTransactions.ts` validates current project/floor/revision, waits for an open
  undo group to finish, and calls the existing store-owned external-project operation as one undo
  step. The active floor must be empty. A stale or invalid candidate is rejected. Discard has no
  effect on live geometry.
- `src/lib/components/SpaceForgeWorkspacePanel.svelte` exposes Generate from the existing assistant
  workspace, requirements summary, progress/cancel states, selectable alternatives, geometry SVG
  preview, assumptions, validation status, apply and discard. Applying switches the design into the
  existing 2D/3D editor. There is no separate Three.js preview before acceptance.
- Phase 2 provider APIs and tool registry remain read-only for geometry. Generation works locally
  from the saved Phase 1/2 requirements and makes no paid API request. It does not fabricate an AI
  conversation or accept unrestricted LLM project JSON.

## Solver decision and limitations

The implemented solver is a lightweight TypeScript deterministic row-grid search; it adds no
runtime dependency or separate Python service. It enumerates bounded room row partitions, rejects
partitions that fail minima, then verifies shared boundaries, openings and connectivity. This is
appropriate for the current single-floor conceptual scope and Windows CPU target, but it is not a
general CP-SAT solver, arbitrary polygon packer or comprehensive optimizer.

Saved plot dimensions are explicitly used as the whole rectangular building envelope with zero
setbacks. OpenPlan3D has no native plot object, so this is an assumption, not surveyed geometry.
User-provided minimums are distinguished from configurable room-size heuristics. Accessibility,
egress, ventilation and local legal compliance are not certified; generated designs are conceptual.

## Verified geometry examples

- The deterministic 12 × 10 m one-bedroom fixture produced five spaces (bedroom, bathroom, kitchen,
  living room and entry/circulation), 16 native candidate wall segments and 13 hosted openings in
  the browser preview. The UI displayed the hard-check-passed preview before application.
- The 15 × 12 m three-bedroom fixture verified three bedrooms, two bathrooms, closed room wall
  references and enough interior door connections to reach the spaces from the entrance.
- The 5 × 5 m one-bedroom fixture and missing plot-width fixture returned infeasible with no
  partial candidate. A required basement constraint returned an unsupported-constraint diagnostic.

These are fixture outcomes, not benchmark scores or proof of architectural/code suitability.

## Validation evidence

Environment: Windows 11, Node 26.13.1 (repository `.nvmrc` specifies Node 24), npm 11.20.0.

- `npm.cmd run check` — passed, zero Svelte errors/warnings. Existing SvelteKit alias/tsconfig
  notices remain.
- Focused generation/schema/localization tests — 36 passed; generation-specific suite — 11 passed.
- `npm.cmd test` — 2,112 passed and 2 failed in 218 files. Both are the same inherited
  `tests/skill-examples.test.ts` failures for the upstream plan-authoring `SKILL.md` already present
  in the recorded Phase 0 baseline; no other unit tests failed.
- `NODE_ENV=production npm.cmd run build` — passed. Existing alias/tsconfig notices and large bundle
  warning remain.
- `npm.cmd run test:browser -- tests/browser/spaceforge-generation.spec.ts --project=chromium` —
  passed. The browser flow imports a synthetic brief, previews candidates, discards one, applies
  another, verifies detected room context, switches 2D/3D, reloads the saved project and checks JSON
  export contains native walls, doors and windows.
- Generation, AI assistant and workspace focused Chromium specs — 3 passed.
- No live AI API calls were made; no provider credentials or spending budget were used.

## Files changed

- Candidate search and validation: `src/lib/models/layoutCandidate.ts`
- Store transaction: `src/lib/utils/layoutTransactions.ts`
- Workspace integration: `src/lib/components/SpaceForgeWorkspacePanel.svelte`
- Deterministic tests: `tests/layout-generation.test.ts`
- Browser test: `tests/browser/spaceforge-generation.spec.ts`
- Persistent project guidance: `AGENTS.md`, `ARCHITECTURE.md`, `GEOMETRY_CONTRACT.md`, `ROADMAP.md`,
  `PROGRESS.md`, `HANDOFF.md`, `EVALUATION.md`, `README.md`

## Remaining Phase 4 work

Broader candidate optimization and design scoring, robust regional knowledge, furniture clearance,
step-free circulation proof, arbitrary room geometry, setbacks/real plot boundaries and alternative
comparison metrics. Do not add geometry mutation to the Phase 2 model tool registry without a
candidate transaction and validation contract.

## Git publication

- Base commit: `38eb262b4ddc5de57c8160b3134941ad0af5504c`.
- Phase branch commits: `6a6112e`, `eb723e0`, `cbffd43`, `b493ec9`, `cee4321`, `860db85`.
- PR: [#8](https://github.com/4shil/SpaceForge/pull/8), `phase/03-generation` to `main`.
- CI and merge commit: follow the live PR checks and merge commit on GitHub.

## Phase 4 readiness

Ready to begin Phase 4 after this branch passes review and required CI. Extend the deterministic
acceptance validator with quality scores and more varied fixtures; keep mathematical hard checks as
the gate. Do not present aesthetic scores as compliance validation.
