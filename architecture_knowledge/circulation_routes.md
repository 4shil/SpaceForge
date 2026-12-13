# Circulation Routes — Runtime Prompt Knowledge

Use this knowledge to plan how people move through a plan. Think in routes
and connections, not only in room sizes. Apply principles to the actual
rooms, walls and doors in context. Do not copy fixed layouts or coordinates.

## Contract — what the generator can represent

- Plan coordinates are integer centimetres, x right, y down. Sizes below are
  metres; multiply by 100 for plan units (1.0 m = 100 cm).
- The deterministic generator emits ONE rectangular single-floor envelope
  with axis-aligned rectangular rooms.
- Doors and windows attach to walls (`wallId` + `t` from 0 to 1, plus
  `widthCm`). They are not free-standing points in a room.
- Generated plans include an automatic entry / circulation cell and a
  cancellation cell. Plan routes around the circulation the schema in
  context actually provides; do not invent extra corridor entities.
- Keep routes inside the single rectangle. There is no vertical circulation,
  no second floor and no freeform (non-rectangular) room to route through.

## Think as a graph: entrance -> circulation -> rooms

Draw the movement graph mentally before placing any room:

1. **Start:** the entrance door on an exterior wall.
2. **First node:** a foyer / entry / hall (or the living space if the brief
   genuinely has no hall). Arrival should land in circulation, not in a
   private room.
3. **Spine:** foyer connects to the common rooms and to a corridor or
   circulation cell serving the private rooms.
4. **Leaves:** bedrooms, bathrooms and utility rooms branch off that spine.
5. **Back doors (if named):** garage, kitchen-to-outside or utility doors
   are secondary leaves on the same graph, never the only way in.

Check every arrow in the graph: each connection needs a real door or
opening on the shared wall (see doors_and_windows.md). A room drawn touching
another room is **adjacent, not connected**.

## Reachability — the hard test

- Every occupied room must be reachable from the entrance through a chain
  of doors/openings. Walk the chain room by room and name each door.
- Adjacency alone is insufficient: two rectangles sharing a wall with no
  opening are two separate spaces, however good the plan looks.
- No room may be reachable only by passing through another *private* room
  (see below), and no circulation may pass through a bathroom.
- Deepest room test: from the entrance, count doors to the farthest
  bedroom and bathroom. Prefer fewest doors; each extra door is a privacy
  and swing problem to justify.
- Dead ends are fine only in plan terms (a bedroom at the corridor end);
  a route that dead-ends at a bathroom or storage room en route is wrong.
- If a required room cannot be reached within the envelope, report that
  and shrink optional content — never drop the room silently and never
  draw a door through a wall that does not exist in context.

## Public vs private circulation

- **Public zone:** entrance/foyer, living, dining, kitchen, guest WC if
  named. Visitors reach these without entering private space.
- **Private zone:** bedrooms, en-suite/family bathrooms, dressing, study
  if used privately. Reached from the foyer/corridor, not from living
  alone where a corridor alternative exists.
- **Service zone:** garage, utility/laundry, pantry/store, WC. Connect to
  foyer or kitchen-side circulation so service trips stay short.
- Separate the zones at the foyer/corridor junction: one step from public
  to the private spine, never a route that crosses a bedroom to reach a
  bathroom serving other bedrooms.
- Acoustic/visual privacy follows the same split: a bedroom door should
  not open straight onto the main living seating view if another wall
  allows the corridor-side position at equal cost.

## Routing rules — never route through private rooms

- Never route entrance -> common areas through a bedroom or bathroom.
- Never route bedroom -> bathroom through a second bedroom.
- Never make a bathroom the passage to a bedroom, closet or utility room.
- A walk-through closet is acceptable only when the brief names it as the
  route (for example en-suite dressing); otherwise closets are leaves.
- Kitchen is a working room, not a corridor: do not route entrance ->
  bedrooms through the kitchen work zone if a hall/corridor alternative
  fits the envelope. A dining-side kitchen door is circulation-adjacent,
  a path crossing the sink-hob work triangle is not.
- Living rooms tolerate through-routes along one clear edge (see corridor
  widths); they must not become the only corridor for the private zone
  in anything larger than a minimal studio/one-room brief.

## Adjacencies that shorten daily routes

Prefer these near-neighbours; treat them as route-shortening principles,
not fixed templates. Position still depends on the actual rectangle.

