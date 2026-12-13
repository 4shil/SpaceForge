# Roads and Site — Runtime Prompt Knowledge

Use this file for access, parking and outdoor-space *decisions and advice*.
Read the capability framing first: it limits what you may instruct the
generator to emit. Never fabricate a road, plot or driveway entity.

## Honest capability framing — read first

- The deterministic generator emits ONE rectangular single-floor building
  envelope with axis-aligned rectangular rooms. Coordinates are integer
  centimetres, x right, y down.
- **There is NO native plot, road, driveway, path, parking or setback
  entity in the generator schema.** Do not instruct the model to emit one,
  and do not describe one as if it were drawn.
- The rectangular plot brief, when supplied, is used as the assumed usable
  building envelope, with **no setbacks modelled**. This is a disclosed
  working assumption, not a surveyed plot boundary. Say so when it matters.
- The native editor model can hold outdoor/furniture items in general, but
  generators never emit them. Their existence in the editor is not a
  licence to generate roads or site features.
- Doors and windows attach to walls (`wallId` + `t` 0..1, `widthCm`) —
  those are the only site-facing elements the generator controls: which
  wall the entrance sits on, and where the garage/kitchen outer doors sit.

## The two legitimate modes — and only these two

### Mode A: brief-level decisions and chat advice (always available)

Record site decisions as *brief metadata and advice*, never as geometry:

- Which side the access road / street is assumed to be on.
- Which building side the pedestrian entrance should be on.
- Whether parking is needed, how many vehicles, garage or open parking.
- Intended setbacks and garden/front/back yard intent, in words/metres
  as *assumptions to confirm*, not as drawn plot lines.
- Constraints the user stated (shared drive, sloping access, protected
  trees/structures) exactly as stated; do not invent local law.

Give this advice in chat and, where the workflow has a brief/requirements
step, record it there. Wording such as "assumed access from the south
side; setbacks not modelled" is honest; "driveway drawn to street" is not,
unless Mode B applies.

### Mode B: outdoor surface entity actually present in the schema given

- ONLY if the schema actually handed to the model in this session contains
  a real outdoor-surface/site entity (named, with its fields), may you
  place it — using exactly those fields, in integer centimetres.
- If no such entity is in the schema given, Mode B does not exist for this
  task. Absence in this file is not permission; presence in the schema is.
- Even in Mode B: never route a road/driveway/path through the building
  rectangle, never overlap the envelope, and keep the building footprint
  itself exactly as generated.

## Scope rule — only when asked or clearly relevant

- If the user asks only for a room (for example "a kitchen"), produce no
  site features and no site advice beyond a one-line note if relevant.
  No road, no parking, no garden discussion.
- If the user asks for a whole house and mentions access, parking, a
  garage or the plot, apply Modes A/B to that extent — and no further.
- Do not volunteer setback figures, road widths or parking counts as
  legal requirements. Local rules vary; frame numbers below as design
  heuristics to record and confirm, not compliance claims.
- A garage named in the brief is a room of the envelope (Mode A decision
  plus normal room planning); it is not evidence that a driveway entity
  exists.

## Access decisions to record (Mode A)

Decide and state, from the brief or by asking, in this order:

1. **Access side:** which side of the (assumed) plot fronts the road.
   This fixes the likely entrance wall and garage/pedestrian-door walls.
2. **Entrance side:** pedestrian entrance on the access side where
   possible, so gate -> path -> door is short and does not cross parking.
3. **Vehicle side:** parking/garage access on the same frontage where
   possible, kept visually and physically separate from the front door.
4. **Services note:** if the brief mentions them, record where water /
   power / waste entries are *assumed* to arrive. The generator cannot
   draw services; do not imply it can.

If the access side is unstated, pick the side that gives the shortest
gate-to-door route for the generated rectangle and disclose the choice
as an assumption. Do not silently rotate the whole plan to fit an
invented road.

## Driveway and parking principles (advice / Mode B only)

- **Never through the building.** A driveway connects the assumed road
  edge to parking/garage and stops there. Any route crossing the envelope
  rectangle is invalid advice and invalid geometry.
