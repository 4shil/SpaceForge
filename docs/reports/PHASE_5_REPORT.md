# Phase 5 report — Visual AI and self-correction

Status: implementation and local validation are complete. PR #10 was merged to `main`.

- Repository: `C:\Users\ashil\AI-Projects\SpaceForge`
- Branch: `phase/05-visual-intelligence`
- Implementation commit: `626957b` (`feat(phase5): add bounded visual inspection and self-correction`)
- Initial report commit: `e733590` (`docs(phase5): record implementation, validation and benchmark evidence`)
- Safety and integration follow-up: `b3d141d` (`fix(phase5): harden visual critique and stale checks`)
- PR/report follow-up: `57012b0` (`docs(phase5): link review and deployment status`)
- Target base named in the Phase 5 brief: `ae15adea5401612b8f446dddfe634bae8d5e7655`
- PR: https://github.com/4shil/SpaceForge/pull/10 (base `main`, branch `phase/05-visual-intelligence`).
- Merge commit: `bfe0395e183aff5037d77ba9b6467427e1c28c3d`.
- Required PR checks passed 28/28 on head `57012b0`; post-merge `main` checks passed 28/28 on
  merge commit `bfe0395`.

## Summary

Phase 5 adds a candidate-only visual review workflow on top of the Phase 3 candidate model and the
Phase 4 scorer/optimizer. A generated floor plan is rendered from its actual geometry, validated
critique can be requested from a vision-capable provider, typed correction operations regenerate the
candidate through the deterministic solver, and only a hard-valid, strictly better candidate is
retained. When no provider is configured, the panel offers a clearly labelled deterministic
inspection that sends no image and never imitates model output.

## Implemented scope

| Area | Implementation |
|---|---|
| Candidate image | `src/lib/utils/candidateImage.ts` renders the candidate to SVG with room names, dimensions, walls, openings, entry and door-connected circulation paths, then rasterizes to bounded PNG. |
| Critique contract | `src/lib/models/visualCritique.ts` defines the versioned structure and validates model output against the exact candidate. |
| Vision support | `src/lib/server/ai/vision.ts` reads provider capability metadata and validates PNG signature, dimensions and decoded byte size. |
| Server route | `src/routes/api/ai/inspect/+server.ts` plus `src/lib/server/ai/visualInspection.ts` build the bounded prompt, call the configured provider and parse structured JSON. |
| Correction engine | `src/lib/models/correctionEngine.ts` maps typed operations to solver overrides only. |
| Self-correction loop | `src/lib/models/selfCorrection.ts` runs inspect → validate → regenerate → hard validate → score → accept if strictly better. |
| UI | `src/lib/components/ai/VisualReviewPanel.svelte` is the Visual review tab in `SpaceForgeWorkspacePanel.svelte`. |
| Offline fallback | `deterministicLocalCritique` in `visualCritique.ts`, labelled "Deterministic inspection (no AI)". |

The panel provides inspect and optimize actions, displays the actual candidate preview before the
request completes, inspection progress,
findings, affected-room highlighting, original versus improved comparison, score with metric
coverage, correction history, token usage, cancellation, and apply/discard.

## Safety and honesty boundaries

- Model output is untrusted. `validateVisualCritique` rejects unknown candidate IDs/room IDs,
  malformed values, out-of-range confidence, non-typed corrections, unsupported measurements in
  prose and measured evidence that does not exactly match canonical candidate facts. Structural
  safety, code compliance and daylight performance claims are rejected.
- Corrections are candidate-only typed operations. No model-authored JavaScript, project JSON or
  unrestricted geometry mutation is accepted. Required rooms and explicit brief constraints are
  preserved, and the Phase 3 hard validator remains authoritative.
- The loop keeps the previous best candidate unless a correction is hard-valid and strictly improves
  the Phase 4 weighted score. Regressions are recorded as rejected history.
- Provider credentials stay in the server-side session. The route requires an acknowledged vision
  disclosure, bounds PNG dimensions/bytes and output tokens, and checks the configured request
  budget. The workspace checks the candidate against the live revision before and after inspection;
  final apply still goes through the revision-checked transaction.
- Preference-only correction operations are not allowed: changing a candidate's preferred room area
  could increase its score without changing geometry. Correction operations must regenerate through
  the solver or change a supported opening, then pass hard validation and scoring.
- Heuristic scores are not presented as real-world architectural quality.

## Validation evidence

Environment: Windows 11, Node 26.13.1, npm 11.20.0, Chromium via Playwright.

