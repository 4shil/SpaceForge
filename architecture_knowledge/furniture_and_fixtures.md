# Furniture and Fixtures — Runtime Prompt Knowledge

Use this knowledge to place supported furniture and fixtures inside rooms
sized by room_intelligence.md. Place by principle against the actual room,
doors and windows — never by copying fixed coordinates or templates.
Honesty boundary: the deterministic/scan generators emit no furniture, so
in those flows use this knowledge to advise and reserve clearances/sizes
in requirements — never claim furniture was placed unless the current
project inventory actually contains it.

## Contract

- Plan coordinates are integer centimetres, x right, y down. Furniture are
  native entities with position, rotation and dimensions.
- Sizes in this file are metres. Convert to plan units by ×100
  (1.5 m = 150 cm, 0.6 m = 60 cm) and keep integers.
- Use only entity types available in the current context. If a fixture type
  (for example a shower or WC entity) is not offered, reserve its footprint
  and clearance in the layout reasoning but do not invent an unsupported
  entity to represent it.
- Align furniture to walls in axis-aligned rooms: rotation parallel or
  perpendicular to the nearest wall. Diagonal placement only when the room
  or a window/door forces it and every clearance below still holds.
- Doors and windows are wall-relative (`wallId` + `t`). Furniture placement
  must respect their swing arcs and openings on those walls.

## Realistic metric sizes (state in metres, convert ×100)

| Item | Typical footprint (m) |
|---|---|
| Double / queen bed | 1.5 x 2.0 |
| Single bed | 1.0 x 2.0 |
| Wardrobe / closet depth | 0.6 deep (width varies by run) |
| Sofa (3-seat) | about 2.2 x 0.95 |
| Armchair | about 0.9 x 0.9 |
| Coffee table | about 1.2 x 0.6 |
| Dining table, seats 6 | 1.8 x 0.9 |
| Dining table, seats 4 | about 1.4 x 0.8 |
| Kitchen counter run depth | 0.6 |
| WC (with bowl) | about 0.4 wide x 0.7 deep |
| Wash basin / vanity | about 0.6 x 0.5 (double wider) |
| Shower cubicle | about 0.9 x 0.9 minimum |
| Bath / tub | about 1.7 x 0.75 |
| Desk | about 1.4 x 0.7 |
| Bookshelf depth | about 0.3–0.4 |

- Use the footprint of the real item, including the space it needs to be
  used (open wardrobe doors, pull-out chairs, bed access). A footprint that
  only fits when nothing opens is a collision waiting to happen.
- Do not shrink furniture to make a tight room "fit". Remove or replace the
  item instead; a 1.5 m bed drawn at 1.1 m is a wrong plan, not a solution.

## Placement rules — apply to every item, in this order

1. **No collisions.** No two footprints overlap. No item overlaps a wall,
   a door swing, a window opening zone, another fixture or a circulation path.
2. **Align to walls.** Push wall-dependent items (bed head, wardrobe, kitchen
   run, shelving, WC, basin) flush to their wall; align long axes parallel
   to that wall. Gaps behind furniture against a wall are wasted width.
3. **Function and proportions.** An item belongs only if the room's function
   and proportions support it: no dining table in a corridor, no bed across
   a living room's through-route, no island blocking a small kitchen.
4. **Clearances before decoration.** Reserve the clearances below first.
   Decorative or optional items are placed last, into what remains.
5. **Access to every item.** Each door, drawer, appliance and seat must be
   reachable and openable without moving another item.

## Circulation and door swings

- Keep primary circulation at least **0.8–0.9 m clear** end to end: door to
  each fixture, through living areas, beside beds and sofas.
- Corridors at least 1.0 m wide, and furniture/storage must not pinch them
  below that — storage belongs in rooms, niches or wall depth, not in the path.
- A door swing is a reserved quarter-disc of floor. Nothing — bed, chair,
  basin, bin, plant — may sit inside it, opened or closed.
- Entry path test: stand at the door (just inside the swing end position)
  and walk to the farthest fixture. The whole path must be clear width,
  not a slalom between furniture corners.
- Where a door would hit a fixture, move the door along its wall or change
  its swing side before moving the fixture into a worse position.

## Kitchen appliances and fixtures

- **Run order:** fridge → prep → sink → prep → hob/cooker, along the run.
  Keep the fridge at a run end near the entry side, the hob away from both
  the fridge and the main through-route.
- Dishwasher immediately beside the sink; oven under or directly beside hob.
- Sink and hob separated by usable prep counter, ideally at least about
  0.6 m of worktop between wet and hot zones where the run allows.
- Front clearances: at least about 1.0 m in front of the sink/hob run for
  the person working; 1.2 m between opposite galley fronts (see room file);
  about 1.0 m on used sides of an island/peninsula.
- Appliance doors/drawers open into that front clearance — check the swing,
  especially fridge doors near a corner or opposite wall.
- Tall units (fridge, oven housing, pantry) at run ends or corners, never
  breaking the worktop line mid-run and never blocking a window.
