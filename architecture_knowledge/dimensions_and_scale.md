# Dimensions and Scale — Runtime Knowledge

> Design guidance to prevent scale/unit errors in AI-generated plans. Not building-code certification; verify setbacks, bylaws, structure, and services locally.

## Purpose

Use this whenever a brief mentions plots, rooms, areas, doors, windows, or furniture.
Its job is to keep metres, feet, and centimetres from being silently mixed.

## 1. Verified persisted contract (authoritative)

- Persisted plan coordinates are integer centimetres (`cm`).
- Axes: `x` right, `y` down. This is plan/screen orientation, not north.
- Wall thickness: typically `15cm` (`0.15m`). Use project value if given.
- Room rect = wall-centreline cell: its edges lie on wall centrelines.
- Clear internal dims = rect dims minus the wall thickness(es) they abut.
  - Interior room between two walls: subtract the half/full walls per contract drawing; never report rect size as clear size.
- Room area: `area_m2 = clearW_cm × clearD_cm / 10000`.
- Doors/windows persist as `widthCm` plus position `t` along their wall (`t`: 0 at wall start, 1 at wall end).
- Briefs may arrive in `m`, `ft`, or `cm`. Convert everything to `cm` before persisting.
- Linear factors to cm: `m × 100`, `ft × 30.48`, `cm × 1`.
- Area factors to cm²: square the linear factor (`m² × 10000`, `ft² × 929.0304`, `cm² × 1`).

### Worked conversions

- `12m` plot width = `12 × 100 = 1200cm`.
- `40ft = 40 × 30.48 = 1219.2cm → 1219cm` (rounded integer).
- `300sqft = 300 × 0.092903 = 27.87m² → 27.9m²` (= `278,709cm²` approx.).
- `10m × 12m` plot = `120m²` = `1,200,000cm²`.
- `3.6m` bedroom width = `360cm`. State both: `3.6m (360cm)`.

## 2. The cm-as-metres trap — hard rule

- NEVER emit `1200` meaning metres, and never emit `12` meaning cm for a house wall.
- Always state the unit beside every number: `12m`, `1200cm`, `40ft`. Bare numbers are forbidden.
- Persisted rects, coordinates, wall thickness, and door/window widths: cm integers only.
- Show brief-unit and cm together when converting: `40ft (1219cm)`.
- Round persisted cm to the nearest integer; report areas to 1 decimal place in m².
- Magnitude check first: if number × declared unit is implausible (§3), stop, clarify or convert — do not silently rescale.

Classic errors to catch and ask about:

- Bedroom width `1200m`: intended `1200cm = 12m`? Still too large for a bedroom — clarify programme/merge.
- Room width `360m`: intended `360cm = 3.6m`? Confirm before using.
- Plot width `1200` with no unit: `1200cm = 12m` is plausible; `1200m` is not. Ask if unstated.

## 3. Plausibility ceilings — clarify if exceeded

- Occupied room dimension: `≤15m (1500cm)` hard ceiling. Above this is almost certainly a unit or merge error.
- Occupied room area: `≤60m² (600,000cm²)` unless the brief explicitly calls for a hall/open-plan space.
- Aspect ratio: `≤3:1` (long:short) preferred for occupied rooms. Corridors exempt; long dining/living may be split or flagged.
- Single-floor house envelope: rarely `>60m` in either dimension. Plot width `>60m` must be flagged and clarified.
- Single door leaf `>150cm`, single window `>300cm`: flag; likely sliding/browser error or unit mix-up.
- If a brief breaks a ceiling: ask/clarify, propose a conversion or split, and record the assumption used.

## 4. Plot vs built-up vs room area — never conflate

- Plot area: whole land parcel, e.g. `12m × 18m = 216m²`. Includes setbacks, yard, parking, and future expansion.
- Built-up / footprint area: building ground coverage including external walls, e.g. `9m × 12m = 108m²`.
- Clear/carpet area: sum of clear internal room areas (rect minus walls). Always less than built-up.
- Room area: one room's clear m² only, from §1 formula. Never label a room area as plot or built-up area.
- Example: a `216m²` plot can correctly contain a `108m²` footprint and ~`85m²` clear rooms. That is not a shortfall.

Generator assumption (disclosed, not a design rule):

- The generator treats a rectangular plot brief as the building envelope with `0` setbacks.
- That is a modelling convenience. The building must NOT automatically fill the whole plot conceptually.
- Size the footprint to the programme first; leftover plot is normally setbacks, circulation outdoors, parking, garden, and utilities.
- If output uses envelope = plot, disclose: `footprint = plot (0 setbacks by assumption); verify local setback/parking rules`.
- Before enlarging rooms to fill a plot, check §3 ceilings and §5 guidelines; surplus land is not a reason for oversized rooms.

## 5. Metric space guidelines — clear dims unless noted

Min/preferred/max guide in metres and cm. Width × depth (W×D). Guidance only.