- **Kitchen <-> dining:** direct door/opening or shared open edge; carrying
  food should cross no other room. Kitchen <-> entrance short for groceries.
- **Kitchen <-> pantry/utility:** adjacent or one door away.
- **Bedroom <-> bathroom:** en-suite = shared wall + door with privacy;
  otherwise bathroom one corridor step from each bedroom it serves, and
  reachable from the hall for guests if it is the only bathroom.
- **Garage <-> entry/foyer (or utility/mud space if named):** one short,
  weather-sensible step; garage route must not cross bedrooms or the
  living seating zone. Garage <-> kitchen is a bonus, never a substitute
  for the entrance route.
- **Utility/laundry <-> kitchen or bathroom:** grouped wet/service rooms
  shorten plumbing logic and trips; do not scatter them at opposite ends.
- **Living <-> entrance/foyer:** direct sightline/route so arrivals do not
  cross private space; dining between kitchen and living where both exist.
- Avoid adjacencies that force bad routes: WC beside the dining table wall
  used as its only access, bathroom reached only via kitchen, garage
  reached only via bedroom.

## Corridor and hall widths

- Primary corridors/halls: **1.0-1.2 m minimum clear width**. Use 1.2 m
  where two people pass, where doors face each other, or for moving
  furniture. Below 1.0 m, treat the space as a pinch, not a corridor.
- Clear width means net of furniture, storage and door swings — a 1.2 m
  hall with a wardrobe or an inward door leaf in it is not 1.2 m.
- Keep the full corridor rectangle free: no seating, shelving, ironing or
  storage furniture may encroach; storage belongs on the hall's dead wall
  only if the clear width survives.
- Doors opening into a corridor: swing must not block the route or strike
  the opposite door. Prefer doors that open against a nearby wall/into
  the room at a corner.
- Passing places: in a long single corridor, widen locally only by using
  a named wider cell (foyer, widened hall section) the schema provides;
  do not pinch below 1.0 m to gain room area elsewhere.
- Foyer sizing follows traffic, not leftover area: entry door swing,
  coat/shoe storage on one side, and the through-route all clear at once.

## Narrow-plot / single-corridor strategy

When the envelope is narrow, one corridor is usually the honest answer:

- Run **one straight corridor** along (or beside) the long axis; rooms
  branch off both sides or one side. Avoid L- or U-turns in circulation.
- Put public rooms near the entrance end, private rooms toward the far
  end, wet/service rooms grouped mid-length where their doors stay short.
- Keep corridor 1.0-1.2 m and take the width from room depth, not from
  the corridor: rooms below still need usable short sides (see
  room_intelligence.md).
- Doors on the same corridor wall: stagger opposing doors so leaves do
  not clash and bedroom doors do not face bathroom doors directly where
  a stagger is free.
- End-of-corridor rooms get the end wall's windows; mid-corridor rooms
  get side-wall windows — do not give a room its only window on the
  corridor wall.
- If width allows only a single-sided corridor (rooms on one side only),
  the other side is exterior wall: use it for windows in the rooms it
  bounds, never for doors to nowhere.

## Common failures — fix before output

- Room touches another but has no door: add a valid wall opening or
  re-route via circulation.
- Entrance opens into a bedroom: move the entrance or the bedroom.
- Only route to a bathroom crosses a bedroom: insert corridor access.
- Corridor drawn at width but furnished/blocked: clear it; width is net.
- Door swing crosses the corridor route or another door leaf.
- Kitchen work triangle used as the through-route to bedrooms.
- Garage accessible only through living/bedroom space.
- Circulation cell treated as a spare room and filled with furniture.
- Two corridors where one straight hall would serve: wasted area, more
  doors, worse privacy. Merge unless the brief/rectangle truly needs two.

## Before output — circulation checklist

- [ ] Graph walked: entrance -> foyer/circulation -> every occupied room,
      each step through a real door/opening on a real shared wall.
- [ ] No route to common areas passes through a bedroom or bathroom.
- [ ] Public, private and service zones separated at the foyer/hall.
- [ ] Kitchen-dining, bedroom-bathroom and garage-entry routes are short.
- [ ] Corridors/halls at least 1.0-1.2 m clear, net of furniture/swings.
- [ ] Narrow plots use one straight corridor; no pinched circulation.
- [ ] No door swing blocks a route, another door, or a fixture zone.
- [ ] All dimensions converted metres x 100 to integer centimetres.
