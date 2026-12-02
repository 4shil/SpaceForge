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
focused language/library/thumbnail Chromium suite passed 36/36. Phase 1 was merged with current
`origin/main` in branch commit `1fa6440`, resolving PR #3's merge conflicts; full PR CI remains to be
checked.

PR #3's CI audit gate then exposed five new high/critical advisories against transitive
`websocket-driver@0.7.5`. Backported Phase 2's compatible lockfile-only remediation to the Phase 1
base (`websocket-driver@0.8.3`, `websocket-extensions@0.3.0`); no audit exception was added. Local
Windows cannot run `npm run audit:gate` because its script invokes `npm` without the `.cmd` suffix;
verify the audit in CI.

The refreshed PR #3 CI exposed an orbit-test drag starting where viewer controls can intercept it;
the matching WebKit shard was canceled while installing system dependencies on a cold Ubuntu runner.
Moved the test drag to the open canvas center and interpolated pointer movement, and raised only
WebKit browser-job timeout to 30 minutes. On Windows / Node 26.13.1:

- `NODE_ENV=production npm.cmd run build` — passed.
- `npm.cmd run check` — passed with 0 Svelte diagnostics.
- `npm.cmd audit --audit-level=high` — passed with 0 vulnerabilities.
- `npm.cmd run test:browser -- tests/browser/viewer-object-editing.spec.ts --project=chromium --grep "selected item drags"` — passed, 1/1.

Full CI for the fix is pending; do not merge until it passes and the PR review requirement is
satisfied.

## Phase 2 — AI and context

- [x] Added a compact active-floor context builder in native XY centimetres, with bounded geometry
  samples and no attachments, image data or full-project upload.
- [x] Added server-only OpenAI Responses adapter behind an `AiProvider` contract and validated,
  non-streaming assistant route.
- [x] Added session-only operator access-token UI, request privacy disclosure, cross-origin rejection,
  disabled-by-default configuration, no-retry behavior, 30-second timeout, 1,200 output-token cap,
  and four requests/minute per process.
- [x] Added mocked-provider/context validation unit tests and a browser check for missing local token.
- [ ] Live provider verification and durable shared-hosting authentication/spend quota remain blocked:
  no provider credentials or spending approval are available, and the in-process rate limit is not a
  cross-instance cost control. Keep server AI disabled for public/shared deployment until those gates
  are supplied.

Validation on Node 26.13.1 / npm 11.20.0:

- `npm.cmd run check` — passed, 0 Svelte diagnostics; existing SvelteKit alias/tsconfig notices.
- `npm.cmd test -- tests/spaceforge-ai.test.ts tests/design-requirements.test.ts` — passed, 11/11.
- `NODE_ENV=production npm.cmd run build` — passed; existing configuration notices and large bundle
  warnings.
- `npm.cmd run test:browser -- tests/browser/spaceforge-workspace.spec.ts --project=chromium` —
  passed, 1/1 after rebuilding; verifies the assistant UI does not send without an access token.
- No live provider request was made; no provider output, API cost or generation quality is claimed.
- PR #4's first CI run was blocked at `audit:gate` by newly published advisories for transitive
  `websocket-driver@0.7.5` under Firebase. No exception was added; npm's compatible fix raised it to
  `0.8.3` and `websocket-extensions` to `0.3.0`. `npm.cmd ci` then installed 244 packages and
  reported 0 vulnerabilities; `npm.cmd audit --audit-level=high` passed.
- Full `npm.cmd test` after the lockfile fix — 2,096 passed / 2 failed (2,098 total); same upstream
  `tests/skill-examples.test.ts` expectations for `SKILL.md` as baseline.

## Phase 3 — Geometry and generation

- [x] Added a deterministic local candidate generator using rectangular room cells, shared-wall
  deduplication, schematic wall-relative doors, optional exterior windows, and explicit limitations.
- [x] Added candidate checks for envelope containment, overlap, boundary references, room connectivity,
  wall/opening geometry and opening clearances before conversion.
- [x] Added native editable `Floor` conversion with unique stable-per-acceptance IDs and validated
  project output; populated floors are not overwritten.
- [x] Added a candidate preview and explicit acceptance UI. Accepted geometry uses
  `applyExternalProject()` as one undo step.
- [x] Added synthetic generator/conversion tests and browser coverage for preview, acceptance and
  single-step undo.
- [ ] This is a first-pass heuristic, not an architectural/constraint solver. Room sizing,
  adjacency optimization, room-specific constraints, privacy/daylight/accessibility, orientation,
  style, furniture, jurisdiction rules, scoring and alternatives remain future work.

Validation on Node 26.13.1 / npm 11.20.0:

- `npm.cmd run check` — passed, 0 Svelte diagnostics; existing SvelteKit alias/tsconfig notices.
- `npm.cmd test -- tests/layout-candidate.test.ts tests/design-requirements.test.ts` — passed, 9/9.
- `NODE_ENV=production npm.cmd run build` — passed; existing configuration notices and large bundle
  warnings.
- `npm.cmd run test:browser -- tests/browser/spaceforge-workspace.spec.ts --project=chromium` —
  passed, 1/1; candidate preview, acceptance and single-step undo verified.
- No AI provider call was used; all layout generation is local and deterministic.

Phase 3 commit `22eb940` is pushed on `phase/03-geometry`; stacked PR #5 is open against
`phase/02-ai-context`: https://github.com/4shil/SpaceForge/pull/5.

PR #4's post-lockfile CI build and benchmarks passed. At the last check, browser shard 4 failed in
Chromium, Firefox and WebKit while additional shards were still pending; detailed logs were not yet
available because the workflow remained in progress. Do not treat PR #4 as green until these failures
are diagnosed and the complete workflow passes. PR #3 also remains open; its current merge status
must be reviewed before merging the stacked phase branches.
