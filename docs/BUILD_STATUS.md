# SpaceForge Build Status — 2026-12-14

## Repository state

| Item | Status |
|---|---|
| Repository | `4shil/SpaceForge` (github.com/4shil/SpaceForge) |
| Default branch | `main` @ `17f7f39` (PR #12 merge) |
| Working branch | `feat/internal-mcp-designer` |
| Working tree | Clean, in sync with `origin/feat/internal-mcp-designer` |
| Dev server | Running at http://localhost:5173 (local machine only) |

## Commits on this branch (not on main)

| Commit | Picks up |
|---|---|
| `e9dbffa` | Geometry ceilings, cm normalization, unit-aware validation, `layoutQuality` validator |
| `11902e0` | 11-file architectural knowledge + adaptive loader (later superseded, see below) |
| `f964474` | Loopback custom-provider exception, blank-reply synthesis, submit-schema guidance |
| `cc0636d` | Programme-weighted subdivision + footprint-from-programme envelope |
| `1e77961` | `docs/AI_FUNCTIONS.md` (1,952 lines) + PROGRESS notes |
| `cba7de6` | **Internal MCP designer**: `internalMcp.ts`, `designCommands.ts`, root `INSTRUCTIONS.md`, `sceneScreenshot.ts`, UI apply path |
| `d18420e` | Removed local ML service, legacy chat tools, 11-file knowledge system |

## Pull requests

| PR | Title | State |
|---|---|---|
| [#13](https://github.com/4shil/SpaceForge/pull/13) | Enhance SpaceForge with Adaptive Architectural Intelligence… | Open (superseded approach; do not merge as-is) |
| [#14](https://github.com/4shil/SpaceForge/pull/14) | Simplify SpaceForge AI with Internal MCP and Direct Architectural Design | **Open — current** (54 files, +6,343 / −1,442 vs main) |

Neither PR is merged. Merging #14 also merges the earlier architectural-intelligence stack it is based on.

## Verification (last full run, this machine, Node 26)

| Check | Result |
|---|---|
| `npm run check` (svelte-check) | ✅ 0 errors, 0 warnings |
| `npm test` (Vitest) | ✅ 2,249 tests / 232 files passed |
| `NODE_ENV=production npm run build` | ✅ Pass |
| Browser: `spaceforge-generation.spec.ts` | ✅ 1/1 |
| Browser: `spaceforge-ai-assistant.spec.ts` | ✅ 1/1 (spec repaired for pre-existing PR #12 flow drift) |
| Known flake | `assistant-shares.test.ts` failed once under parallel full-suite load; passes isolated and on re-run |

## Live AI verification (budget 7/7 exhausted, local SubQ proxy)

| Test | Result |
|---|---|
| Complete 3-bed house (via app chat → MCP) | ✅ 1 `apply_design`, 72 ops; offline re-apply: 8 rooms, all reachable |
| Kitchen (direct-proxy diagnostic) | ⚠️ Valid tool call emitted; not applied through app |
| L-shaped home with courtyard (×2) | ❌ Client timeouts; no design captured |
| Villa with road/parking/garden | ⏸ Not run (budget exhausted) |
| Traditional Kerala narrow-plot home | ⏸ Not run (budget exhausted) |

Root cause found for early truncations: proxy streams hidden `reasoning` deltas (8,342 tokens for a kitchen) that consumed the old 8,192 output cap before the tool call completed. Caps raised (validation: 65,536 output tokens / 600 s timeout). **In Settings → AI → Advanced limits, raise output tokens (≥32,768) and timeout (600 s) before designer prompts.**

## What works today

- Natural-language prompt → one batched MCP `apply_design` → validated native geometry in the editor (one undo step, Ctrl+Z reverses).
- Modifications via follow-up prompts (revision-checked; unrelated geometry preserved).
- Optional "Review visually": captures the real rendered plan and sends it for correction ops.
- Manual Generate tab (deterministic solver), Scan (external-AI extraction), editor, 3D viewer, import/export: preserved.
- Local ML service: fully removed (external inference only).

## Known limitations / not yet verified

- L-shape, villa/site (roads/parking), and Kerala prompts unverified live — need a fresh API budget.
- Roads/paths are existing catalog furniture symbols (`driveway`, `path_straight`, `car_sedan`, lawns), not polygon surfaces.
- Derived rooms get generic names (`Room 1`…); no room-labelling op yet.
- Server dry-run remains lossy for a few fields (wall endpoint heights, custom-model furniture refs); client apply is atomic regardless.
- Deferred QA minors: per-iteration token-accounting edge cases, visual-review attachment replacement/size caps, unbounded rotation/scale op fields.

## Reliability round update (2026-12-14, no live calls)

- Official SubQ API: `reasoning_effort` = `low|high|max` (default `high`, cannot be disabled);
  reasoning tokens bill as output. Our client already sends `low` for native SubQ — now also
  precisely scoped to Savant-named models via proxies (never Snap/generic models), consistent
  in streaming and connection-test paths, unit-tested.
- Local proxy comparison (metadata only): reports `thinkingEffortSupported:false` for
  `subq/*` entries; live streams earlier showed reasoning unchanged with `low` sent —
  proxy appears to ignore the parameter. Whole-house latency on this proxy remains
  provider-bound; scoped designs complete quickly.
- Prompt trim: duplicated capabilities summary removed from the system prompt; compact-command
  directive added (short ids, omit defaults). Defaults raised to 8,192 output tokens / 180 s.
- Offline: 2,282 tests pass, build passes. **3-call live verification (house, L-shaped with
  parking/garden, visual correction) awaits explicit budget authorization — none spent.**

## Next steps

1. Review and merge [PR #14](https://github.com/4shil/SpaceForge/pull/14) (supersedes PR #13), or close #13 explicitly.
2. With a fresh live budget: run L-shape, villa/site, and Kerala prompts through the UI and inspect rendered 2D/3D output.
3. Optional follow-ups: room labelling op, polygon site surfaces, offline chat-route mocked-provider test.
