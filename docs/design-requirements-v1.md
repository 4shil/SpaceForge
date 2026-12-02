# SpaceForge design requirements, version 1

`src/lib/models/designRequirements.ts` defines the optional `Project.designRequirements` metadata
used by the Phase 1 creation wizard. Phase 2 preserves that established shape and adds an optional
nested `aiUnderstanding` value validated by `src/lib/models/architecturalRequirements.ts`. This
keeps existing projects and the wizard compatible while allowing provenance-rich AI understanding.

The Phase 1 brief contains the original prompt, building type, single-floor scope, plot dimensions
and unit, bedroom and bathroom counts, kitchen preference, extra rooms, orientation, lighting,
privacy, accessibility, style, furniture, and room size preferences. The Phase 2 AI understanding
adds room inventory, dimensions, adjacency, entrance, ventilation, hard and soft constraints,
assumptions, and unresolved items. Requirement values distinguish `user`, `inferred`, `default`, and
`unknown` sources. Unknowns remain explicit; inferred preferences are not silently promoted to hard
constraints. Unsupported multi-floor requests are surfaced for clarification.

The server validates structured provider output and applies accepted metadata updates through the
project store so they form one undoable change. Geometry questions use current read-only project
tools; the requirements brief is never treated as a source of measured geometry. The assistant does
not create or modify floor-plan geometry in Phase 2.

Reference images are resized/re-encoded for compatible providers, are sent only after the user
attaches them, and are not persisted in the project brief or conversation history. They may suggest
style or arrangement but do not establish exact dimensions.

`designRequirements` remains an optional web-project extension, retained in local project JSON and
`web.json`. It is not part of the iPhone `PlanDocument` or RoomPlan interchange payload. Project
package version 1 is unchanged.
