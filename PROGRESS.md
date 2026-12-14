# Progress

## Phase 0 status

- [x] Confirmed this checkout is upstream OpenPlan3D with history and working tree initially clean.
- [x] Verified MIT license and attribution: `theLodgeStudio`, 2026.
- [x] Audited editor model, stores, geometry operations, room detection, rendering, package format,
  persistence, import/export and existing transactional agent operation helper. See
  `PHASE_0_REPORT.md`.
- [x] Drafted SpaceForge product and technical contracts; no future-phase application code added.
- [x] Configure upstream and SpaceForge remotes and create/use `phase/00-foundation`.
- [x] Install locked dependencies (installed under available Node 26.13.1; Node 24 not available).
- [x] Run type check, unit tests, production build and selected Chromium browser flows.
- [x] Capture synthetic baseline screenshots and complete the Phase 0 report.
- [x] Run audit/catalog checks and direct npm audit; local Windows npm/catalog wrappers differ from
  the passing Linux CI checks.
- [x] Review diff, commit and push phase branch; create PR #1 against `main`.
- [x] Monitor hosted CI and merge through reviewed PRs #1 and #2.

## Environment findings

- Checkout: `C:\Users\ashil\AI-Projects\SpaceForge`; initial branch `main`, upstream commit
  `6ead7b5`; initial tree clean.
- `origin`: `https://github.com/4shil/SpaceForge.git`; `upstream`:
  `https://github.com/laanlabs/openPlan3D.git`. Authenticated GitHub user is `4shil`.
- Created public repository `https://github.com/4shil/SpaceForge`; the exact repo was absent before
  creation. `main` points at upstream base `6ead7b5`; phase branch pushed. PR #1 is merged at
  `https://github.com/4shil/SpaceForge/pull/1`. `gh auth status` has repo/workflow scopes.
- `.nvmrc` and `CONTRIBUTING.md` specify Node 24; available runtime is Node 26.13.1 and npm 11.20.0.
  PowerShell blocks the `npm.ps1` shim; `npm.cmd` is available. `node_modules` was absent at first;
  `npm.cmd ci` succeeded and created it.
- Local `main` is synchronized to `origin/main` at merge commit
  `5bfc112a74957e5b0a415a5c43a17619f19357b6`. Phase 0 commits:
  `79bc409f5f5fe1a00cd08de6009ede60b62ae7b7` and
  `bafb97de8f69ac3bc0c2562a0b88f093707276bd`.

## Validation ledger

Environment: Node 26.13.1, npm 11.20.0; lockfile unchanged.

- `npm.cmd ci --cache <temp>` — exit 0; 244 packages added; npm reported 0 vulnerabilities.
  npm 11 warned that install scripts for four packages were not approved. SvelteKit sync emitted
  existing alias and tsconfig path warnings.
- `npm.cmd run check` — exit 0; 0 errors, 0 warnings from svelte-check. Same SvelteKit config
  warnings appear during sync.
- `npm.cmd test` — exit 1; 213 files, 2,085 passed / 2 failed (2,087 total). Both failures are
  upstream `tests/skill-examples.test.ts` checks for `SKILL.md` front matter and its inline example.
- `$env:NODE_ENV='production'; npm.cmd run build` — exit 0; adapter-node output built. Existing
  SvelteKit config notices and large-chunk warnings were printed.
- Selected browser command: `npm.cmd run test:browser -- tests/browser/editor.spec.ts
  tests/browser/project-opening.spec.ts tests/browser/project-package.spec.ts
  tests/browser/wall-dimensions.spec.ts tests/browser/accessory-drag-undo.spec.ts
  tests/browser/3d-furniture-localization.spec.ts
  tests/browser/viewer-navigation-localization.spec.ts --project=chromium` — exit 0, 33 passed.
  It exercised native project create/open/import/export, wall editing, undo/redo, save/reload,
  furniture placement, door/window edits, 2D/3D viewer navigation and screenshot export.