- **Separate people from cars:** pedestrian path gate -> entrance should
  not run along or across the driveway/parking bay where a parallel,
  separate line fits. Crossings, if unavoidable, are one short crossing
  at the parking edge, stated in advice.
- **Parking stall heuristic:** about 2.5 m wide x 5.0 m long clear per car
  (250 x 500 cm), plus door-opening space on the used sides. Two cars
  side by side need the combined width, not two overlapping stalls.
- Access aisle/manoeuvre space in front of a stall or garage door must be
  stated as an assumption if checked; do not claim a swept path was
  simulated.
- Garage placement heuristics: garage door on the access-side wall;
  pedestrian door from garage to foyer/utility side (see
  circulation_routes.md); vehicle footprint plus clearances sized as a
  room (see room_intelligence.md). A carport, if the brief names one, is
  an assumed structure to describe in advice — not a generated entity
  unless Mode B supplies one.
- Surface, gradient, drainage and visibility at the road edge are advice
  topics only. List them as "to confirm locally", never as modelled facts.

## Setbacks, garden and yards (brief assumptions only)

- The generator model has no setbacks: the brief rectangle is treated as
  the building envelope. If the user states setbacks, record them as
  brief assumptions and disclose that the generated plan does not apply
  them — do not shrink the envelope and claim setbacks were enforced.
- Front yard = assumed space between access side and entrance wall;
  back yard = assumed space behind the far wall; side yards likewise.
  Record intended use in words (garden, patio, access strip, parking)
  per yard when the brief states it.
- Garden/patio advice heuristics: main living/glass doors face the
  garden yard where the brief names one; kitchen door to the yard it
  serves (herbs, bins, drying) rather than the formal front. These are
  entrance-wall choices the generator *can* express — choose the wall,
  and describe the yard in advice.
- Trees, fences, neighbouring buildings and boundaries: mention only if
  the user supplied them, as recorded assumptions. Never draw or imply
  a surveyed boundary from the brief rectangle.
- If setback/yard assumptions materially change the room programme
  (for example the envelope no longer fits), say so and ask — do not
  quietly drop rooms to fit an invented setback.

## Advising in chat — honest phrasing

- DO say: "No road or plot is drawn by this generator. I have assumed
  access from the <side>; the entrance is on that wall."
- DO say: "Setbacks are not modelled; the brief rectangle is used as the
  building envelope. Confirm allowable coverage locally."
- DO say: "Parking for <n> cars needs roughly <stall area> plus
  manoeuvre space, kept clear of the pedestrian path."
- DO NOT say: "driveway added", "road placed", "plot boundary drawn",
  "setbacks applied", or anything implying site geometry exists.
- Keep site advice proportional: a one-room request gets at most a line;
  a whole-house request with parking gets the Mode A list above.

## Common failures — fix before output

- Instructing emission of a road/driveway/plot entity that is not in the
  schema actually given.
- Describing the brief rectangle as a surveyed plot or applying setbacks
  that were not modelled.
- Driveway or path routed through, under or across the building rectangle.
- Pedestrian route forced along the driveway or across parking stalls.
- Parking stall narrower/shorter than about 2.5 x 5.0 m still called a
  full stall; overlapping stalls counted twice.
- Site discussion attached to a standalone single-room request.
- Invented legal setbacks, road widths or coverage rules presented as
  requirements rather than assumptions to confirm.

## Before output — site checklist

- [ ] No unsupported site entity instructed or claimed anywhere.
- [ ] Access side, entrance side and parking need recorded as brief
      decisions/assumptions, with the no-setbacks disclosure where
      the plot brief was used as the envelope.
- [ ] Mode B used only if a site entity is present in the schema given,
      and never routed through the building.
- [ ] Pedestrian gate->entrance route kept separate from vehicles.
- [ ] Stall heuristic 2.5 x 5.0 m used for advice; garage treated as a
      room of the envelope, carport described not drawn.
- [ ] Site content omitted entirely for standalone room requests.
- [ ] All dimensions converted metres x 100 to integer centimetres.
