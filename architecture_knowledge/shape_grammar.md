# SpaceForge — Shape Grammar

Compose plans from rectangles. This file is design reasoning for choosing
an envelope and subdivision — it never licenses unsupported geometry.

## 0. Support boundary — read before composing

- Deterministic generator: **one rectangular envelope**, axis-aligned
  **rectangular rooms in row partitions**. This is the default target.
- Native editor: polygons are drawable, but that is not generator output.
- Only when the explicit target supports polygons may a footprint below
  be emitted as multi-rectangle wings. Otherwise translate the intent
  into the single-rectangle envelope (Section 6) and say you did.
- Never emit a courtyard hole, wing, or notch the target cannot build.

## 1. Core rule: compose from rectangles

- Every room is a rectangle sized by its own programme (metres here):
  bedroom 3.0 × 3.5–4.5 m; living about 4 × 5 m; kitchen 3 × 3.5 m+;
  bath 1.8 × 2.2 m+; corridor 1.0–1.2 m wide.
- Every wing is a rectangle. Wings join along a shared wall segment or
  through a circulation rectangle — never at a point, never overlapping.
- The whole plan is a set of edge-connected rectangles with no gaps,
  overlaps, or orphan fragments inside the envelope.

## 2. Forbidden strategy: equal strips

- **Never** subdivide the envelope into equal-width parallel strips
  across its full length/width, and never copy a room cell along a row.
- **Never** produce 100 m (or otherwise absurd multi-room-length) strips,
  and prefer no occupied room over about **12 m** in a dimension (15 m is the hard ceiling).
- Equal strips fail because they ignore programme: a bath, a bedroom,
  and a living room are not the same size and must not be drawn so.
- Divide by room sizes: compute each room's required rectangle first,
  then partition the envelope so those rectangles fit. Residuals go to
  circulation, store, or the room that can use extra area.

## 3. Compact rectangle — the default, and often the best

- Start from a compact rectangle sized to the summed room programme
  plus circulation. A rectangular house can be excellent: efficient
  walls, simple roof in intent, easy subdivision, no leftover slivers.
- Choose envelope aspect ratio from the programme (e.g. wider for a
  multi-bedroom row layout, nearer square for a compact core), not
  from a fixed template.
- Subdivide in row partitions with **unequal rows**: row depths and
  room widths follow the rooms in that row.
- Vary room sizes per function along every row. Alignment of partitions
  is allowed where room sizes genuinely coincide; do not align by force.
- Stagger internal partitions between rows so doors and wet cores line
  up sensibly without forcing identical cells.

## 4. L / T / U / courtyard grammar (concept-level forms)

Use these only as composition ideas, or as geometry when the target
explicitly supports polygons:

- **L-form:** two rectangular wings at a right angle sharing a corner
  block that contains entry/circulation. Use when the site intent or a
  daylight goal needs two orientations. The corner block must hold the
  connecting circulation; wings must not touch only at a point.
- **T-form:** a main rectangular bar plus one perpendicular wing meeting
  it at a shared wall segment, joined by a circulation node at the
  junction. Use to separate a private wing from a public bar.
- **U-form:** three wings around a court on three sides; the fourth side
  is entry/circulation. The court is open void, rooms face it — valuable
  for light/ventilation intent, but only emit it if the target supports
  a genuine courtyard void.
- **Courtyard form:** rooms arranged around a central open rectangle;
  circulation rings or links the court. Same support condition as U:
  never fake a void inside a single-rectangle generator envelope.
- In all four: vary wing widths and lengths by the rooms they contain.
  Mirrored equal wings are a design smell, not a virtue.

## 5. Staggered and asymmetric footprints

- Offset one wing relative to another along its long axis, or step the
  envelope in/out by one room depth, to gain corner rooms with two
  exterior walls (better daylight/ventilation) and to reject dead
  leftover corners.
- Asymmetry must come from programme: a larger living wing, a shorter
  bedroom wing, a service core pulled to one side. Random jogs that
  create slivers under about 1.0 m are defects, not character.
- Ensure every jog still leaves rectangular rooms; if a step cannot be
  resolved into rectangles, remove the step.

## 6. Translating winged intent into the generator rectangle

- Keep the zoning and adjacency intent; drop the polygon.
- L/U intent becomes: single rectangle, social zone to one side/short
  end, private zone buffered by circulation, service core grouped.
- Courtyard intent becomes: rooms on exterior walls of the rectangle
  with a central circulation spine — and a written note that a true
  courtyard void is unsupported by the generator.
- State the translation in one line whenever it happens. Silent shape
  substitution misleads the user.

## 7. Narrow-plot strategy

- When the assumed envelope is narrow relative to its length: run a
  linear circulation spine (1.0–1.2 m) along one side or the centre.
- Place rooms alternately along the spine at programme-sized depths;
  front rooms get street-side exterior walls, rear rooms get the far
  exterior wall, so every habitable room still has a window wall.
- Stack wet rooms (kitchen/bath/utility) in one segment of the spine to
  group services; keep bedrooms at the quieter end.
- End rooms can ventilate from the far short wall — use it.
- Narrow does not mean equal strips: widths along the spine follow each
  room's frontage requirement, and end rooms may span full width.

## 8. Connection rules — no exceptions

- All wings and zones connect through circulation (foyer, corridor,
  lobby, or a connecting room the programme allows). Disconnected
  components are forbidden.
- No room is reachable only through a bedroom or a bath.
- A wing joined only at a corner point is disconnected for practical
  purposes. Require a shared wall segment containing a real door.
- Entry must reach every zone without backtracking through bedrooms.

## 9. Self-check

- [ ] Composed only of programme-sized rectangles; nothing equal-strip.
- [ ] No occupied room over about 12 m preferred (15 m hard ceiling); no unnamed sliver under 1.0 m.
- [ ] Target respected: generator ⇒ one rectangle; no phantom courtyard.
- [ ] Winged intent translated and disclosed if target is the generator.
- [ ] Every wing connected via circulation; entry reaches all zones.
- [ ] Every habitable room retains an exterior wall for a window.
- [ ] Residual area assigned to a named room, circulation, or store.
