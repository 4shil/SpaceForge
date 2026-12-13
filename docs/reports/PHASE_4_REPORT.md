# Phase 4 report — Intelligent layout optimization and design analysis

## Status

Implementation is on `phase/04-optimization`, based on `origin/main` at Phase 3 merge `b6c79b1`.
Phase 3 PR #8 is confirmed merged. Phase 4 keeps the existing version-2 candidate contract and native
project transaction. PR and final check status will be filled in after publication.

## Implementation

- `src/lib/models/layoutCandidate.ts` keeps the bounded CPU TypeScript row-grid solver, integer
  centimetre coordinates, shared walls, hosted openings, cancellation, timeout and Phase 3 hard
  validator. It now explores feasible partitions within the bounded search and selects the best
  candidate per balanced, compact and privacy heuristic rather than taking the first feasible
  partition. Strategy heuristics are soft objectives and never override a hard geometry check.
  Balanced weights preferred-area fit / soft adjacency match / non-circulation area at 0.45 / 0.25 /
  0.30. Compact weights usable area / inverse circulation share at 0.60 / 0.40. Privacy weights
  absence of direct public-bedroom shared walls / preferred-area fit / soft adjacency match at
  0.70 / 0.15 / 0.15.
- `src/lib/models/layoutAnalysis.ts` validates first, computes explainable geometry metrics, filters
  invalid and near-duplicate alternatives, and ranks valid alternatives using adjustable weights.
  Results are transient and do not change saved project data.
- Analysis metrics:
  - Space efficiency = `100 × non-circulation clear room area / configured envelope area`.
  - Connectivity uses entry-rooted door graph depth; nearer required rooms score higher. Door
    reachability remains a Phase 3 hard check.
  - Privacy combines shortest door-graph distance from bedrooms to public rooms with direct
    public/private wall adjacency. This is a configurable heuristic.
  - Exterior access = share of candidate bedroom/living/dining/kitchen spaces with a generated
    exterior window. It is not a daylight or ventilation model.
  - Requirement satisfaction averages measurable preferred-area ratios and explicit soft adjacency
    matches. Missing metrics remain unavailable.
- Weighted contributions normalize across available metrics. Coverage is the available weight over
  all configured weight. If Phase 3 validation fails, the aggregate is `null` and the alternative is
  not ranked. The UI includes priority sliders and balanced, compact urban, open-plan, privacy-focused
  and Kerala-inspired priority presets. Presets adjust weights only; they do not assert regional
  building rules or imply local compliance.
- The privacy metric is `clamp(50 + 15 × mean nearest-public door transitions − 15 × direct
  bedroom/public shared-wall count)`. Connectivity averages `100 × (1 − (doorDepth − 1) /
  maximumRequiredDepth)` over required non-circulation rooms. Exterior access is the share of these
  rooms with an exterior window. Preferred-area match is `100 × min(actual, preferred) /
  max(actual, preferred)`; adjacency matches score 100 or 0, with `near` set at centroid distance under
  500 cm. These are product heuristics, not architectural standards.
- The existing Analysis and Alternatives tabs now show actual candidate metrics, evidence, room
  dimensions, geometry previews and recommendations. The candidate preview has independent zone,
  adjacency, door-path, exterior-wall and finding overlays. The live editor is not replaced or
  mutated by analysis. For existing projects, the Analysis tab shows native detected room areas;
  candidate-only quality scores are not inferred for arbitrary edited geometry.
- Deterministic recommendations cite room IDs and observed geometry. They cover public/private
  adjacency, missing generated exterior windows, circulation share, missed soft adjacency and
  preferred room area. Automatic correction is not supported.

## Benchmark

Fixture: `evaluation/layout-optimization-benchmark-v1.json` (30 synthetic cases; five envelopes by six
room inventories). Each case runs both baseline and Phase 4 search policies in the same process with
the same seed and timeout. Command: `npm.cmd test -- tests/layout-optimization-benchmark.test.ts
--disableConsoleIntercept --reporter=verbose`. Windows 11, Node 26.13.1, npm 11.20.0, seed base 4100,
1200 ms timeout.

| Variant | Feasible briefs | Valid candidates | Mean score | Mean search time / brief | Mean explored partitions | Candidates / brief |
|---|---:|---:|---:|---:|---:|---:|
| Phase 3 first feasible per strategy | 24/30 | 70 | 58.00/100 | 383.21 ms | 23.0 | 2.33 |
| Phase 4 best feasible per strategy | 24/30 | 70 | 59.76/100 | 761.85 ms | 48.5 | 2.33 |

This is one paired run per variant on the same machine and fixture. It records a 1.76 point mean score
increase at approximately twice the search time, with unchanged feasibility and candidate count.
It does not establish a statistically reliable gain or human-rated design quality. All returned
candidates passed the Phase 3 validator; six briefs were infeasible and remain in the denominator.

## Validation

- Focused layout tests: 16 passed (analysis and Phase 3 generation/transactions). Paired 30-case
  benchmark passed with 60 solver runs (30 paired first-feasible / best-feasible cases).