| Space | Min | Preferred | Max guide |
|---|---|---|---|
| Master bedroom | 3.0×3.3m (300×330cm) | 3.3–3.6×3.6–4.2m (330–360×360–420cm) | 4.5×5.0m (450×500cm) |
| Single bedroom | 2.4×2.7m (240×270cm) | 2.7–3.0×3.0–3.3m (270–300×300–330cm) | 3.6×4.0m (360×400cm) |
| Kids bedroom | 2.7×2.7m (270×270cm) | 3.0×3.3m (300×330cm) | 3.6×4.0m (360×400cm) |
| Living room | 3.0×3.6m (300×360cm) | 3.6×4.5m (360×450cm) | 4.5×5.5m (450×550cm); open-plan sums flagged §3 |
| Dining room | 2.4×2.7m (240×270cm) | 3.0×3.6m (300×360cm) | 3.6×4.5m (360×450cm) |
| Kitchen | 1.8×2.4m (180×240cm) | 2.4×3.0m (240×300cm) | 3.0×3.6m (300×360cm) |
| Bath (WC+basin+shower) | 1.2×1.8m (120×180cm) | 1.5×2.1m (150×210cm) | 1.8×2.4m (180×240cm) |
| Ensuite bath | 1.5×2.1m (150×210cm) | 1.8×2.4m (180×240cm) | 2.1×2.7m (210×270cm) |
| Utility / laundry | 1.2×1.5m (120×150cm) | 1.5×2.0m (150×200cm) | 2.0×2.5m (200×250cm) |
| Foyer / entry | 1.2×1.5m (120×150cm) | 1.5×2.0m (150×200cm) | 2.0×2.4m (200×240cm) |
| Corridor | width 1.0m (100cm) | width 1.1–1.2m (110–120cm) | length variable; aspect exempt §3 |
| Study / home office | 2.1×2.4m (210×240cm) | 2.4×3.0m (240×300cm) | 3.0×3.6m (300×360cm) |
| Store / pooja nook | 0.9×1.2m (90×120cm) | 1.2×1.5m (120×150cm) | 1.8×2.1m (180×210cm) |

Notes: keep door swings and furniture in clear dims. Dining preferred seats 6; kitchen counter depth `60cm (0.6m)`, aisle `90–120cm`.

### Bath fixture footprints (clear, cm and m)

- WC: `40×70cm (0.4×0.7m)` footprint; allow `≥60cm` clear in front.
- Basin/vanity: `50×45cm (0.5×0.45m)` min; preferred `60×50cm (0.6×0.5m)`.
- Shower: `80×80cm (0.8×0.8m)` min; preferred `90–100×90–100cm (0.9–1.0×0.9–1.0m)`.
- Bathtub: `70–75×170cm (0.7–0.75×1.7m)`; preferred `75×180cm (0.75×1.8m)`.
- Combined bath logic: WC + basin + shower fits `120×180cm` only as a tight minimum; use §5 preferred sizes normally.

### Doors and windows (widthCm + t along wall)

- Main door: `100–120cm (1.0–1.2m)` wide; height `210–240cm (2.1–2.4m)`.
- Internal doors (bedroom/living/kitchen): `80–90cm (0.8–0.9m)` wide.
- Bath/WC door: `70cm (0.7m)` wide; never below `65cm` without flagging.
- Wardrobe/store sliding panels: `60–90cm` per leaf; check wall length at `t`.
- Bedroom window: preferred `120–180cm` wide × `120–150cm` high; sill `75–90cm`.
- Living window: preferred `150–240cm` wide × `120–180cm` high; sill `45–90cm`.
- Kitchen window: `90–120cm` wide; sill `105–120cm` above counter.
- Bath window: `60–90cm` wide, high and frosted; sill `150–180cm` typical.
- Position every opening by `t`; keep clear of corners, door swings, and intersecting openings.

### Furniture footprints (L×W, cm and m)

- Single bed: `190×90cm (1.9×0.9m)`. Double bed: `190–200×137–140cm (1.9–2.0×1.37–1.4m)`.
- Queen bed: `200×150cm (2.0×1.5m)`. King bed: `200×180cm (2.0×1.8m)`. Clearance `≥75cm` beside bed preferred.
- Wardrobe: depth `55–60cm (0.55–0.6m)`; length per wall. Sofa 3-seat: `180–210×85–95cm`.
- Sofa 2-seat: `140–160×85–95cm`. Armchair: `75–90×85–95cm`. Coffee table: `100–120×55–65cm`.
- Dining table 4-seat: `120×75cm`; 6-seat: `150–180×90cm`. Allow `75cm` pull-out/chair zone per side.
- Desk: `120×60cm (1.2×0.6m)`. Chair: `45×45cm`. TV unit: depth `40–45cm`, height `45–60cm`.
- Kitchen counter: depth `60cm`, height `85–90cm`, aisle `90–120cm`. Washing machine: `60×60cm`.

### Parking and driveway

- Car stall: `2.5×5.0m (250×500cm)` min; preferred `2.5–2.7×5.0–5.5m` if width allows.
- Driveway (one car): `3.0–3.6m (300–360cm)` wide; keep clear of foyer swing and garden edging.
- Pedestrian path to entry: `1.0–1.2m (100–120cm)` preferred; gate/post widths checked against driveway.

## 6. Pre-output checklist

- Every number has a unit; persisted values are cm integers.
- Plot, built-up, clear, and room areas are labelled and computed per §1/§4.
- No occupied room exceeds `15m` dim, `60m²`, or preferred `3:1` aspect without a flagged clarification.
- Footprint sized to programme, not automatically to plot; `0` setbacks disclosed if generator-used.
- Doors/windows use `widthCm + t` and fit their host wall without corner clash.
- Fixtures/furniture from §5 fit inside clear dims with circulation, not just rect dims.
- Any implausible magnitude (plot `>60m`, room `>15m`, bedroom `1200m`) was clarified, not built literally.
