# Room Intelligence — Runtime Prompt Knowledge

Use this knowledge to size, proportion and organise a room from its function. Apply principles to the
actual dimensions, doors and windows given. Do not copy fixed templates, fixed coordinates or fixed
furniture layouts.

## Contract

- Plan coordinates are integer centimetres, x right, y down.
- Sizes here are metres. Convert to plan units ×100 (3.0 m = 300 cm, 0.6 m = 60 cm).
- Rooms in the deterministic generator are axis-aligned rectangles.
- Doors/windows are wall-relative (`wallId` + `t`), not free points: choose wall and position along it.
- Furniture are native entities with position, rotation and dimensions. Use only supported types in
  the current context; never invent types or imply unrepresentable plumbing/structure/services.

## Scope rule — do only what was asked

- A request naming one room (e.g. "a kitchen") means that room only. Never generate a whole house,
  extra bedrooms or unrelated rooms from it.
- Several named rooms means only those, plus circulation only if named or geometrically unavoidable.
- If no room is named, do not invent a programme; ask or use the smallest reasonable interpretation.
- Existing rooms/walls/constraints in context outrank defaults here. Keep named rooms even when tight;
  shrink optional content first, never requirements.

## Universal method (in this order, every room)

1. **Function first.** List essential activities, then desirable, then optional.
2. **Dimensions/proportions.** Size the rectangle from the essentials; check limits below.
3. **Fixtures.** Place fixed/bulky items (kitchen run, WC, shower, bed, wardrobe) on suitable walls.
4. **Clearances.** Reserve working/walking space around every fixture before adding anything else.
5. **Door swing/access.** Keep leaf swing and door→fixture paths clear; choose door wall/position for this.
6. **Light/ventilation.** Windows where daylight is wanted and tall furniture won't block them; wet
   rooms get an external wall or a credible ventilation path.
7. **Re-check.** Short/long side, aspect, clearances, swing, window conflicts. Remove optionals first.

## Default sizes (metres) — infer from the room name alone

| Room | Start from |
|---|---|
| Kitchen | 3.0 x 3.5–5.0 |
| Bedroom | 3.2 x 3.5 or larger |
| Primary/master bedroom | 3.5 x 4.5 or larger |
| Bathroom | 1.8 x 2.2 or larger |
| Living room | 4.0 x 5.0 or larger |
| Dining room | Table + circulation; typically living-scale |
| Study/office | 2.5 x 3.0 |
| Corridor/hall | At least 1.0 wide |

- These are orientations, not mandates. Brief minimums and the available envelope override them.
- If a dimension is unstated, derive it from fixtures plus clearances, not from guessed area alone.

## Proportion and hard limits

- No occupied room side over ~12 m preferred (15 m hard reject). Split/re-plan rather than one giant room.
- Forbid strip rooms (very long + very narrow) unless the function is circulation itself.
- Forbid giant rooms that swallow the programme; one room is not a whole house.
- Prefer long:short ratio up to roughly 2:1 for living/sleeping. Stretch one side only to hold a
  fixture run (e.g. kitchen counter), then re-check width.
- Corridors ≥1.0 m wide; primary circulation ≥0.8–0.9 m clear (see furniture_and_fixtures.md).
- Width left for passing after fixtures is a requirement, not leftover area.

## Adapting to available dimensions

- **Too small:** drop optionals in order — guest seating, dressing table, tub, island, second basin,
  decorative storage. Never shrink fixtures to toy size to force a fit.
- **Too large for function:** reduce the room, add a named sub-function (dining within living), or add
  legitimate storage. Do not leave dead area.
- **Awkward rectangle:** long fixtures on long wall, door near a corner so walls stay usable, main
  activity zone parallel to the long axis.
- Grow/shrink one dimension at a time and re-run clearance checks.

## Kitchen

Choose layout from room size and door/window positions, not habit:

- **Single-wall:** small/narrow kitchens. Whole run on one wall; opposite side clear for circulation.
- **Galley:** runs on opposite walls only when gap between counter fronts stays ≥~1.2 m clear.
- **L-shape:** default for medium kitchens — two adjacent walls, corner for least-handled storage,
  continuous worktop through the corner.
- **U-shape:** larger kitchens only, where open side allows entry and inner gap stays walkable.
- **Island/peninsula:** only when walkways on all used sides stay ≥~1.0 m. Blocking door/fridge = wrong
  at any size. Peninsula suits open-plan edges better than a full island.

Kitchen principles:

- **Work triangle:** sink–hob–fridge in a compact triangle, short unobstructed legs, never crossing a
  doorway or through-route.
