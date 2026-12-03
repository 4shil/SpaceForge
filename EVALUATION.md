# Evaluation plan

## Prompt set

Create a versioned benchmark of 50–100 synthetic prompts spanning simple residential layouts,
large room lists, conflicting preferences, infeasible plot/minimum-size combinations, edits to an
existing project, and furniture placement. Record prompt, expected requirements, plot, units,
reference project fixture where applicable, expected clarification or infeasibility, and scoring
rules. Keep fixtures synthetic and publish no personal scans.

## Systems to compare

1. Direct LLM geometry generation.
2. LLM requirements plus constraint-based layout generation.
3. The same constrained generator with bounded multimodal visual feedback.

Use identical prompts, project fixtures, provider/model version, solver settings and resource
budgets where applicable. Fix random seeds when supported. Run repeated trials for stochastic
systems; store raw outputs, validation reports, latency, token usage and pricing snapshot. Do not
claim a comparison without completed runs.

## Measures

Requirement satisfaction (human rubric and structured checklist), valid-layout rate, room overlap
violations, boundary violations, connectivity, space utilization, end-to-end latency, input/output
tokens, API cost and visual-correction success rate. Report the denominator, missing data, failure
cases and distributions, not just a mean. Separate hard-constraint validity from aesthetic
preference scores.

## Reproducibility

Version prompts and fixtures; record app commit, provider/model identifier, date, request parameters,
solver version, scaling precision, temperature/seed, iteration/tool limits and usage pricing source.
Provide a script that runs the fixture set, stores redacted JSON results, performs deterministic
geometry scoring and emits a summary. Manually review a blinded sample for subjective criteria.
Never send paid requests in Phase 0. Benchmark results are unknown until actually measured.

## Phase 2 requirements-understanding fixture

`evaluation/requirements-prompts-v1.json` contains 24 versioned synthetic prompts for an initial
requirements benchmark. It covers simple homes, complex room lists, unit ambiguity, conflicts,
unsupported multi-floor requests, requirement updates, existing-geometry questions, connectivity,
privacy and reference-image interpretation. Prompts that reference future geometry/image fixtures
must be marked not runnable until those fixtures exist. The JSON is a test set, not an evaluation
result.

For deterministic runs, record each prompt ID, validator outcome, extracted room counts, plot/unit
values, constraints and clarification expectation. For fixture-based questions, compare answers to
independently computed area/connectivity from the fixture. Preserve traces after redacting user
credentials and image bytes. Measure latency and provider-reported or estimated tokens per request.
Keep deterministic schema/geometry tests separate from live provider evaluations. No accuracy,
latency, token or cost score has been measured for Phase 2.

## Phase 3 deterministic geometry fixtures

`tests/layout-generation.test.ts` and `tests/browser/spaceforge-generation.spec.ts` cover a
12 x 10 m one-bedroom brief, a 15 x 12 m three-bedroom brief, undersized and missing-dimension
infeasibility, required-room preservation, candidate validation, native room-loop conversion,
discard, acceptance, stale revisions and one-step undo/redo. These are correctness tests, not a
benchmark or an aesthetic evaluation. Solver timeout, explored layout count and seed are included in
candidate diagnostics. No benchmark score or construction validity claim is inferred from fixtures.

## Phase 4 layout analysis benchmark

`evaluation/layout-optimization-benchmark-v1.json` defines five rectangular envelopes crossed with
six room inventories (30 synthetic single-floor briefs). `tests/layout-optimization-benchmark.test.ts`
runs each using seed base 4100 plus its stable case index and a 1200 ms solver timeout, pairing the
`first-feasible` baseline and `best-feasible` Phase 4 policy on each brief. It records feasibility,
hard-valid candidate count, weighted score, measured search time, explored layouts and distinct
candidate count. Run with:

```sh
npm test -- tests/layout-optimization-benchmark.test.ts --disableConsoleIntercept --reporter=verbose
```

Windows 11, Node 26.13.1, npm 11.20.0, fixed fixture/seeds, one run per variant:

| Variant | Feasible briefs | Valid candidates | Mean weighted score | Mean search time / brief | Mean explored partitions | Mean candidates / brief |
|---|---:|---:|---:|---:|---:|---:|
| Phase 3 first-feasible-per-strategy search | 24/30 | 70 | 58.00/100 | 383.21 ms | 23.0 | 2.33 |
| Phase 4 best-scoring-feasible-per-strategy search | 24/30 | 70 | 59.76/100 | 761.85 ms | 48.5 | 2.33 |

This is a single-run comparison on the same fixture and environment. It shows +1.76 mean score points
with about 2x search time, with no change in feasibility or candidate count. It is not a statistical
claim; runtime varies by machine and there was no human aesthetic evaluation. The 6 infeasible cases
remain in the denominator. No legal/code assessment was performed.

## Phase 5 visual-correction benchmark

`evaluation/visual-correction-benchmark-v1.json` defines three envelopes × three room inventories
(9 synthetic briefs), seed base 5100, a 1200 ms solver timeout and two correction iterations.
`tests/visual-correction-benchmark.test.ts` measures the Phase 4 optimized candidate, a read-only
reviewed stage, and the bounded self-correction result. The inspection used here is the
deterministic local critique, not a paid vision model, so provider API usage is zero and this is not
an AI-quality evaluation. Run with:

```sh
npm test -- tests/visual-correction-benchmark.test.ts --disableConsoleIntercept --reporter=verbose
```

Windows 11, Node 26.13.1, npm 11.20.0, fixed fixture/seeds, one run:

| Stage | Feasible briefs | Mean weighted score | Accepted corrections | Rejected corrections | Provider API calls |
|---|---:|---:|---:|---:|---:|
| Phase 4 optimized candidate | 8/9 | 78.79/100 | 0 | 0 | 0 |
| Phase 5 reviewed (read-only critique) | 8/9 | 78.79/100 | 0 | 0 | 0 |
| Phase 5 corrected (2-iteration loop) | 8/9 | 78.79/100 | 0 | 8 | 0 |

Mean runtime was 984.12 ms per brief for the whole measured pipeline (generation, review and up to
two correction iterations). The loop rejected every proposed correction on this fixture because the
deterministic critique's typed overrides did not strictly improve the weighted score. This is an
honest negative result, not evidence that visual correction cannot help. No human aesthetic rating
was performed and heuristic scores do not establish real-world architectural quality.
