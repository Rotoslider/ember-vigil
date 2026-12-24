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