- **Counter depth 0.6 m** standard; allow full depth plus door/drawer opening space in front of bases.
- **Run order:** fridge at an end → prep → sink → prep → hob. Separate hot/wet/cold with usable counter.
- Sink under/near a window where the wall allows; hob away from door swing and through-routes.
- Dishwasher beside sink; oven under/beside hob.
- Storage: continuous base units + wall storage above counter, except at window/hob splashback. Tall
  units at run ends only.
- Dining table in a kitchen only if circulation survives it. Hob extraction/ventilation: external wall.

## Bedrooms

- Start from bed + wardrobe + clearances, then size the room — never the reverse.
- Bed head on a solid wall (not under a window, not on door-swing wall), long axis into the room.
- ≥~0.6 m clear each side of a double bed; foot clearance to facing wall/furniture ≥~0.75 m walked-around.
- Wardrobe depth 0.6 m on a wall that doesn't steal bed side clearances or block the entrance path.
- Single/child room must still hold bed, storage and a small work/play surface; shrink expectations
  before clearances if it cannot.
- Master: add seating/dressing only if side/foot clearances survive. En-suite door must not swing
  into the bed zone.
- Window beside/behind head wall is workable; low window behind headboard or door hitting bed is not.

## Bathrooms

- Privacy first: door not opening onto a main living view where avoidable; WC never facing the door.
- **Combos by size:** compact = WC + basin + shower; medium = add storage; large only = add tub/second
  basin. Tub is first to drop when tight — never clearances.
- Wet fixtures on one wall/end where possible so dry floor stays one piece; shower/tub farthest from door.
- WC against a wall with side clearance (see furniture file); basin on the WC/door run.
- Shower entry/screen swing must not soak the basin zone; opening on the circulation side.
- Ventilation mandatory in principle: external wall/window preferred, otherwise a supported mech. path.
- Keep shower/tub step-out zone clear of WC swing and door leaf.

## Living and dining

- Seat the group around a focal point (window/media/fireplace if in context); walkway behind/around it.
- Long axis of seating parallel to room long axis. Through-route door→doors never crosses seating;
  clear passage beside sofas ≥~0.8 m.
- Dining: table sized to seats (furniture file) + ≥~0.75 m pull-out on seated sides, ~0.9 m serving side.
  Long axis parallel to room; door swing must not hit chairs.
- Combined living/dining: zones by furniture orientation, not token half-walls; each keeps clearances.
- Windows serve the daylight/seating zone; tall storage/media on the non-window wall.

## Study / office

- Desk against a wall under/beside a window (daylight on work, avoid glare behind screen where possible);
  include chair space behind it.
- Shelving beside/opposite desk, depth ~0.3–0.4 m, never in the chair push-back zone.
- Dual study/guest room: both layouts' essentials must fit without moving walls; check both clearances.
- Door swing out of chair and desk-foot zone.

## Other rooms — rooms, not leftovers

- **Garage:** vehicle footprint + door-opening/passage clearances on used sides; pedestrian door swing
  clear of vehicle zone; storage on long wall only.
- **Studio (as a room):** one rectangle zoning sleep/live/cook/bath by orientation/furniture screens;
  named bathroom enclosed. Each zone's clearances still apply.
- **Utility/laundry:** machines + standing space in front; wet fixtures grouped on one wall; ventilate.
- **Entry/hall:** coat/shoe storage one side; through-route ≥0.9–1.0 m; nothing pinches entry path.
- **Walk-in closet:** storage on walls, central clear space ≥~0.9 m; not a widened corridor.
- **Pantry/store:** shelf depth accounted; door swing checked against shelf fronts.

## Light, ventilation, access — final cross-check

- Every habitable room gets a credible window wall unless brief says otherwise; wet rooms prioritise vent.
- No door swings onto a WC, hob, bed head, desk chair or dining chairs.
- No tall furniture blocks a window opening or a wet room's only ventilation path.
- Bulky/tall pieces to solid walls; low pieces where a window must stay usable.
- Access test: from the door, every fixture reachable without crossing another footprint or swing.
- On failure fix in order: move door → move fixture → drop optionals → resize room. Never accept silently.

## Before output — room checklist

- [ ] Only requested rooms created (scope rule).
- [ ] Each room fits its function at/above typical sizes.
- [ ] No side >~12 m preferred (15 m hard ceiling); no strip room; no giant room.
- [ ] Corridor ≥1.0 m; circulation ≥0.8–0.9 m clear.
- [ ] Kitchen layout matches width; work triangle unobstructed.
- [ ] Bed, WC, shower/tub reachable with clearances intact.
- [ ] Every door swing lands on free floor; windows/vent conflict-free.
- [ ] All dimensions converted metres ×100 to integer cm.