- Additional browser command: `npm.cmd run test:browser --
  tests/browser/room-properties-localization.spec.ts
  tests/browser/opening-catalog-localization.spec.ts --project=chromium` — exit 0, 2 passed;
  verified room property edits and door/window catalog placement.
- `npm.cmd audit --audit-level=high` — exit 0; 0 vulnerabilities. `npm.cmd run audit:gate` could
  not spawn the `npm` executable from this PowerShell/npm.cmd environment (`spawnSync npm ENOENT`);
  direct npm audit completed successfully.
- `npm.cmd run catalog:check` — exit 1; existing upstream catalog manifest reports
  `License notice changed: furniture-kit` in `tooling/catalog-manifest.mjs`.
- Browser screenshots: [dashboard](docs/phase0-baseline/dashboard.png) and
  [blank 2D editor](docs/phase0-baseline/editor-2d.png); both are synthetic and contain no user
  project content.

No app source or dependency lock changes were made. The two unit failures are recorded as upstream
baseline failures, not SpaceForge regressions. One preliminary browser attempt failed before launch
because Chromium was absent; after installing Playwright's pinned Chromium with required profile
access, the selected browser run passed. A second focused run passed 2/2 room/opening specs.

PRs #1 and #2 are merged. Phase 0 workflow checks passed; see the PRs for the full CI record.

## Phase 1 — Workspace

- [x] Added SpaceForge identity, dashboard project search/sorting, and guided local design-brief capture.
- [x] Added optional validated `designRequirements` metadata and format documentation while preserving
  unknown project data and the existing editor workflow.
- [x] Added a workspace panel with actual project/selection/history context, wall-length measurement,
  and explicit unavailable states for unimplemented AI, analysis, and alternatives.
- [x] Added focused schema/round-trip unit tests and a Chromium end-to-end flow covering responsive
  dashboard viewports, brief save/open, editor context and project search.
- [x] Fixed a browser-discovered wizard bug caused by numeric bindings producing numbers instead of
  strings; focused browser flow now passes.

Validation on Node 26.13.1 / npm 11.20.0:

- `npm.cmd run check` — passed, 0 Svelte diagnostics; pre-existing SvelteKit alias/tsconfig notices.
- `npm.cmd test -- tests/design-requirements.test.ts` — passed, 4/4.
- `NODE_ENV=production npm.cmd run build` — passed after the wizard fix; existing configuration
  notices and bundle-size warnings remain.
- `npm.cmd run test:browser -- tests/browser/spaceforge-workspace.spec.ts --project=chromium` —
  passed, 1/1 after rebuilding. Covers local brief save/open and dashboard/editor flows.
- Full unit suite — 2,089 passed, 2 failed in pre-existing upstream `tests/skill-examples.test.ts`
  checks for `SKILL.md`; same baseline failures documented above.
- No live AI provider calls were made; provider credentials/spending approval are not available.

The inherited cross-browser suite had outdated dashboard-title assertions and treated the new static
SpaceForge mark as a project thumbnail. Updated those expectations to match current behavior. The
focused language/library/thumbnail Chromium suite passed 36/36. Phase 1 PR #3 was merged to `main`
at `acb354b` on 2026-12-02.

PR #3's CI audit gate then exposed five new high/critical advisories against transitive
`websocket-driver@0.7.5`. Backported Phase 2's compatible lockfile-only remediation to the Phase 1
base (`websocket-driver@0.8.3`, `websocket-extensions@0.3.0`); no audit exception was added. Local
Windows cannot run `npm run audit:gate` because its script invokes `npm` without the `.cmd` suffix;
verify the audit in CI.

## Phase 2 — AI API and spatial intelligence

- [x] Implemented provider-independent server orchestration with OpenAI-compatible streaming for
  OpenAI, OpenRouter, and administrator-allowlisted custom HTTPS endpoints. Native Gemini protocol
  support remains pending.
- [x] Added server-memory credential sessions, capability/model discovery, connection testing,
  configurable request budgets, cancellation, bounded retries, SSE events, and sanitized failures.
