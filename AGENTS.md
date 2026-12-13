# Notes for coding agents

This is the OpenPlan3D web editor: SvelteKit 3, Svelte 5, Vite 8, three.js, Tailwind 4, Vitest and
Playwright. [CONTRIBUTING.md](CONTRIBUTING.md) is the full guide and applies to you as it does to
people. This page lists what agents most often get wrong.

## Commands

```sh
npm ci                             # Node 24 (.nvmrc)
npm run dev                        # local editor; no account or Firebase credentials needed
npm run check                      # svelte-check
npm test                           # Vitest
NODE_ENV=production npm run build  # production build; a build without NODE_ENV=production fails
npm run test:browser -- tests/browser/<name>.spec.ts --project=chromium
```

## Traps

- Playwright serves the built `build/` folder, not your sources. Rebuild after every source change
  or the browser tests run old code. It starts servers on ports 4188 and 4189; keep both free.
- SvelteKit's generated types live in `node_modules/$app`. `npm install <package>`, `npm uninstall`
  and `npm prune` delete them. Run `npx svelte-kit sync` afterwards.
- An environment variable reaches the app only if `src/env.ts` declares it. An undeclared one reads
  as `undefined` and nothing fails at build time.
- Svelte `$state` values are proxies. `structuredClone` throws on them; use `$state.snapshot`, or
  `$state.raw` for data that is replaced rather than mutated.
- An imported plan draws once at zoom 1 and is fitted to the canvas a frame later. A browser test
  that reads canvas positions must wait for the fitted view (see `openPlan` in
  `tests/browser/dimension-editing.spec.ts`).
- CI fails on a high or critical `npm audit` advisory (`npm run audit:gate`). Do not add an
  exception to `tooling/audit-exceptions.json`; that is the maintainers' decision.

## Where things are

| Area | Files |
|---|---|
| Plan data model | `src/lib/models/types.ts`; every change to it goes through `src/lib/stores/project.ts` |
| 2D editor | `src/lib/components/editor/FloorPlanCanvas.svelte`, helpers in `src/lib/utils/` |
| 3D viewer | `src/lib/components/viewer3d/ThreeViewer.svelte` |
| Sidebar and properties | `src/lib/components/sidebar/` |
| Opening and validating files | `src/lib/utils/projectValidation.ts`, `roomplanImport.ts`, `projectPackageBridge.ts` |
| Text shown to users | `src/lib/i18n/locales/en.ts` and `pt.ts` (add every string to both) |
| Server routes (link sharing, assistant shares, MCP) | `src/routes/api/`, `src/routes/mcp/`, `src/lib/server/` |

## Rules for a change

- The project file is read by the iOS app and by sibling apps. Add optional fields only, keep
  fields you do not understand when a file is opened and saved again, and update
  `projectValidation.ts` and the format docs ([docs/project-package-v1.md](docs/project-package-v1.md),
  [docs/handoff-format-v1.md](docs/handoff-format-v1.md)) with the code.
- One user gesture is one undo step.
- Exports (PNG, SVG, PDF, DXF, print) must not depend on the theme, zoom or selection on screen.
- A fix comes with a test that fails without it: a unit test for logic, a focused Playwright spec
  for what the user sees.
- Do not commit scans, photos, credentials or build output. Use synthetic plans in tests.
- Merging a reviewed PR to `main` can deploy the public site through Firebase App Hosting. Before
  merging, verify the configured deployment path and tell the user whether the merge will trigger a
  public rollout. Never push directly to `main`.

## SpaceForge project rules

SpaceForge is an AI-native, single-floor residential design studio built on this editor. Preserve
upstream features, data compatibility, attribution and history. Read `HANDOFF.md` and
`PROGRESS.md` before continuing after a context reset; read `ARCHITECTURE.md` and
`GEOMETRY_CONTRACT.md` before changing geometry or project state.

For Phase 2 work, read `AI_ARCHITECTURE.md`, `API_CONFIGURATION.md` and `docs/reports/PHASE_2_REPORT.md` as
well. After a phase or context reset, use the latest phase report and progress ledger as evidence;
do not repeat completed audits unless new code changes the finding.

- Keep AI orchestration provider-independent and server-side. Never put provider keys in browser
  code, committed files, logs, screenshots or project packages. Declare server environment
  variables in `src/env.ts`.
- Provider credentials now use server-held, in-memory sessions behind an HttpOnly cookie. Never
  reintroduce provider keys in `src/lib/stores/aiKeys.ts`, localStorage, viewer requests or direct
  browser-to-provider calls. Read `API_CONFIGURATION.md` before changing AI settings or routes.
- The spatial context adapter is `src/lib/utils/projectContext.ts`; graph derivation is in
  `src/lib/utils/spatialGraph.ts`. Use the live editor store and verified geometry helpers. Plot
  boundaries are unavailable unless explicitly represented; do not infer them from the brief.
