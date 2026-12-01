# SpaceForge product requirements

## Purpose

SpaceForge adds natural-language architectural design to OpenPlan3D while keeping plans editable
in its native 2D/3D editor. The AI interprets requirements and proposes validated geometry; it does
not return a floor-plan picture or write arbitrary coordinates straight to the canvas.

## Initial users and scope

The initial release targets people exploring a conceptual, single-floor residential layout. Users
can describe a new home, attach a reference image, request a change to an existing project, inspect
the proposal, and accept or reject it. The established editor remains the source of truth for
geometry, rendering, saving and exports.

## Required product behavior

- Capture building type, plot dimensions and units, room inventory, size ranges, adjacency, entry,
  orientation, privacy, daylight, accessibility, furniture, style and hard/soft constraints.
- Record each value as user-provided, assumed, or missing. Ask for essential missing facts before
  generation; disclose assumptions in the proposal.
- Generate a candidate layout using deterministic geometry and constraint validation, then show it
  in native 2D and optionally 3D previews.
- Explain validation findings, support alternatives, and require user acceptance before applying
  edits. Applying an accepted change is one undoable action; rejection leaves the project intact.
- Provide conversational follow-up edits, usage visibility and provider/model settings in later
  phases. Keep API credentials server-side.

## Quality and safety requirements

Plans must use native editable objects, stable identifiers and project units. Hard geometry checks
must be deterministic and precede visual review. The correction loop is bounded to two or three
rounds by default. Design knowledge is labeled as heuristic; local legal requirements need a
separately maintained jurisdiction source. The product must describe generated work as conceptual,
not construction-certified.

## Out of scope for v1

Custom model training, multi-floor generation, structural engineering, photorealistic rendering,
crowd simulation, multiplayer, enterprise authentication, construction certification, vector
databases and complex multi-agent orchestration.

## Acceptance direction

The initial release should demonstrate a representative prompt benchmark, repeatable valid native
projects, no API keys in client bundles, candidate acceptance/rejection, one-step undo, and successful
round-trip project saving. Evaluation procedures are in `EVALUATION.md`; no scores are asserted in
this Phase 0 document.
