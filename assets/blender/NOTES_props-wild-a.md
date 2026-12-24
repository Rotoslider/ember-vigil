# props-wild-a: verdant + glacier props

Scripts: `props/verdant.py`, `props/glacier.py`, shared builders in `props/_props_wild_a_kit.py`. Rebuild one: `-- --only tree_a`.

| Model | Triangles | | Model | Triangles |
|---|---|---|---|---|
| prop_verdant_tree_a | 12,078 | | prop_glacier_spire_a | 3,141 |
| prop_verdant_tree_b | 12,816 | | prop_glacier_spire_b | 3,171 |
| prop_verdant_fern | 1,548 | | prop_glacier_spire_c | 2,822 |
| prop_verdant_vine_arch | 13,290 | | prop_glacier_rock_a | 2,163 |
| prop_verdant_spore_pod | 3,894 | | prop_glacier_rock_b | 2,194 |
| prop_verdant_rock_a | 2,871 | | prop_glacier_rock_c | 2,132 |
| prop_verdant_rock_b | 2,914 | | prop_glacier_wreck | 11,575 (13 materials) |
| prop_verdant_rock_c | 2,851 | | prop_glacier_arch | 6,614 |

- `prop_glacier_ice_arch.glb` is a copy of `prop_glacier_arch.glb`: `biomes.ts` only looks up the former. Add the short name there, then drop the copy.
- Plants use only bark / foliage / bio_glow, which share one wind bend. Any other material on a tall plant tears away from it in the wind.
- `paint(obj, dirt=, ao=)` biases the baked masks. Dirt turns bark near-black (cap crowns) and ice frosty (tips). It works by wrapping
  `lib.pipeline.bake_vertex_colors` from the kit; nothing in `lib/` changed.
- Lib quirk: `shade(o, 180)` does not clear sharp edges set by an earlier `shade()`. Set `o['_smooth']` before `decimate()`.
- Geometry reaches 0.2-0.5 m below z = 0 (vine arch 1 m) so nothing floats on slopes.
