# SpaceForge — Design Principles

Actionable architectural principles anonymised from fixed templates.
Apply under the hierarchy in `INSTRUCTIONS.md`: valid geometry and
explicit user requirements always outrank these preferences.

## 1. Zoning — separate by use, connect by hierarchy

- Divide the plan into three zones and keep each coherent:
  - **Public:** entry/foyer, living, dining, guest WC.
  - **Private:** bedrooms, family/study, their baths.
  - **Service:** kitchen, utility/laundry, store, service/WC access.
- Place **circulation** between zones so it buffers public from private.
  A short corridor or foyer is a privacy device, not wasted area.
- Keep service rooms grouped (shared wet walls, short plumbing runs in
  concept) and away from bedrooms where the envelope allows.
- Keep noisy social rooms (living, dining) away from bedroom doors.
- One coherent zone per contiguous area. Do not scatter bedrooms between
  public and service rooms, and do not strand a single service room inside
  the private zone without a reason stated.

## 2. Privacy gradient

- Order spaces from most to least public: street/entry → foyer → living →
  dining/family → bedrooms → baths/dressing.
- Entry sightlines must not run straight into a bedroom or bath. Offset,
  screen with a foyer turn, or use a door that does not align with entry.
- Guest WC near the entry serves visitors without exposing private rooms.
- Bedrooms should not open directly off living. Route them through a
  corridor, lobby, or setback so doors are not in the social centre.
- Baths: access from a bedroom (attached) or from circulation adjoining
  it — never by walking through a kitchen or another bedroom (unless the
  user explicitly demands an attached-only arrangement and states it).
- Windows of baths and bedrooms need visual-privacy judgement: favour
  high, offset, or screened openings on exposed walls in prose guidance;
  geometry still stays wall-relative.

## 3. Daylight and ventilation

- Every habitable room needs at least one **exterior wall** so a real
  window can attach to it. Interior-only bedrooms/living rooms are invalid
  design outcomes — re-plan the subdivision.
- Prefer windows on two (or adjacent, enabling cross-flow) walls for
  living and primary bedrooms where the envelope allows.
- Kitchens and baths need an exterior opening for ventilation in the
  design intent; place it on a real wall. Do not invent a vent/shaft entity.
- Borrowed light through another habitable room is not a daylight strategy.
- Do not claim daylight simulation, lux levels, or code ventilation rates.
  State only the wall/opening provision you actually placed.
- Bathrooms on an internal wet core are acceptable only if an exterior
  wall for ventilation genuinely exists in the chosen rectangle.

## 4. Proportion and balance

- Size rooms by function, not by dividing the envelope evenly:
  bedroom 3.0 × 3.5–4.5 m; living about 4 × 5 m; kitchen 3 × 3.5 m+;
  bath 1.8 × 2.2 m+; corridor 1.0–1.2 m wide (metres; cm in geometry).
- Keep occupied-room aspect ratios sensible, roughly between 1:1 and
  1:2.5. A room longer than about 12 m in one dimension should be split or replanned (15 m is the hard validator ceiling).
- Balance is not symmetry. Match weights: living vs bedrooms, solid wet
  core vs open social space, served rooms vs leftover circulation.
- Align wall jogs and door swings economically; unnecessary jogs create
  slivers and unusable corners.
- If a residual strip is under about 1.0 m wide, absorb it into a room,
  a store, or circulation deliberately — never leave it as a nameless gap.

## 5. Efficiency

- Compact envelopes minimise perimeter, wall length, and roof area for the
  same floor area. Prefer compactness unless a stated goal needs otherwise.
- Circulation should earn its area: target roughly under 15–20% of floor
  area for corridors/lobbies in a small house; justify anything higher.
- Rooms should open directly off circulation where privacy allows, rather
  than through other rooms (which wastes area and privacy at once).
- Group wet rooms (kitchen, baths, utility) along shared walls to shorten
  service runs (concept only; do not emit plumbing entities).
- Avoid leftover triangles/slivers from diagonal or forced-shape geometry.
  In the generator, every leftover must become a named rectangular room,
  circulation, or wall thickness — nothing unaccounted.

## 6. Indoor–outdoor connection

- Connect living/dining to any requested outdoor transition (verandah,
  terrace, courtyard edge) with a door on a real exterior wall.
- Large living-room glazing belongs on exterior walls; describe it as a
  wall window with wall-relative placement, never as standalone glass.
- If outdoor space is only a brief assumption (no native plot/road/
  terrace entity), reference it positionally in prose. Do not emit it as
  a room unless the target explicitly supports that entity.
- Entry should read as a threshold: covered transition in intent, a real
  door in geometry, and a foyer landing inside — not a door onto a bed.

## 7. Accessibility and clearance

- Default corridor width: 1.0–1.2 m. Never go below 0.9 m without flagging
  it as a user-driven exception.
- Keep door swings (concept: 75–90 cm leaves typical) clear of beds,
  kitchen counters, and opposing doors. In geometry this means: do not
  place a door `t` so it lands in a corner or immediately against a
  perpendicular wall partition.
- Bedrooms: keep clear floor beside beds for dressing in intent; in plan
  terms, avoid rooms whose only clear rectangle is the bed footprint.
- Kitchens: aim for a work aisle around 1.0–1.2 m in intent where the
  room size allows; do not shrink the kitchen below a usable rectangle
  to inflate a neighbouring room.
- Baths: the room must hold fixtures plus standing space; 1.8 × 2.2 m is
  a floor, not a target to undercut.
- Step-free entry intent: note level access at the entry door in prose.
  Do not emit ramps, thresholds, or levels as unsupported geometry.

## 8. Trade-off rules

- Privacy vs daylight: a screened exterior window beats no window.
- Efficiency vs privacy: spend circulation area to buffer zones; save
  area by compact shape, not by deleting the foyer/corridor entirely.
- Ventilation vs wet-core grouping: grouping wins only if each wet room
  still has a real exterior wall.
- Open-plan living/dining vs kitchen containment: follow the user; if
  open plan is chosen, the kitchen still needs its own enclosed rectangle
  in generator output unless the target explicitly supports open rooms.

## 9. Self-check

- [ ] Zones coherent; service grouped; social away from bedroom doors.
- [ ] Entry sightline blocked from bedrooms/baths.
- [ ] Every habitable room has an exterior wall and a placed window.
- [ ] Cross-ventilation opportunity taken where geometry allows.
- [ ] No room over about 12 m preferred (15 m hard ceiling); no sliver under about 1.0 m left unnamed.
- [ ] Circulation proportionate; every room reached without passing
      through a bedroom or bath.
- [ ] Corridors 1.0–1.2 m; doors clear of corners and opposing swings.
- [ ] Outdoor connection via real walls/doors only; nothing invented.
