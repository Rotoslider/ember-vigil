# vfx — particles, beams, lightning, decals, weather

```ts
import { createVfx, FX_IDS, FX_RADIUS } from '../vfx';
const vfx = createVfx(engine);            // VfxApi (src/core/engine.ts) + extensions below
engine.onUpdate((dt) => vfx.update(dt));  // allocation-free; game-time dt so FX follow pause / speed
vfx.burst('explosion_large', pos, { scale: wantedRadius / FX_RADIUS.explosion_large });
const l = vfx.loop('flame_scorch', muzzle, { dir }); l.setDirection(d); l.setIntensity(0.5); l.stop();
const b = vfx.beam('lance', from, to); b.set(from, to2, 1); b.stop();   // pair with loop('lance_impact', to)
```

- `scale` multiplies sizes, speeds and radii. `color` replaces the colour of the tinted layers (fire, smoke, and the
  violet half of Chorus effects keep their authored colours).
- `FX_LOOP_IDS` must go through `loop()`; everything else through `burst()`. `dir` is the emission direction
  (orbital_lance: horizontal strike line, 26 m long at scale 1; without `dir` it strikes one point).
- `mortar_trail`, `missile_trail`, `core_trail` own a ribbon: call `setPosition` every frame.
- Effects flash lights, shake the camera and pulse post FX by themselves (`cameraFeedback: false` disables shake/post).

Extensions over `VfxApi`: `loop()` returns `VfxLoopHandle` (`setDirection`, `setScale`, `setPosition`, `setIntensity`),
`setGroundSampler((x,z)=>y)` (**call this once terrain exists**, otherwise ground = min(y, 0)), `snapWeather()`,
`stats()`, `textures`. Exports: `FX_IDS`, `FX_LOOP_IDS`, `BEAM_IDS`, `DECAL_IDS`, `FX_RADIUS`.

## How it works
- `particles.ts` — stateless GPU particles: 20 floats written at spawn into a ring buffer (65 536 per layer), all motion,
  curves, bounce, curl noise and lighting in the shader. 3 draw calls: back (smoke), front (fire/sparks), distort.
  Per-type parameters live in a float texture. Additivity is a curve, so fire cools into smoke.
- `atlas.ts` — 4096² 8×8 atlas (alpha, detail/heat, normal xy; 32-frame flame flipbook), noise texture, 3D curl field.
- `lines.ts` lightning / ribbons / tracers · `beams.ts` · `ground.ts` shockwaves + decals · `lights.ts` 64 virtual lights
  mapped onto 8 real ones (strongest win; count constant so no shader recompiles) · `text.ts` · `weather.ts`.
- `library/` — `types.ts` is the palette of particle types, `combat|units|world.ts` the effects (declarative
  `EffectDef`, see `defs.ts`). Limits: 20 rate emitters, 4 periodic bolts, 4 loop lights per effect; ids starting `_` are internal.
- Tuning rule: additive layers stack to white under bloom — keep `add` ≤ 0.5 after the first 20 % of life and ramp
  intensity ≤ ~4 for anything emitted densely.

- Crowding: large additive sprites (`GLARE_SPRITES`) and shockwaves of separate bursts dim each other when they burn on the
  same spot (`VfxSystem.crowd`), so 13 jam pulses read as a strong one. Sheets within one burst are never dimmed.
- The deck is dark (radiance about 0.1): ground pools above 1 become a flat disc of paint. A flash may clip for two frames.

- Pause (`update(0)`): everything stands still, except what was let go during the pause. A stopped loop with its particles,
  bolts and light, and a stopped beam, fade in real time (`engine.elapsed`), so nothing hangs over a tower that was sold.
- Wind: call `setWeather(kind, intensity)` without the third argument and it is the environment's `windDir × windStrength`.
  An explicit wind is a full vector (length = strength) and turns that off for good.
- Decals with `life: 0` never fade and have their own 48 slots; the other 720 are a ring that overwrites the oldest.

## Dev page — /dev/vfx.html
`?fx=<id>` · `?all=1` · `?weather=<kind>` · `?demo=beams|lightning|tracers|decals|text|stress|battle` · `?atlas=c`; options in
`src/dev/vfx.ts`. For exact frames: `--eval "__dev.solo('explosion_large'); __dev.advance(0.35)"`.

## Limitations
- Decals and shockwaves are flat quads: they do not drape over slopes or steps. No particle sorting inside a layer.
- Lit smoke takes sun + ambient + 4 flash lights but no shadows.