- Small appliances and bins are placed only in leftover counter/floor that
  does not eat the front clearance.

## Bathroom fixtures — clearances

- **WC:** about 0.6 m clear in front of the bowl; at least about 0.2 m from
  bowl centreline to a side wall or side fixture (more where possible).
  Never facing the door head-on where another wall is available.
- **Basin/vanity:** at least about 0.5–0.6 m clear in front; mirror zone on
  the wall above, so no tall storage may occupy that wall segment.
- **Shower:** door/screen opens outward or slides; stepping-out zone kept
  clear of WC swing and door leaf. Minimum cubicle about 0.9 x 0.9.
- **Tub:** long side to a wall, tap end to a solid wall; entry side kept
  clear along its length; no window-only support assumed for fixing logic.
- Fixture grouping: WC, basin and shower/tub on one or two adjacent walls so
  the remaining floor is one usable standing/circulation area, not fragments.
- Storage in bathrooms is shallow (vanity, mirror cabinet, high shelf) —
  never a floor-standing unit that eats the 0.5–0.6 m front clearances.
- Towel rail, bin and laundry basket only where they do not reduce those
  clearances or enter a door swing.

## Bedrooms, living, dining, study — placement specifics

- **Bed:** head flush to a solid wall, long axis into the room, at least
  about 0.6 m each side of a double bed, foot clear of facing furniture.
  Bedside tables only where side clearance for the bed itself survives.
- **Wardrobe:** depth 0.6 m accounted in the wall run; its doors open into
  at least about 0.6 m clear floor; never opposite the bed foot so tightly
  that both cannot be used.
- **Sofa group:** sofa and chairs face a focal point, coffee table within
  reach but not blocking the walkway; at least about 0.8 m behind the sofa
  if it is a through-route, or it is placed with its back to a wall instead.
- **Dining:** chairs pulled out need about 0.75 m behind seated diners;
  serving side about 0.9 m to the next wall/obstacle. Table never under a
  door swing and never pinching the kitchen-to-table serving path below
  about 0.9 m.
- **Desk/study:** chair push-back space (about 0.6 m+) behind the desk,
  shelving beside, not behind, the chair zone; lamp/daylight side considered.
- **TV/media unit:** opposite the main seat at a viewing distance roughly
  1.5–2.5x screen-to-sofa geometry of the seating width — never as the
  only thing facing a window with glare behind the screen.

## Storage provision

- Every room type carries its legitimate storage, sized, not sketched:
  bedroom wardrobe run, kitchen base+wall units, bathroom vanity/shelf,
  study shelving, entry coat/shoe storage, living low storage.
- Storage goes on solid wall segments first: walls without windows, without
  door swings, and without the room's main fixture run.
- Storage depth is part of the room: subtract wardrobe 0.6 m, shelves
  0.3–0.4 m, kitchen run 0.6 m from the usable width before checking paths.
- Do not solve storage by adding freestanding units mid-room; if wall storage
  does not fit, the room is too small for that much storage — reduce it.
- Closed storage faces the activity zone; open shelving faces a wall that
  benefits from display, not the door's immediate swing path.

## Outdoor furniture — only when exterior space exists

- Place outdoor furniture (patio set, sun loungers, garden seating, BBQ)
  **only** when an exterior space it can occupy is represented in context
  (a terrace, balcony, patio or yard area belonging to this plan).
- Never place outdoor items inside a room, across a doorway threshold, or
  on circulation to make the area "look furnished".
- Never invent a terrace, balcony or yard by geometry alone to justify the
  furniture. If no exterior entity/area is available, omit the item entirely.
- When exterior space does exist: keep its own door swing and the path from
  the interior door to seating clear; align sets parallel to the exterior
  edge; leave standing/circulation space around the set, not tight to rails.

## When it does not fit — reduction order

1. Move the door (wall or `t` position) or flip its swing.
2. Move the fixture/item to another wall.
3. Drop optional furniture in this order: guest seating, side tables,
   dressing table, tub, island, second basin/chair, decorative storage.
4. Reduce quantities (fewer dining chairs than table could seat in theory).
5. Only then revisit room size with room_intelligence.md.

Never: shrink item footprints unrealistically, overlap items, block a swing,
pinch circulation below 0.8 m, or place items across door/window zones.

## Before output — furniture checklist

- [ ] Every footprint matches a realistic metric size (metres × 100 = cm).
- [ ] No overlaps; wall items flush and aligned; rotations parallel to walls.
- [ ] Circulation at least 0.8–0.9 m clear on every route; corridors ≥ 1.0 m.
- [ ] No item inside any door swing; every door/drawer/appliance opens freely.
- [ ] Kitchen run order and front clearances hold; island only if legal.
- [ ] Bathroom front/side clearances hold for WC, basin, shower/tub.
- [ ] Storage present per room type, depth subtracted from usable width.
- [ ] Outdoor furniture present only where represented exterior space exists.
- [ ] Only supported entity types used; unsupported items reserved, not invented.
