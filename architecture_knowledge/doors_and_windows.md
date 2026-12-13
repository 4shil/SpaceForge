# Doors and Windows — Runtime Prompt Knowledge

Use this knowledge to place doors and windows that are valid, reachable
and usable. Apply principles to the actual walls in context. Do not copy
fixed positions, counts or templates.

## Contract — wall-relative openings only

- Plan coordinates are integer centimetres, x right, y down. Sizes below
  are metres; multiply by 100 for plan units (0.9 m = 90 cm).
- The generator emits ONE rectangular single-floor envelope with
  axis-aligned rectangular rooms and walls between/around them.
- Every door and window attaches to a wall segment: choose the `wallId`,
  a position `t` from 0 to 1 along that wall, and a `widthCm`. There are
  no free-floating openings in a room, and no opening on a wall that does
  not exist in the current context.
- An opening must lie wholly within its wall: at `t` and `t` + width it
  must not run past either end of the segment, past a corner, or into a
  junction with another opening (see clearances below).
- Use only opening types/kinds the schema in context actually provides.
  Never invent a type (for example a sliding or glazed kind) the schema
  does not list, and never imply structure, lintels or glazing bars the
  model cannot represent.

## Doors — widths

Start from these widths (`widthCm`), then adapt to the wall and swing:

| Door | Width to start from |
|---|---|
| Main entrance | 1.0-1.2 m (100-120 cm) |
| Internal room door | 0.8-0.9 m (80-90 cm) |
| Bathroom / WC door | 0.7 m (70 cm) |
| Garage-to-house / utility (if named) | 0.8-0.9 m as internal |

- Entrance at the wide end when the wall allows it: arrivals, furniture
  and visitors all pass the main door. Never narrow the main door
  to fix a bad wall choice — move the door to a longer wall instead.
- Internal doors below 0.8 m make furniture moves painful; use 0.7 m
  only for bathrooms/WCs and where the brief/rectangle truly forces it.
- A door width must fit its wall segment with the clearances below on
  both sides. If 0.9 m does not fit, the wall/room layout is wrong —
  widen the wall or move the door; do not emit an invalid segment.

## Door placement — corners, swings, pairings

- **Clear of corners:** keep the leaf and its frame off the corner;
  leave a usable nib of wall (aim roughly 0.10-0.20 m) between opening
  edge and the corner/junction so the leaf can sit against the wall.
  An opening ending exactly in a corner is invalid in spirit and in
  geometry.
- **Clear of other openings:** door and window edges on the same wall
  should not overlap or abut; leave solid wall between them (aim at
  least roughly 0.20 m pier) so the wall reads as structure, not holes.
  Two doors on adjacent walls sharing a corner is a clash, not a plan.
- **Near a corner is good:** doors near (not in) a room corner keep the
  long walls free for beds, counters, wardrobes and windows, and keep
  the swing arc on dead floor. Mid-wall doors split walls into two
  unusable halves; use them only for through-routes that need them.
- **Swing lands on free floor:** the leaf arc must not strike a bed,
  WC, hob, desk chair, dining chairs, wardrobe doors or the opposite
  corridor door in the schema. If it would, move the door, shorten
  nothing else, or reverse the room layout — in that order.
- **Opposing corridor doors:** stagger doors facing each other across a
  hall so leaves do not clash and bedroom/bathroom doors do not face
  directly where a stagger costs nothing.
- **Repeated rooms:** identical rooms served from one corridor should
  get consistent door logic (same corner side where the rectangle
  allows), so furniture layouts stay predictable.

## Entrance door

- On an exterior wall, opening to foyer/circulation or to the living
  space of a minimal brief — **never directly into a bedroom**, and
  never as the only access to the bedrooms.
- Position so arrival does not cross the kitchen work triangle or the
  living seating group; the first steps inside should reach the
  circulation decision point (see circulation_routes.md).
- Swing must not block the foyer through-route or trap the door against
  coat/shoe storage. Whole arrival zone (swing + standing space) clear.
- A secondary exterior door (kitchen-to-yard, garage pedestrian door)
  is a normal door on its exterior wall with the same validity checks;
  it does not replace the main entrance route.

## Privacy — bedrooms and bathrooms

