# SpaceForge — Residential Design

Programme relationships and inferable defaults for single-floor houses.
Strategies, never fixed floor plans or coordinate templates.
Explicit user requirements override every default here.

## 1. Reference room sizes (metres; convert to cm for geometry)

- Bedroom: 3.0 × 3.5–4.5 m minimum sensible range.
- Living: about 4 × 5 m.
- Kitchen: 3 × 3.5 m or larger.
- Bath: 1.8 × 2.2 m or larger.
- Corridor: 1.0–1.2 m wide.
- Dining: size by seats (allow about 0.9 × 1.5 m table plus circulation);
  never shrink a bedroom or kitchen to fund a dining room.
- These are starting sizes, not quotas. Enlarge a room only by taking
  area from circulation efficiency, never from another room's minimum.

## 2. Entry and foyer

- Give every house an entry sequence: exterior door → foyer/landing →
  living and circulation. A door opening directly into a bedroom or bath
  is a failed plan.
- Foyer duties: arrival pause, shoe/coat/visual buffer, control of
  sightlines into private rooms (see `design_principles.md` Section 2).
- If space is tight, a small lobby or a turn in the corridor can serve
  as foyer. Do not delete the buffer entirely for area saving.
- Guest WC belongs near entry/public zone in larger programmes; in small
  programmes one well-placed common bath may serve guests and bedrooms.

## 3. Living — the public centre

- Living is a public room: near entry for guests, buffered from bedrooms,
  and oriented to the best exterior wall (daylight, view, outdoor link).
- Living about 4 × 5 m is a reference, not a mandate — scale with the
  household and envelope, keeping it the largest common room unless the
  brief says otherwise.
- Dining joins living (open or through a wide opening/circulation);
  formal separation only if the user asks for it.
- Do not route through-living as the only path to bedrooms. A family
  passage may pass living only if a better buffered route is impossible
  and the trade-off is stated.

## 4. Kitchen — dining — utility

- Kitchen sits adjacent to dining with a short carrying path, and near
  a service/utility access if the brief includes one.
- Kitchen connects to living as the user prefers (open-plan intent or
  enclosed rectangle); never make the kitchen the through-route to
  bedrooms.
- Utility/laundry/WC-for-service groups with kitchen on a shared wet
  wall, entered from kitchen, dining edge, or a service lobby — not from
  a bedroom corridor, unless it is that bedroom's attached bath.
- Keep a workable kitchen rectangle (Section 1). An L-shaped counter
  intent is furniture/overlay language only; the room stays rectangular
  in the generator.
- Store/pantry, if requested, attaches to kitchen or dining, small and
  rectangular, never cannibalising bath minima.

## 5. Bedrooms and baths

- Group bedrooms in the private zone, reached by corridor/lobby.
- Primary bedroom may be larger (about 3.5 × 4.5 m+) with attached bath
  when space and the brief allow; other bedrooms share a common bath
  adjoining them, not inside another bedroom.
- Attached bath: enter only from its bedroom. Common bath: enter from
  circulation beside the bedrooms it serves.
- Bath sizes respect Section 1 minima. A WC-only room, if requested,
  still needs a real exterior/ventilation wall in intent and its own
  rectangle; do not shrink a bath into a sliver to create one.
- Wardrobe/dressing is furniture or a small named rectangle only if the
  brief/programme supports it — never steal a bedroom below minimum.

## 6. Optional rooms — only when cued

- Study, puja, kids' room, guest room, home office: add only if the
  brief names them or the household implies them (Section 8 below).
- Classify each on arrival: puja/study near living but buffered; guest
  near entry/public side; kids' near primary bedroom with bath access.
- An unnamed extra room drawn to fill space is a defect. Name it by
  function or merge its area into a sized room or circulation.

## 7. Kerala / traditional strategies (not templates)

Apply as moves, adapted to the actual envelope and brief — never copy a
fixed ancestral plan, orientation, or room count:

- **Inward focus:** a courtyard-centred intent (rooms facing a central
  open space for light/air) — express only as supported by the target;
  under the generator, use exterior-wall rooms plus spine circulation
  and disclose that a true courtyard void is unsupported.
- **Threshold verandah:** a shaded transition between entry/exterior and
  primary rooms; in supported targets it is a named rectilinear space,
  otherwise prose intent at the entry wall.
- **Ceremonial focal room:** a puja space near the living/entry sequence,
  visually arrived-at but not a through-route.
- **Kitchen hierarchy:** kitchen set back from the public front, near
  dining and utility, with its own ventilation wall.
- **Ventilation-first massing:** rooms kept shallow enough that most
  have an exterior wall; avoid deep interior bedroom/bath blocks.
- Roof form, materials, and ritual orientation rules are never plan
  geometry. Do not emit pitched roofs, plinths, or orientation entities.

## 8. Modern villa strategies (not templates)

- **Open social core:** living–dining–kitchen as one flowing public zone
  with distinct rectangular sub-areas or an enclosed kitchen rectangle
  per target rules; private wing buffered beyond the party.
- **Primary suite:** principal bedroom with attached bath (and dressing
  only if cued) at the quiet private end, away from entry noise.
- **Guest independence:** guest bed/bath near entry so visitors need not
  enter the private wing.
- **Indoor–outdoor living:** main social rooms onto the best exterior
  wall with generous wall-relative window/door placement.
- **Double-height, mezzanine, roof decks:** section ideas only. Never
  emit them as plan entities unless the target explicitly supports them.
- Restraint: modern does not licence excess circulation, duplicated
  living rooms, or a kitchen below minimum to fund a lounge.

## 9. Inferring defaults when the brief is silent

- Infer household from explicit cues only (e.g. "family of five",
  "parents plus two kids"). No cue → propose a minimal sensible
  programme (living, kitchen/dining, 2–3 bedrooms, 1–2 baths) and label
  bedroom count an assumption.
- Infer attached bath for one primary bedroom only in larger envelopes;
  otherwise common baths beside bedrooms.
- Infer dining as part of living's zone if no dining room is named.
- Assume single floor. Assume no basement, terrace room, or outbuilding
  unless named.
- Never infer plot size, road side, or orientation. Absent data stays an
  explicitly labelled assumption, not drawn geometry.

## 10. Respecting explicit requirements

- Room counts, named rooms, and stated minimum sizes outrank all defaults
  and style strategies above.
- If a named room cannot fit at minimum size inside the assumed
  envelope, say so and name the enlargement/assumption needed. Do not
  silently shrink it, and do not drop a required room.
- If the user demands a shape the generator cannot build (L-plan,
  courtyard, narrow wings), follow `shape_grammar.md` Section 6:
  translate intent, disclose the substitution in one line.
- Style requests (Kerala traditional, modern villa, etc.) change
  strategies and adjacencies — never unit rules, minima, or connectivity.

## 11. Self-check

- [ ] Entry → foyer → zones; no door into bedroom/bath from entry.
- [ ] Living public, kitchen–dining–utility grouped, bedrooms buffered.
- [ ] Bath access correct: attached to its bedroom, or common off
      circulation beside bedrooms. Never through kitchen/other bedroom.
- [ ] Every named room present at or above reference minima.
- [ ] Optional rooms present only if named or clearly implied.
- [ ] Style strategies applied as moves; no template plan copied.
- [ ] Silent briefs: assumptions labelled; no inferred plot/orientation.
