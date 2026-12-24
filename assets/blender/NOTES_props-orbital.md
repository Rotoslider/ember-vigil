# Orbital props (assets/blender/props/orbital.py, helpers in _props_orbital_kit.py)

Rebuild one: `.tools/blender/blender -b --python assets/blender/props/orbital.py -- --only solar` (20-90 s).

| GLB | Tris | Notes |
|---|---|---|
| prop_orbital_solar | 10,082 | 14 m wide, 41 m span: two folding wings on a rotary joint. Origin = mast axis, 1.5 m of pedestal below it |
| prop_orbital_hull_module_a | 15,864 | laboratory, axis X, origin at centre |
| prop_orbital_hull_module_b | 14,486 | airlock node with cupola, axis X, origin at centre |
| prop_orbital_boom | 8,098 | stands on z = 0, the game flips it to hang; spigot reaches z = -1 into the truss |
| prop_orbital_clamp | 6,786 | faces -Y; U-brackets at x = +-2.25 fit the keel columns at the game's 0.8 scale |
| prop_orbital_asteroid_a / _b / _c | 2,200 / 1,900 / 1,500 | centred on the origin because they tumble; ~260 instances |

- The brief says `prop_orbital_module_a/_b`; the game (biomes.ts, manifest.ts) looks for `prop_orbital_hull_module*`, so that name is used.
- Origins follow src/world/terrain/orbital.ts, so all but the clamp warn "lowest point is not z = 0". That is intended.
- Asteroids export `evSpace: object`; without it the world-space rock texture swims while they tumble.
- Lib traps: `lathe` caps an open profile with a disc (use `ring()` in the kit), `tapered_box` is centred on `loc`,
  `piston` / `warning_light` cost 850 / 400 tris (kit has `ram` / `beacon`).
- `metal_bare` rails on a sunlit hull bloom like neon tubes; use `metal_dark`.