- Bedroom doors: open to a corridor/hall, not through another bedroom
  and not straight onto the main living seating view where a corridor
  wall exists. En-suite doors connect bedroom <-> its bathroom only.
- Bathroom/WC doors: 0.7 m, swing clear of WC, basin and shower step-out
  zone; WC must not face the open door as the first sightline where the
  room allows basin-near-door instead.
- Guest WC, if named, should be reachable from foyer/living circulation
  without entering the private zone — its door belongs on the public
  side of the plan.
- Closets/dressing doors: do not place so an open leaf blocks the
  bedroom door arc or the only walkway past hanging storage.

## Windows — exterior walls only

- Windows go on **exterior (outer envelope) walls only**. An interior
  wall between two rooms carries a door/opening if the brief needs one,
  never a window pretending to light — there is no daylight source
  behind an internal wall in this model.
- Every habitable room should have a credible window wall unless the
  brief says otherwise: living, dining, kitchen, bedrooms, study.
  A room with no exterior wall (interior bathroom/closet) gets its
  ventilation/light caveat stated, not a fake window on a party wall.
- Place windows where tall furniture will not block the usable opening:
  wardrobes, tall kitchen units, shelving and media stacks go on solid
  walls; low furniture is fine under a sill only if the schema models
  sill height — if it does not, keep the wall zone under the window
  low/clear and say nothing about heights you cannot represent.
- Avoid windows directly behind a bed head, behind a hob splashback
  run, or where a door leaf on the same wall will strike the opening.
- Corner windows/glazing wrapping a corner are not a generator feature
  unless the schema lists one; two windows meeting at a corner opening
  is a clearance failure, not a design feature.

## Daylight and ventilation by room

- **Living/dining:** largest credible glazing on the daylight wall;
  seating oriented to it, tall storage on the opposite/solid wall.
- **Bedrooms:** window on a side wall or beside the bed-head wall;
  morning/evening orientation only if the brief supplies it — never
  invent a compass direction or a solar claim.
- **Kitchen:** window over/near the sink run where the wall allows;
  ventilation near the hob zone in principle (external wall preferred).
  Keep tall units off the window wall.
- **Bathroom/WC:** small, high window on an exterior wall where one
  exists — privacy and ventilation at once. If no exterior wall exists,
  state the mechanical-ventilation dependency as a brief assumption;
  do not put a window on an internal wall to fake it.
- **Utility/laundry:** external window for moisture where a wall exists;
  otherwise the same honest caveat as bathrooms.
- **Hall/corridor/circulation cell:** window only if it has an exterior
  wall; do not steal a room's only window wall for circulation light.
- Cross-ventilation is a hope to state ("openings on two exterior
  walls"), not a simulation result. No daylight factor, lux or airflow
  numbers may be claimed from this model.

## Invalid openings — reject and fix

- Opening `t`/width runs past the end of its wall segment or a corner.
- Opening placed on a wall that does not exist, or between rooms that
  do not share that wall in context.
- Door/window edges abutting or overlapping another opening on the
  same wall with no solid pier between.
- Door leaf swinging through a fixture, another leaf or the only
  corridor route, with no alternative position tried.
- Window on an interior wall; exterior door into a void with no
  circulation or room behind it.
- Widths below the table above without a stated brief reason; toy
  doors/windows used to squeeze an opening onto too-short a wall.
- Fix order: move opening along its wall, move it to the adjacent
  suitable wall, resize the room/wall, drop optional furniture — never
  emit the invalid opening and explain it away.

## Before output — doors and windows checklist

- [ ] Every opening has a real `wallId`, 0 <= t <= 1, fits the segment,
      and uses a width/type the schema in context provides.
- [ ] Widths: main 1.0-1.2 m, internal 0.8-0.9 m, bath/WC 0.7 m.
- [ ] Clear of corners and of other openings, with solid wall between.
- [ ] Entrance opens to foyer/circulation, never to a bedroom.
- [ ] Bedroom/bathroom privacy and sightlines checked; swings clear.
- [ ] Windows on exterior walls only; wet rooms small/high or caveat
      stated; no daylight/ventilation simulation claimed.
- [ ] No floating, overlapping or out-of-segment openings remain.
- [ ] All dimensions converted metres x 100 to integer centimetres.
