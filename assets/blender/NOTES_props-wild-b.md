# props-wild-b (dunes, caldera) - notes

Scripts: `props/dunes.py`, `props/caldera.py`, helpers `props/_props_wild_b_common.py`. All 14 GLBs are finished and exported.

- **Rocks** (`sculpt`): a numpy distance field (beds, blocks, joints, cracks, talus) meshed by Blender's bundled OpenVDB, smoothed, then
  decimated to budget. Only the largest island is kept, so nothing can float. Bottoms are open and run 0.3-0.55 m below z = 0 on purpose: the
  engine sets props on slopes (the validator's "lowest point" warning is expected).
- **Lava** (vent, slag): a second smooth `lava_glow` surface just under the crust; wherever a crack is carved deeper than that it shows.
  The engine's lava material is mostly dark crust, so openings must be wider than the Blender preview suggests.
- **Basalt**: relaxed Voronoi cells, not a hex grid; faces buried between neighbours are not built.
- **`ship()`** wraps `lib.finish` with wear / cavity ranges for metre-sized forms (lib defaults give rocks no edge wear) and a `soot` floor in
  the dirt channel: without it basalt props read far too pale beside the caldera terrain.
- **Name mismatch**: `src/world/terrain/biomes.ts` does not look for `prop_caldera_basalt_a/_b/_c`; add `'prop_caldera_basalt'` to the
  `columns` rule's `glb` list or the game keeps its stand-in.

- `prop_caldera_basalt_a` - 2,408 triangles
- `prop_caldera_basalt_b` - 3,053 triangles
- `prop_caldera_basalt_c` - 3,605 triangles
- `prop_caldera_vent` - 6,646 triangles
- `prop_caldera_slag` - 4,598 triangles
- `prop_caldera_shard_a` - 3,089 triangles
- `prop_caldera_shard_b` - 2,554 triangles
- `prop_dunes_mesa_a` - 6,023 triangles
- `prop_dunes_mesa_b` - 6,357 triangles
- `prop_dunes_mesa_c` - 6,148 triangles
- `prop_dunes_coral_a` - 5,599 triangles
- `prop_dunes_coral_b` - 6,000 triangles
- `prop_dunes_rib_arch` - 8,563 triangles
- `prop_dunes_pillar` - 5,324 triangles