- [x] Added validated provenance-aware AI requirements nested under the existing Phase 1 brief,
  preserving compatibility with current main and existing project packages.
- [x] Added live native project context, revision fingerprints, room graph with distinct physical
  adjacency and doorway connectivity, typed read-only tools, guidelines, image reference handling,
  and bounded tool runtime. No geometry mutation or layout generation was added.
- [x] Added deterministic context/provider/security/schema tests, browser assistant flows,
  evaluation prompts, API configuration docs, and Phase 2 report.

Phase 2 completion is based on `origin/main` at `acb354b` and published on
`phase/02-ai-context-completion`. [PR #6](https://github.com/4shil/SpaceForge/pull/6) merged to
`main` with merge commit `080e8a5679138eca4df27866b8602f81198937c7`. Its required `build` check and
phone viewport benchmark passed; the optional cross-browser matrix was still running with no
failures at report finalization. Local `main` is synchronized. Live API verification remains pending
because credentials and a spending budget were not provided. The full suite retains two unchanged
upstream `tests/skill-examples.test.ts` failures.

## Phase 3 — Agentic floor plan generation

- [x] Started from current `main` at `38eb262`, which includes Phase 2 PRs #6 and #7. Inspected but
  did not merge divergent `phase/02-ai-context` Phase 3 code; its old generator and AI modules were
  incompatible with current requirements/context contracts.
- [x] Added version-2 `LayoutCandidate` contracts and a CPU-only deterministic integer-centimetre
  row-grid constraint search. It generates up to three balanced/compact/privacy candidates, checks
  minimum room dimensions, rectangle overlap, envelope, shared boundaries, wall loops, opening
  host/clearance, entrance and door-graph reachability, with cancellation and bounded timeout.
- [x] Added native conversion to stable-ID walls, detected room metadata, doors and exterior
  windows. `readProject` and `resolveRooms` verify conversion; required rooms are checked against
  saved requirements before acceptance.
- [x] Added stale revision/floor rejection and a store-owned one-step accept transaction. The
  generation panel supports generation, candidate preview/selection, cancellation, apply and
  discard without touching the live project until acceptance.
- [x] Added deterministic unit tests and browser coverage for 12 x 10 m one-bedroom and 15 x 12 m
  three-bedroom briefs, infeasibility, preview/discard/apply, 2D/3D switching, save/reload and JSON
  export.

Validation on Windows 11 / Node 26.13.1 / npm 11.20.0:

- `npm.cmd run check` — passed with 0 Svelte errors/warnings; existing SvelteKit alias/tsconfig
  notices remain.
- `npm.cmd test -- tests/layout-generation.test.ts` — passed 11/11.
- Focused schema/generation/localization command — passed 36/36.
- `npm.cmd test` — 2,112 passed, 2 failed across 218 files. Both failures are the inherited
  `tests/skill-examples.test.ts` checks for `docs/skills/openplan3d-plan-authoring/SKILL.md`, already
  recorded in the Phase 0 baseline. No other unit test failed.
- `NODE_ENV=production npm.cmd run build` — passed; upstream alias/tsconfig and large-chunk notices
  remain.
- `npm.cmd run test:browser -- tests/browser/spaceforge-generation.spec.ts --project=chromium` —
  passed 1/1 after rebuilding. It applies generated geometry, verifies actual room context, toggles
  2D/3D, reloads the saved project, and confirms exported native walls/doors/windows.
- Generation, Phase 2 assistant and Phase 1 workspace Chromium tests — passed 3/3.
- No live API requests were made; generation is deterministic and does not require provider
  credentials.

The preview is actual proposed editable geometry, not a rendered image plan. The solver treats the
saved rectangular plot dimensions as the usable envelope with zero setbacks; OpenPlan3D has no
native plot object. It is a bounded row-grid search, not a complete CP-SAT optimizer, and does not
certify accessibility, egress, local code or construction suitability.

Phase 3 merged in [PR #8](https://github.com/4shil/SpaceForge/pull/8), merge commit
`b6c79b1d9722377bd304da57e1e50b4b8e72c329`.

## Phase 4 — Intelligent layout optimization and design analysis

- [x] Started `phase/04-optimization` from `origin/main` at merged Phase 3 commit `b6c79b1`.
- [x] Added deterministic weighted metrics, evidence and limitations in `src/lib/models/layoutAnalysis.ts`.
  Invalid candidates have no aggregate score and are excluded from ranking. Unknown metrics are
  unavailable; score weights are renormalized over known metrics and coverage is reported.
- [x] Added ranked alternative cards with actual geometric SVG previews, configurable priorities,
  candidate preview overlays and evidence-based privacy/window/circulation observations. The row-grid
  search now evaluates feasible partitions and retains the best per strategy; Phase 3 hard checks and
  acceptance validation remain authoritative.
- [x] Added 30-case synthetic benchmark. Same-machine single-run comparison: Phase 3 first-feasible
  search scored 58.00/100 at 383.21 ms average; Phase 4 search scored 59.76/100 at 761.85 ms average.
  Both yielded 24/30 feasible briefs, 70 valid candidates and 2.33 candidates per brief. Phase 4
  explored 48.5 partitions on average versus 23.0. This indicates a modest score gain at roughly 2x
  search time; it is not a statistically significant result.
- [x] Focused checks: `npm.cmd run check` passed with zero Svelte diagnostics; layout analysis,
  generation and 30-case benchmark suites passed 15/15 tests.
- [x] `npm.cmd run check` passed with zero Svelte diagnostics; production build passed; Chromium
  generation/analysis workflow passed 1/1 and captured 1366×768 / 1920×1080 screenshots.
- [x] Full suite `npm test`: 2,121 passed across 220 files. A Windows CRLF mismatch in
  `tests/skill-examples.test.ts` was fixed by normalizing fixture text before assertions; focused and
  full suites pass. Cross-browser history and analysis limitations are documented in
  `PHASE_4_REPORT.md`.
- [x] Published implementation commit `390ff96` on `phase/04-optimization` and opened PR #9:
  https://github.com/4shil/SpaceForge/pull/9. Reopening the PR queued the GitHub `Web checks`
  workflow after the initial push did not. `AGENTS.md` now permits a reviewed merge commit after
  validation and required checks.
- [x] Exact-head browser traces confirmed inherited provider-settings assertions targeted the old
  browser-key UI. Updated those tests to the server-session contract and corrected blocked-storage
  removal so it clears in-memory preferences after server credentials are removed. Focused
  Chromium browser coverage passed 6/6 and Firefox/WebKit passed 12/12 after installing the local
  Playwright browsers; `tests/aiKeys.test.ts` passed 6/6; Svelte check, full unit suite and
  production build passed. GitHub WebKit shards timed out while installing system dependencies, so
  CI now uses the matching Playwright container with browsers and dependencies preinstalled. The
  first container run exposed Firefox's root HOME ownership check; the Firefox CI command now sets
  HOME to `/root`. The latest exact-head workflow must pass before any merge.

## Phase 5 — Visual AI and self-correction

- [x] Working on `phase/05-visual-intelligence`, based on Phase 4 merge `ae15ade`; review/publication status is recorded in `PHASE_5_REPORT.md`.
- [x] Candidate-only 2D capture in `src/lib/utils/candidateImage.ts`: labelled room names, dimensions,
  walls, openings, entry and door-connected circulation paths rendered from actual `LayoutCandidate`
  geometry. No isolated 3D candidate scene was added (see limitations).
- [x] Validated critique contract in `src/lib/models/visualCritique.ts`: candidate ID, affected room
  IDs, category, severity, visual and geometry evidence, typed suggested correction, confidence,
  uncertainty and limitations. Malformed output, unknown rooms, unsupported measurements, noncanonical
  geometry evidence, out-of-range values and unsafe compliance/safety claims are rejected.
- [x] Vision capability detection and bounded PNG signature, dimensions and payload validation in `src/lib/server/ai/vision.ts`;
  server-side inspection prompt and JSON parsing in `src/lib/server/ai/visualInspection.ts`;
  credential-protected `POST /api/ai/inspect` with size, token, budget and expected-revision checks.
- [x] Typed correction engine in `src/lib/models/correctionEngine.ts` (strategy, entrance, room order,
  soft objectives and validated opening position) with required-room preservation and no free-form
  geometry. Preference-only changes are disallowed so a score cannot increase without design change.
- [x] Bounded self-correction loop in `src/lib/models/selfCorrection.ts`: two iterations by default,
  three maximum, hard validation and scoring before acceptance, strict-improvement rule, history and
  cancellation.
- [x] Visual review workspace tab in `src/lib/components/ai/VisualReviewPanel.svelte`: inspect,
  optimize, actual image, findings, room highlighting, original/improved comparison, score coverage,
  correction history, token usage, cancel, apply and discard.
- [x] Offline fallback `deterministicLocalCritique` is measured-geometry-only and explicitly labelled;
  it sends no image and never simulates live AI output.
- [x] `npm.cmd run check`: 0 errors, 0 warnings (existing SvelteKit `alias`/`tsconfig` notices only).
- [x] Production build passed. Full suite: 2,159 tests passed across 226 files. Focused Phase 5
  suites passed 37/37 across five files plus the benchmark.
- [x] Chromium browser: visual-review fallback flow 1/1 and existing generation/acceptance flow 1/1.
  Screenshot: `docs/screenshots/phase5-visual-review-1366x768.png`.
- [x] 9-case deterministic benchmark: 8/9 feasible, mean score 78.79 at every stage, 0 accepted and
  8 rejected corrections, 0 provider API calls. This is a negative result, not an AI-quality claim;
  see `EVALUATION.md` and `PHASE_5_REPORT.md`.
- [x] Additional safety checks: candidate revision is checked against the live editor before and after
  inspection; the actual preview is visible before the provider responds; visual prose cannot contain
  unsupported dimensions, while geometry evidence must exactly match canonical candidate facts.
- [x] Final commit, PR, merge and deployment status: see `PHASE_5_REPORT.md`.
- [x] PR #10 merged to `main` as `bfe0395`; PR and post-merge checks each passed 28/28. The public
  host still returns HTTP 200 with the legacy `open3dFloorplan` title; Firebase rollout is unverified.
- [ ] Live provider vision validation: not run. No provider credentials or spending authorization
  were available in this environment.

## Architectural intelligence enhancement (feat/architectural-intelligence)

- [x] Root cause of ~99.84 m strip rooms confirmed: a 10,000 cm envelope equal-subdivided by the
  row-grid generator (9984 cm cells after wall thickness), minimum-only validation, a dormant
  cm-to-m label swap in `effectiveBrief`, unit-blind requirement ranges, and silent 100 m clamps.
- [x] New `architecture_knowledge/` runtime modules (11 Markdown files) loaded server-side by
  `src/lib/server/ai/knowledge.ts` (deterministic keyword/topic selection, 6,000-char cap, no
  extra API calls) into the chat system prompt, `get_architectural_guidelines`, and the vision
  extraction prompt. Provider, schemas and UI unchanged.
- [x] Geometry fixes: cm brief normalization, unit-aware ranges, 60 m envelope / 15 m / 60 m2
  occupied-room plausibility ceilings, plus `layoutQuality.ts` validator (aspect, strips,
  overlaps, containment) wired into generation and scanned-candidate acceptance.
- [x] Verification (Node 26, this machine): `npm run check` 0 errors; `npm test` 2,199 tests /
  230 files passed; production build passed; browser generation spec 1/1. Knowledge strings
  verified present in the built server bundle only.
- [ ] Live provider generation tests (5 planned): not run. No provider credentials exist in this
  environment (keys are server-session only by design); 0 live API calls consumed. Live behaviour
  of the new prompts remains unverified until a provider is configured in the UI.

### Live verification + generation quality follow-ups (same branch, local only)

- [x] Live provider tests through the app API against a local custom proxy
  (`subq/subq-savant-latest`): loopback HTTP custom endpoints now allowed only when the host is
  in `SPACEFORGE_CUSTOM_AI_HOSTS` (HTTPS unchanged elsewhere). 7 chat sessions consumed
  (5 planned prompts + user's "create a l shaped house" + 1 retry). Knowledge injection and
  `get_architectural_guidelines` observed working; blank-reply bug found (tool iterations
  exhausted before any text) and fixed with a bounded no-tools final synthesis request plus a
  UI empty-reply fallback. `submit_requirements` tool description now spells out the exact
  v1 shape and omit-optional-fields rule after observed field-by-field validation retries.
- [x] Generation taste fix: role preferred-size defaults in the solver, programme-weighted
  row/column subdivision (was equal cells — 49 m² bathroom in user screenshot), and
  footprint-from-programme envelope sizing (Σ preferred ×1.30 capped by plot; tight plots
  unchanged). Analysis denominators, critique evidence, candidate rendering and previews now
  use building-envelope dims; UI disclosure updated (en/pt).
- [x] `docs/AI_FUNCTIONS.md`: 1,950-line verified reference of all AI functions (5 flows,
  provider/session security, 13 tools + submit_requirements schema, knowledge system,
  generator internals, vision/ML, inspection/self-correction, limits table, live findings,
  discrepancies). §20 D7 updated to resolved.
- [x] Verification: `npm run check` 0 errors; `npm test` 2,205 tests / 230 files passed;
  production build passed; browser generation spec 1/1. No push/PR per user instruction
  (branch remains local; PR #13 from earlier commits untouched).

### Internal MCP designer (feat/internal-mcp-designer, local)

- [x] Direct AI-authored geometry: internal in-process MCP host (6 tools:
  get_capabilities/get_scene/get_assets/apply_design/validate_design/get_screenshot-stub)
  in `src/lib/server/ai/internalMcp.ts`; chat loop translates provider function calls to MCP,
  breaks after one successful apply_design batch (one undo step, revision-checked client apply
  via `designCommands` + `readProject` gate). JSON-text batch fallback retained.
- [x] Single root `INSTRUCTIONS.md` designer prompt (372 lines) replaces the 11-file knowledge
  loader and legacy instructions in the chat path; old 12 tools + submit_requirements removed
  from chat (manual Generate/solver flow kept isolated). Local ML service deleted
  (external-AI extraction only; start scripts simplified).
- [x] Output/timeout bounds raised for reasoning models (32768+/600s in live test config;
  validation caps 65536/600s) after live diagnosis: hidden reasoning deltas consumed the old
  8192 cap before tool calls completed.
- [x] Live tests (7-call budget exhausted, all via local SubQ proxy): complete-house prompt
  SUCCEEDED through the app (1 apply_design, 72 ops, 8 derived rooms all reachable — verified
  by offline re-apply); kitchen diagnostic emitted a valid tool call via direct proxy;
  L-shaped prompt timed out twice client-side (no captured design); villa + Kerala prompts
  NOT run (budget). No further live calls made.
- [x] Offline: targeted suites green (internal-mcp 17, design-commands 21, scene-screenshot 16,
  spatial-context, security bounds updated); browser assistant spec passes after repairing
  pre-existing PR#12 flow drift (Connect-API step, Prompt Only mode, panel auto-open race).
  Independent QA verdict was BLOCK on the two-batch workflow; resolved by enforcing
  single-batch end-to-end. Remaining QA minors documented in PR description.

### Stabilization round (feat/internal-mcp-designer, local until push)

- [x] Room labelling (`label_room` by roomId/anchor, applied after derivation; warnings on miss),
  native `surfaces` exterior polygons (types/validation/2D+3D/SVG rendering, bridge collection),
  rotation/scale/height bounds, context-fidelity passthrough (curvePoint, heights, scale unscaling).
- [x] Reliability: per-iteration latest-snapshot token accounting with reasoningTokens separated,
  progress-stage SSE events in the assistant UI, structured scene trimming, visual-review
  attachment caps/append semantics, truncated-JSON correction message, mocked-provider
  chat-route tests (4). Tool schemas slimmed ~22%; capabilities summary 681 chars.
- [x] Offline: check 0 errors; full suite 2,281 tests pass; production build passes; browser
  assistant + generation specs pass. `assistant-shares` flake = Vitest 5s default timeout under
  parallel load (passes isolated/full re-runs; no shared state found).
- [ ] Live tests (fresh 7-call budget, local SubQ proxy, all via app chat API): T1 kitchen
  5x4m APPLIED+VERIFIED (19 ops, labelled Kitchen 20 m2, reachable). T2 L-shaped house x3
  attempts and T3 villa, T4 Kerala each hit the 600s deadline inside provider reasoning;
  T5 unseen in-law-suite prompt consumed all 65,536 output tokens as reasoning (65,516)
  before any tool call. Budget exhausted 7/7; no designs captured for T2-T5. Whole-house
  prompts on this endpoint currently exceed reasonable latency in hidden reasoning
  (reasoning_effort is ignored by the proxy for savant-latest); smaller/scoped designs work.

### Reliability/latency round (no live calls made)

- [x] Official SubQ docs verified: Chat Completions `reasoning_effort` low|high|max (default
  high, cannot be off), reasoning billed as output, temperature 1/omitted only. Snap is a
  Decisions-API model, not a generation model (never used as one here).
- [x] Proxy comparison (metadata only): localhost:20128 reports
  `thinkingEffortSupported:false` for savant entries and live streams showed reasoning
  unchanged with `reasoning_effort=low` sent — the proxy appears to drop/ignore the parameter
  and run upstream at default effort. Client forwarding is now scoped exactly (native subq
  provider or Savant-named model, stream + connection-test paths) and unit-tested.
- [x] Prompt trim: removed duplicated MCP capabilities summary from the system prompt
  (INSTRUCTIONS.md + tool schemas already carry it); added compact-command directive
  (short ids, omit defaults). Defaults raised to 8192 output tokens / 180s timeout.
- [x] Offline: check 0 errors; full suite 2,282 tests pass; production build passes.
  NO live API calls this round — 3-call verification (house, L-shaped+parking/garden,
  visual correction) awaits explicit user authorization.

### Final verification round (3 authorized live calls, local proxy)

- [x] Call 1 `gc/gemini-2.5-flash` house: provider stream failed generically in 20.8s
  (no geometry; likely gc-pool auth/stream issue — model metadata exists but chat path failed).
- [x] Call 2 `openrouter/openrouter/free` house (117.9s): APPLIED after two in-turn
  validation corrections (label_room both-fields, door position 0). 35 ops; offline re-apply:
  5 rooms (Bedroom2 7.2, Living/Dining 17.5, Master 9.0, Bathroom2 22.5, Room5 6.8 m2),
  furniture all inside rooms, lawn surface; BUT 3/5 rooms unreachable (only 3 doors),
  1 generic label, kitchen squeezed into Living corner, only 2 windows. Pipeline works;
  this generation's architecture is poor. Usage cum: in 29,733 / out 7,117 (reasoning 2,577).
- [x] Call 3 visual correction on Call-2 design (212.4s, screenshot PNG + scene context):
  targeted ops only (remove wrong door, add 3 doors, 1 label attempt).achieved: ALL rooms
  reachable now; label missed (roomId churn — anchor preferred, INSTRUCTIONS updated offline).
  Usage cum: in 23,805 / out 20,174 (reasoning 19,985). Screenshot before/after inspected (SVG render).
- [x] Official SubQ credentials: none configured in env/.env (only proxy available);
  Savant via proxy previously exhausted reasoning budgets on whole-house prompts — not retried.
  3D live screenshot: not captured this round (2D SVG renders inspected; 3D path covered by existing tests).
- [x] Offline after fixes: check 0 errors; targeted suites 60 pass; build passes. Budget 3/3 used, no further live calls.

### Quality round: connectivity gates + live model evaluation

- [x] Connectivity validation: design-changing batches must leave every enclosed room
  reachable from an exterior entrance (multi-source BFS; duplex-safe, ensuite-ok);
  doorless design batches are errors; furniture-only legacy batches warn only.
  Duplicate labels on one enclosed room are errors (unpartitioned-design guard).
  Dimension/label/furniture-overlap issues are warnings surfaced to the model.
- [x] 3D defect fixed: exterior surfaces z-fought the site floor (raised +2cm, DoubleSide;
  room floors DoubleSide against winding culling). Verified via Playwright harness:
  real captured project renders in 2D and 3D, lawn surface visible.
- [x] Captured live ops pinned as regression fixture (`tests/fixtures/live-house-v1.json` +
  `live-fixture-regression.test.ts`): original batch now rejected (unreachable + duplicate
  labels), corrected geometry reachable.
- [x] Live this round (local proxy): llama-3.3-70b stream-fails via proxy; gc/flash pools
  stream-fail; openrouter/free timed out once (600s); oc/nemotron-3.5-lightning-free:
  S1 2-bed applied (77s, reachable, labelled; 1 bedroom missing, furniture overlaps),
  S3 kitchen applied after gate-forced door correction (41s, Kitchen 20m2 reachable),
  S2 3-bed failed convergence (unpartitioned labels / malformed args across 3 attempts).
  Proxy process then died (connection refused) — S2 retry, L-shaped, courtyard, Kerala,
  villa, modification, visual-correction and sealed duplex scenarios remain UNRUN pending
  proxy restart. No further live calls made after proxy loss.
- [x] Offline: check 0 errors; full suite 2,297 tests pass; production build passes.

### Quality verification round (proxy restarted; unlimited API, ~10 scenarios)

- [x] Requirement-completeness gate in apply_design/validate_design: prompt bedroom/bathroom
  counts (incl. per-unit duplex multiplier) checked against labelled derived rooms; kitchen
  required when named on creation prompts. Severe furniture overlap (>25%, non-decor) is now
  an error for design-changing batches. get_scene tolerates roomId:null.
- [x] Live (oc/nemotron-3.5-lightning-free primary; oc/deepseek-v4.1-flash-free best single
  whole-house result; nvidia/ and gc/ pools stream-fail via this proxy; openrouter/free
  high-variance 51-600s): S1 2-bed applied (reachable, labelled; 1 bedroom only, furniture
  overlaps), S3 kitchen applied after gate correction (20m2 labelled reachable), S2 3-bed
  FAILED convergence across 4 attempts/models (unpartitioned labels, malformed args),
  S6 Kerala APPLIED via openrouter/free (102 ops, 9 labelled rooms incl Veranda, all
  reachable, road/path/driveway/lawn/garden surfaces), S7 villa APPLIED via openrouter/free
  (95 ops, 8 rooms, road-driveway-parking chain connected), S8 modification APPLIED
  (2 targeted ops on S6, preserved geometry), S9 visual correction APPLIED (targeted
  furniture/door/window fixes from screenshot, warnings cleared), S10 sealed duplex
  APPLIED via openrouter/free (6 rooms exactly as specified, party wall doorless,
  multi-source reachable). S4 L-shaped and S5 courtyard FAILED after multiple attempts
  across models (reasoning-cap exhaustion / 600s timeouts / duplicate-label loops).
- [x] Offline: check 0 errors; full suite 2,300 tests pass (1 fixture expectation updated
  for overlap gate); production build passes. 3D verified previous round via harness
  (surfaces z-fight fixed); this round 2D SVG renders inspected for S6/S7/S10.