| Check | Command | Result |
|---|---|---|
| Type/Svelte check | `npm.cmd run check` | 0 errors, 0 warnings |
| Production build | `NODE_ENV=production npm.cmd run build` | Passed |
| Full unit suite | `npm.cmd test` | 226 files, 2,159 tests passed |
| Focused Phase 5 suites | `npm.cmd test -- tests/visual-critique.test.ts tests/correction-engine.test.ts tests/self-correction.test.ts tests/candidate-image.test.ts tests/ai-vision.test.ts` | 37/37 passed |
| Benchmark | `npm.cmd test -- tests/visual-correction-benchmark.test.ts --disableConsoleIntercept --reporter=verbose` | 1/1 passed |
| Visual review browser flow | `npm.cmd run test:browser -- tests/browser/spaceforge-visual-review.spec.ts --project=chromium` | 1/1 passed |
| Generation regression flow | `npm.cmd run test:browser -- tests/browser/spaceforge-generation.spec.ts --project=chromium` | 1/1 passed |

The Phase 4 baseline was 2,121 tests. Phase 5 and its follow-up safety regressions bring the suite to
2,159 tests. The pre-existing SvelteKit `config.alias` deprecation and `tsconfig` path notices are
unchanged and non-failing.

## Benchmark results

`evaluation/visual-correction-benchmark-v1.json` (3 envelopes × 3 inventories, seed base 5100,
1200 ms solver timeout, two correction iterations), one run on the environment above:

| Stage | Feasible briefs | Mean weighted score | Accepted | Rejected | Provider API calls |
|---|---:|---:|---:|---:|---:|
| Phase 4 optimized candidate | 8/9 | 78.79/100 | 0 | 0 | 0 |
| Phase 5 reviewed (read-only critique) | 8/9 | 78.79/100 | 0 | 0 | 0 |
| Phase 5 corrected (2-iteration loop) | 8/9 | 78.79/100 | 0 | 8 | 0 |

Mean runtime was 984.12 ms per brief for the whole pipeline. The benchmark uses the deterministic
local critique, not a paid vision model, so it measures the safety of the loop and the solver path,
not AI design ability. Every proposed correction was rejected because none strictly improved the
weighted score. That is a negative result and is reported as such.

## Actual AI verification status

No live vision call was made. This environment had no provider credentials and no authorized spending
budget. The vision detection, request construction, response parsing, critique validation, correction
engine, regression rejection and offline fallback are covered by deterministic unit tests with mock
provider responses. Live provider vision support remains **unverified** and must be checked before
claiming multimodal inspection works end to end.

## UI evidence and local URL

- Development URL: `http://127.0.0.1:5173` (`npm.cmd run dev`).
- Screenshot: `docs/screenshots/phase5-visual-review-1366x768.png`, captured by the Chromium test at
  1366×768.

The browser test opens a generated candidate, selects Visual review, attempts inspection without a
provider, confirms the actual rendered preview is visible, runs deterministic inspection, asserts
that no multimodal AI badge is shown, and discards the review. An initial run exposed a
`structuredClone` failure on Svelte `$state` proxies; the UI now snapshots state before clone or
transaction boundaries, and the final browser run passed.

## Known limitations

- Candidate capture is 2D SVG/PNG only. The native 3D renderer is not used to produce an isolated
  candidate scene yet.
- Vision support detection depends on provider capability metadata; unknown metadata fails closed and
  may block a model that is actually vision-capable.
- No live provider validation, so real model critique quality, latency and cost are unknown.
- Correction operations are a bounded subset (strategy, entrance side, room order, soft objectives,
  and validated opening position); room-specific dimension targets are not yet supported by the
  solver contract.
- The deterministic benchmark found no accepted correction. It is a single-run synthetic fixture, not
  a human aesthetic study.
- Heuristic scores measure configured proxies only; they do not establish code compliance, structural
  safety or daylight performance.
- Live provider vision remains pending; no credentials or spending budget were available for an API
  smoke test.

## Publication and deployment

The repository is configured for Firebase project `openplan3d`, with public host
`https://app.openplan3d.com`; a `main` merge may trigger Firebase App Hosting. After PR #10 and the
post-merge CI completed, the public host returned HTTP 200 with title `open3dFloorplan` and no
SpaceForge marker. It still serves the pre-SpaceForge OpenPlan3D page, so the Phase 5 rollout is not
verified. No Firebase CLI or cloud credentials were available to inspect the backend's linked
repository/branch or rollout revision. Do not claim a successful deployment unless a later live
response reflects the merged source.

## Phase 6 readiness

The candidate-only boundary, validated critique contract, typed correction path and bounded loop are
in place and tested. Before Phase 6: verify a live vision provider, consider an isolated 3D candidate
capture, and extend correction operations only behind the same validator and hard acceptance gate.
