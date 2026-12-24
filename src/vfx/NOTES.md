# vfx — running log
- DONE: all brief must-haves (particles, beams, lightning, tracers, ribbons, shockwaves, decals, text, weather, lights, all FX ids),
  library test, README, dev page; five look-and-improve rounds with contact sheets (__dev.solo / __dev.advance).
- Fixed on resume: MAX_RATE too small for orbital_lance; ParticleMesh.flush lost data when update() ran more than once per render;
  over-white fire, rock-like smoke normals, lava-bright craters, pink fire tint, ground-ring z-fighting, hard glow/ground cuts, NaN-safe discards.
- Watch: one all-white capture of impact_kinetic was seen once and never reproduced (12 s soak at 10 bursts/s clean).
- Ideas if time: decals draped on terrain, shadowed smoke, sorting inside the back layer.
