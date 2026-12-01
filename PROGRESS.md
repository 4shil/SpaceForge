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
- [x] Monitor hosted CI and merge PR #1 with a merge commit after CI passed on rerun.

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

PR #1 workflow run `46715444342` passed all 28 jobs. Follow-up run `46716440964` had one
intermittent Chromium failure and two canceled WebKit shards; rerunning failed/canceled jobs passed,
leaving 28/28 successful. PR #1 merged with a merge commit; local `main` is fast-forward synced.