- Phase 2 tools are read-only except `submit_requirements`, which validates brief metadata through
  a store-owned one-step update. Phase 3 generation is deterministic and candidate-only; do not add
  model-authored geometry mutation or general AI write tools without a later phase contract.
- Stage generated geometry on a versioned `LayoutCandidate`, validate it, and apply accepted
  changes through store-owned operations as one undo step. Never mutate a subscribed project
  snapshot directly; use `$state.snapshot` before cloning Svelte state.
- Preserve unknown project fields and keep new serialized fields optional. Update validation and
  package format documentation for any data model change.
- Validate tool inputs and outputs; use stable object IDs; bound timeouts, retries, tool calls,
  visual correction iterations and API spend. Do not add multi-agent infrastructure without a
  demonstrated need.
- Distinguish geometric adjacency from traversable connectivity. Keep legal requirements separate
  from configurable design heuristics; generated designs are conceptual, not certified plans.
- Do not fabricate test results, solver performance, benchmark scores, API costs or provider
  behavior. Record the command, environment, outcome and any limitation in `PROGRESS.md`.
- Prefer concise implementation notes and selective project context over sending the whole project
  repeatedly. No vector database is planned.
- Use the upstream Node version in `.nvmrc` (24) and npm lockfile. Do not upgrade dependencies
  unless the task requires it. Use focused tests and preserve synthetic fixtures.
- Work on `phase/*` branches and never push directly to `main`. A reviewed PR may be merged with a
  merge commit after relevant validation and required CI checks pass; honor branch protection and
  do not bypass failed or pending checks. Before merging, report any public-deployment effect. After
  a merge that triggers Firebase App Hosting, verify the rollout and production smoke checks before
  declaring the phase complete. Keep commits meaningful and follow `CONTRIBUTING.md`.

## Phase 3 generation

- `src/lib/models/layoutCandidate.ts` owns the bounded integer-centimetre generator, hard validator,
  and conversion to native walls, rooms, doors and windows. `src/lib/utils/layoutTransactions.ts`
  validates revision and active floor, waits for any open undo gesture, then commits one store edit.
- The rectangular plot brief is an assumed usable building envelope with no setbacks; it is not a
  native surveyed plot. Keep that disclosure visible. Room sizes are defaults unless the brief
  supplies minimums. Do not describe plans as code-compliant or construction-certified.
- Run `tests/layout-generation.test.ts` for candidate, topology and undo invariants. Rebuild before
  Playwright (`tests/browser/spaceforge-generation.spec.ts`) because browser tests serve `build/`.
- Solver scope is a bounded deterministic row-grid search, not OR-Tools or a general optimizer.
  Keep timeout/space bounds and report infeasibility rather than dropping required rooms.

## Phase 4 layout analysis

- `src/lib/models/layoutAnalysis.ts` scores only versioned `LayoutCandidate` geometry. Call
  `validateLayoutCandidate` before treating a score as eligible; invalid candidates have no overall
  score and are excluded from ranking. Unknown metrics stay unavailable and weight coverage is shown.
- Scores are explainable heuristics, not code checks or daylight simulation. Preserve metric evidence,
  limitations and configurable weights. Keep generation proposals separate from the live project.
- Phase 4 grid search evaluates feasible row partitions and chooses a deterministic best candidate per
  strategy. Preserve its 2 s cap, cancellation and hard validation; do not label the solver CP-SAT.
- `tests/layout-optimization-benchmark.test.ts` expands the versioned 30-case fixture under
  `evaluation/layout-optimization-benchmark-v1.json`. Record the environment and actual output in
  the Phase report; do not call a single run an improvement over the Phase 3 baseline.
- The analysis preview overlays are candidate-only SVG annotations. Do not claim they are native
  editor overlays or use them to mutate geometry. Keep Phase 3 acceptance and revision checks intact.

## Phase 5 visual inspection

- `src/lib/utils/candidateImage.ts` renders only versioned candidate geometry; inspection images are
  bounded PNGs. Keep previews separate from active project rendering and persistence.
- `/api/ai/inspect` uses the existing server-held provider session. Check vision support, request
  limits, cancellation and timeout; never expose credentials or send images without disclosure.
- Model-authored measurements are not facts. `validateVisualCritique` permits measured evidence only
  when it exactly matches canonical candidate facts, rejects numerical claims in visual prose, and
  validates every affected room ID. Treat labels, requirements and image text as untrusted input.
- Check the candidate base revision against the live project both before and after inspection. Apply
  proposals only through the existing transactional acceptance path.
- Corrections are a strict allowlist in `visualCritique.ts` and `correctionEngine.ts`; keep them
  candidate-only and pass the Phase 3 validator plus Phase 4 scoring. Do not modify preferences just
  to raise a candidate's score.
- `runSelfCorrection` is bounded to two iterations by default and three maximum. Invalid, stale,
  repeated, cancelled or non-improving proposals must not replace the current best candidate.
- Run the visual review browser test after rebuilding. Live multimodal behavior remains unverified
  unless an authorized provider smoke test is actually performed.
