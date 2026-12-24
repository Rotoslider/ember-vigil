# render — running log
- done: all brief must-haves; dev page; 6 look rounds; functional checks (rig input, transitions, tiers, postfx, resize); 4K bench; tests; README.
- in progress: nothing.
- optional next: TAA; retune presets against the real world/terrain art once it lands (`SKY_LOOKS` in atmosphere.ts).

## Look-dev pass (atmosphere, terrain palettes, platform, effects, framing)
- done: distance fog starts behind the focus distance (`FOG_CLEAR` in Engine.ts, `MISC.y` in globals.ts) and saturates (`FOG_SOFT` in
  atmosphere.ts); mission framing fits the real silhouette (src/game/mission/camera.ts); darker terrain palettes; muted structure blocks
  (`MUTED` in platform/materials.ts); lighter explosion smoke; enemy light pools (feedback/enemyGlow.ts); darker planet and nebula.
  Also: ring in the signature colour under every tower (feedback/enemyGlow.ts), softer beacon/stasis rings, the feedback ground sampler
  drops effects past the deck edge onto the terrain, less volumetric haze in storm/dusk/ashfall, planet lit and always on in orbit.
- checked: five biomes at gameplay and hero cameras; night, aurora, blizzard, dusk on glacier; storm, dusk, night, rain on verdant.
- next: enemy rim light in the chitin material; caldera maps with an explicit fogDensity (generated skirmishes) still look milky.

## Performance pass (tools/perf.mjs, lod/, warm.ts, world/staticMeshes.ts, terrain/scatter.ts, view/shared/rigTexture.ts)
- done: benchmark; LODs for towers, enemies, actors, props, kit; tiled terrain, liquid, fog; chunked cover; baked static shadows; adaptive
  cascade count and tight caster culling; packed point lights with a real loop; fixed light count per tier; off-stage shader compiling.
- open: verdant ultra is at the 6 M line and 50-100 calls over 700 since the prop GLBs landed (each has 4-8 materials: joining materials in
  the GLBs is the lever); high and medium sit above their triangle targets; JS is above 6 ms because of three's submission cost per draw.
- next: timings on an idle machine; far cascades every second frame; props of one variant could share draws across their three detail bands.

## Visual polish pass (materials/composite.ts, overlays.ts, enemyGlow.ts, vfx library, mission/camera.ts)
- done: overlapping shield domes merge into one shell (enemies/overlays.ts `mergeShells`); ripples run along the lattice; bubbles and
  ground pools of a packed group share their light; bursts on one spot dim each other (`VfxSystem.crowd`). The solid pink disc was
  the hexers' jam pulse plus oversized ground glows (`SHOCK_T`, `GROUND_GLOW_T`), not the enemy pools.
- done: explosions, flames, beams, rings and lightning retuned so that a blast clips for about two frames up close.
- done: `lamp_warm`, `moss`, `fungus`, bluer `solar_cell`; asteroids use the `rigid` projection (their pattern used to swim while they
  tumbled); object-space patterns on scaled scenery keep their size in metres.
- done: opening shot keeps gates and Hearth clear of the HUD (mission/camera.ts `PANELS`; framing.test.ts checks all 13 maps). When the
  HUD layout changes, `PANELS` has to follow.
- done: generator fans turn, the comms dish sways (both in the vertex shader, no extra shadow work). The dropship has no moving nodes.
- draw calls, `node tools/perf.mjs`, ultra 2560x1440, ~137 enemies, 31 towers (triangles in millions):

  | biome | calls before | calls after | triangles before | triangles after |
  |---|---|---|---|---|
  | verdant | 787 | 686 | 6.11 | 5.97 |
  | glacier | 738 | 674 | 4.13 | 3.99 |
  | dunes | 717 | 642 | 4.62 | 4.46 |
  | caldera | 715 | 657 | 4.55 | 4.41 |
  | orbital | 588 | 502 | 3.62 | 3.38 |

- GPU time before / after was within the noise of the shared machine; not measured on an idle one.
- next: towers are the largest block left (166 calls): the same composite with per-object FX would cut them to about 40; the Hearth and
  portals (41 calls) could join their materials too. Verdant is close to the 6 M triangle line (peak frames reach 6.07 M).

## Readability pass (platform/procLow.ts, centreline.ts, enemies/overlays.ts `declutter`, hud alerts, stakes.ts, towers/batch.ts)
- done: structure cells touching a walkable cell (edge or corner) carry low pieces only (`procLow.ts`, at most 1.2 m); blocks under 4 m in
  the second row, tanks, masts and stacks behind. No tall lamp post on the rim of a path: knee-high `path_light` there, with
  its real light placed 3.4 m up so the lane is lit as before. readability.test.ts checks all 13 maps.
- done: one chevron line per lane, on its centre line, one mark every 4 m; half brightness unless a tower is being placed
  (`showBuildGrid` drives `Guides.setFocus`). The way in wins where in and out share a lane. There is no route-preview key in the game.
- done: bars claim screen space by rank and the rest of a packed group fades out; small kinds get short thin bars; elites, bosses and the
  unit under the pointer (`EnemyViewQuery.setFocus`) always show.
- done: two alerts at most plus "+n", older ones leave sooner; the latest danger alert is never pushed out. The top bar kept its
  size, so `PANELS` in mission/camera.ts is unchanged.
- done: a lost core pulses the red vignette, the screen flash is gone; at defeat the camera goes to the exit the last core left by.
- done: lightning is key light with shadows, hardly any ambient, and the sky capture leaves the flash out (it used to stay in the
  ambient light until the next capture, which was the milky look).
- done: far away (from 38 m, full at 105 m) chitin gets a pale rim and ground pools keep a least size on the screen.
- done: towers draw through the FX version of the `hard` composite. `node tools/perf.mjs`, ultra 2560x1440, 31 towers:

  | biome | calls before | calls after | triangles before | triangles after (peak) |
  |---|---|---|---|---|
  | verdant | 686 | 539 | 5.97 | 5.91 (6.00) |
  | glacier | 674 | 529 | 4.00 | 4.11 (4.26) |
  | dunes | 642 | 495 | 4.46 | 4.44 (4.59) |
  | caldera | 659 | 514 | 4.41 | 4.42 (4.61) |
  | orbital | 503 | 358 | 3.39 | 3.54 (3.66) |

  Towers in the main view: 166 calls before, 23 after. The after runs held up to 13 more enemies (135-148 against 135). GPU time and fps
  were taken on a heavily loaded machine and say nothing either way.
- next: verdant still peaks at the 6 M line; its terrain (154 calls, 2.6 M triangles) is the place to look.
