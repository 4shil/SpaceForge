# Quality Control — Runtime Prompt Knowledge

Use these rules when generating, extracting, or repairing any floor plan.
They mirror the thresholds enforced by `src/lib/models/layoutQuality.ts`
so output is valid before it reaches a validator. They are plausibility
heuristics for a single-floor residential concept — not building-code
compliance, not structural or fire review, and not a certified plan.

## Contract

- Canonical units are integer centimetres, x right, y down. All sizes in
  this file are cm unless marked m2. Never emit metres as if they were cm.
- Each room is an axis-aligned, centreline-bounded `rect{x,y,width,depth}`
  with `clear{width,depth,areaM2}` inside it. Rect width/depth are the
  room size; clear sizes subtract half wall thickness at each side.
- Roles are only: bedroom, bathroom, kitchen, living, dining, additional,
  circulation. Use ordinary occupied roles for rooms people live in.
- Walls and openings must use supported kinds only (door, window) on real
  walls. Never invent entity, room, fixture, or opening types. If a
  fixture type is unsupported, reserve its space in the layout reasoning
  but do not emit an unsupported entity.

## Numbers — finite, positive, plausible

- Every emitted number must be a finite JSON number: no NaN, Infinity,
  null, strings, or missing fields. If a value is unknown, derive a
  plausible finite one — never leave a hole for the validator to reject.
- Width and depth must be > 0; x and y must be finite. A zero, negative,
  or non-finite side is a degenerate room and always an error.
- Keep numbers integral centimetres. Clear area must agree with clear
  width × depth ÷ 10,000 — do not copy an area from a different size.
- Sanity-check orders of magnitude before output: a bedroom side near
  9,984 cm (~99.8 m) or an envelope near 60 m is a unit error, not a
  design. Convert metres to cm (×100) exactly once, at emission.

## Size caps (defaults — the validator may be configured tighter)

| Check | Default limit | Applies to | Finding if exceeded |
|---|---|---|---|
| Any room side | 1500 cm (15 m) | Occupied rooms | `ROOM_TOO_LARGE` (error) |
| Clear area | 60 m2 | Occupied rooms | `ROOM_TOO_LARGE` (error) |
| Envelope width or depth | 6000 cm (60 m) | Whole building | `ENVELOPE_TOO_LARGE` (error) |

- One room must never swallow the programme. If a function needs more
  area, add a named room; do not stretch one rectangle to house-scale.
- Shrinking a room below its brief minimum is not a fix either: satisfy
  minimums and caps together, or report the brief as infeasible.

## Proportion — aspect ratios and strip rooms

- Occupied room aspect = longer side ÷ shorter side.
- Aspect > 4 **and** longer side > 800 cm is an error (`STRIP_ROOM`):
  a very long, very narrow room that cannot furnish its ends properly.
- Aspect > 3 (below the error line) is a warning (`ASPECT_RATIO`):
  still re-plan if you can; prefer roughly ≤ 2:1 for living/sleeping.
- Fix a strip by widening the short side, shortening the long side,
  splitting the function into two rooms, or rotating the long axis —
  never by relabelling it (see circulation below).

## Strip partitions (whole-plan pattern)

A plan is a strip partition (`STRIP_PARTITION`, error) when either holds:

- ≥ 3 occupied rooms are stacked bands, each wider than 90% of the
  envelope width, aligned at the same left edge; or
- ≥ 3 occupied rooms have widths within 2% of each other and each has
  aspect > 3.

Circulation rooms do not count toward either pattern. To break a strip
partition: use two-dimensional planning — split some bands into side-by-
side rooms, vary widths deliberately, or rotate part of the plan so
rooms differ in both dimensions. A row of identical full-width bands is
the failure this rule exists to catch, even if each band alone passes.

## Overlap, containment, duplicates

- Room rectangles must not overlap: pairwise axis-aligned overlap wider
  and deeper than 1 cm in both axes is an error (`ROOM_OVERLAP`).
  Sharing an edge (a common wall) is correct and expected — touching
  at an edge or a corner is not overlap.
- Every room must lie inside the building envelope when it is known
  (`ROOM_OUTSIDE_ENVELOPE`, error). Plan the partition to fill the
  envelope exactly: no gaps, no spills, no orphan slivers.
- No two rooms may share the same rectangle (`DUPLICATE_ROOM_RECT`) or
  the same room id (`DUPLICATE_ROOM_ID`). Duplicates usually mean a
  layer was emitted twice — remove one copy, do not offset it blindly.

## Connectivity via doors (design rule — checked elsewhere)

- Geometric adjacency is not connectivity. A room that only touches
  others along walls, with no door, is sealed and unusable.
- Every occupied room must be reachable from the entrance through door
  openings — directly, or via circulation/other rooms — along a path a
  person could actually walk. Test the path room by room before output.
- Doors belong on walls shared with the rooms they connect, at supported
  widths and positions, clear of fixtures and swings. A door into a
  neighbour's fixture zone, or onto a non-existent wall, is not a fix.
- Circulation must connect: entry → living/public rooms, and onward to
  bedrooms and bathrooms, without passing through a bedroom to reach
  another bedroom. Bathrooms get privacy-respecting doors.
- Note: `layoutQuality.ts` does not check connectivity — generation and
  candidate validation elsewhere own walls/openings. Absence of quality
  findings never proves a plan is reachable; check doors yourself.

## Circulation — exemptions and their limits

- Circulation rooms (role `circulation`) are exempt from the room-side
  cap, the area cap, and aspect errors. They only warn (`ASPECT_RATIO`)
  when aspect exceeds 8:1 — a 120 × 900 cm corridor is fine, 120 × 1100
  cm is worth a second look.
- Exempt does not mean unchecked: circulation still needs finite
  positive dimensions, no overlaps, containment in the envelope, and
  the 6000 cm envelope cap still applies to the whole building.
- Never label an occupied room as circulation to evade a cap. If it is
  lived in, furnished, or called a bedroom/kitchen/etc., the occupied
  limits apply. Corridors serve rooms; they are not rooms.

## Repair order when a check fails

1. Fix invalid numbers first (finite, > 0, integral cm, area consistent).
2. Fix the envelope: shrink/split until width and depth are ≤ 6000 cm.
3. Fix geometry: remove overlaps, duplicates, and outside-envelope rooms.
4. Fix size: split or shrink rooms over the side/area caps.
5. Fix proportion: remove strip rooms and strip partitions.
6. Re-check connectivity: every room reachable by a door path.
Re-run all checks after each fix — one repair often creates another fault.

## Before output — checklist

- [ ] All numbers finite integers in cm; widths/depths > 0; areas agree.
- [ ] Envelope width and depth ≤ 6000 cm; every room inside it.
- [ ] No occupied room side > 1500 cm; no occupied clear area > 60 m2.
- [ ] No occupied aspect > 4 with longer side > 800 cm; none > 3 unnoticed.
- [ ] No strip partition: no ≥ 3 stacked full-width or equal-width bands.
- [ ] No pairwise room overlap > 1 cm; no duplicate rects or ids.
- [ ] Every occupied room reachable from the entrance through real doors.
- [ ] Only supported roles, walls, openings, and entities emitted.
- [ ] Circulation used only for genuine circulation, aspect ≤ 8:1.

## Limits of this check

Passing these thresholds means the plan is dimensionally plausible —
nothing more. It says nothing about setbacks, structure, fire safety,
accessibility, plumbing, ventilation, daylight, energy, or local code,
and minimum room sizes are enforced separately by candidate validation.
Treat every generated or extracted plan as a concept for review, never
as a compliant or certified design.