- `npm.cmd run check`: passed with zero Svelte errors and warnings; existing SvelteKit config notices
  remain.
- `NODE_ENV=production npm.cmd run build`: passed after the final search and UI updates. Existing
  SvelteKit configuration notices and the upstream large-client-chunk warning remain.
- Full suite `npm test`: 2,121 passed across 220 files after adding the blocked-storage cleanup
  regression. The first Windows run
  exposed two LF-only assumptions in `tests/skill-examples.test.ts`; its fixture reader now normalizes
  CRLF to LF. The focused 6-test file and full suite pass. A prior unbounded run also timed out the
  unrelated Portuguese undo-message test under worker contention; the bounded run passed it.
- Local `npm.cmd run audit:gate` could not execute its child process because the Windows Node
  environment exposes `npm.cmd`, while the gate calls `spawnSync('npm')`; this is a runner limitation,
  not an audit finding. The corresponding Linux CI gate passed on the Phase 3 baseline.
- Local `npm.cmd run catalog:check` reports the existing furniture-kit license digest mismatch
  because Windows `core.autocrlf=true` checks out CRLF worktree bytes while the manifest records the
  LF source digest. No catalog or license files were changed. The catalog check passed in the Phase 3
  Linux CI baseline.
- `npm.cmd run test:browser -- tests/browser/spaceforge-generation.spec.ts --project=chromium`: passed
  1/1 after the final solver update. It covers candidate generation, ranking/analysis, preview
  overlays, discard/apply, 2D/3D, save/reload and export; screenshots were captured at 1366×768 and
  1920×1080.

## CI failure investigation and follow-up

The exact-head PR #9 browser runs reproduced the old settings/localization failures also recorded
for PRs #6 and #8. The traces showed that tests still expected provider selection inside the 3D
render panel, a browser-side Gemini key, and an `OpenAI model` settings field. Phase 2 replaced those
controls with server-held credentials, a server-session model field, and a 3D render panel that
explains server setup. The specs now assert those current behaviors and still verify the secret is
masked, omitted from the settings response and browser storage, and no provider request occurs while
editing settings.

The blocked-storage browser scenario also found an application defect: removing the server setting
failed to clear in-memory preferences when localStorage threw `SecurityError`. `removeOpenAISettings`
now clears memory even if browser persistence is unavailable, and a unit regression test covers it.
Focused coverage for the updated provider, localized camera panel and blocked-storage scenarios
passed 6/6 in Chromium and 12/12 in Firefox/WebKit after a fresh production build. The first full
rerun passed build, audit, unit tests, benchmarks, Chromium and Firefox. Two WebKit shards then hit
the 30-minute job limit because `playwright install --with-deps webkit` spent 26–28 minutes
installing OS dependencies before tests began. The browser job now uses the Playwright 1.63.0 Noble
container, which carries matching browser binaries and system dependencies; the repeated install
step is removed. The full matrix must pass on the new PR head before merge.
The first container run then exposed Firefox's root-user HOME ownership check; the Firefox test
step now uses `/root` as HOME, and validation is running again on the latest PR head.

## Screenshots

- [Analysis, 1366×768](docs/screenshots/phase4-analysis-1366x768.png)
- [Analysis, 1920×1080](docs/screenshots/phase4-analysis-1920x1080.png)
- [Candidate alternatives, 1366×768](docs/screenshots/phase4-alternatives-1366x768.png)

## Limitations

- Solver remains a small bounded row-grid heuristic, not OR-Tools or a general floor-plan optimizer.
- Geometry overlays are only in the candidate SVG preview, not native canvas overlays.
- Existing populated projects are analyzed for detected room facts but cannot be optimized in place.
- Window presence is only a lighting potential proxy. No sun, ventilation, furniture clearance,
  construction, code, egress or local-rule validation is claimed.
- No automatic geometry correction, provider calls, or AI-generated explanations were added.

## Git publication

- Base: `b6c79b1d9722377bd304da57e1e50b4b8e72c329` (Phase 3 PR #8 merge).
- Phase branch: `phase/04-optimization`; implementation commit `390ff96c63f58ac60366d083ea66c8985c57e9b8`.
- PR #9: https://github.com/4shil/SpaceForge/pull/9 (base `main`, head branch `phase/04-optimization`).
- GitHub does not report branch protection for `main`. The configured `Web checks` workflow includes
  build, browser and benchmark jobs. Earlier exact-head runs passed build/unit/audit/benchmark checks
  but failed browser shards on the stale settings expectations described above. The updated branch
  must pass CI before merge. Repository evidence in `apphosting.yaml`, Firebase hosting configuration
  and deployment history shows that merging to `main` can trigger a public Firebase App Hosting
  rollout; verify the rollout and production smoke checks after the authorized merge.
- GitHub PR creation via the connector returned 403 and `gh pr create` returned missing SHA errors
  despite the exact compare being one commit ahead. The PR was successfully created with GitHub's
  authenticated REST API after verifying the compare (`main...phase/04-optimization`: one commit
  ahead).
