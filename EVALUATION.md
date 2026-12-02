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
