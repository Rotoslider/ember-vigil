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
