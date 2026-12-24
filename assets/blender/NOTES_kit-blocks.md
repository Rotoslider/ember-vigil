# kit-blocks running notes

- kit_block_a..f exported (5.8-7.8k tris each, 10-12 materials = draw calls per block). Checked in the viewer and in /dev/world.html.
- `kit/_kit_blocks_common.py`: low-triangle helpers (skid, louvre, fan, cabinet, ladder, flange), `slim()` (folds palette slots, KIT_PROFILE=1 lists the costliest pieces)
  and `check_normals()`: ray test for back-facing surfaces. `lathe(cap=False)` recalculates normals and can flip an open bowl; Cycles hides it, the engine culls it.
- kit_block_f stack mouths equal the stand-in's VENT_STACK_TOPS, but assemble.ts only adds steam anchors when the block is NOT a GLB, so steam is off with this model.
- The engine flattens kit GLBs, so `spin_fan` on block a does not turn in the game.
- prop_shared_crate_a / crate_b / barrels / dropship / dish exported (1.9k / 2.9k / 3.9k / 20.7k / 19.4k tris). Crates, barrels and dropship checked in the world view.
- prop_shared_dish is NOT picked up by the game: src/world/terrain/biomes.ts looks for prop_shared_comms_dish, prop_comms_dish and landmark_comms_dish. Add 'prop_shared_dish' there.
- `panels()` in props/shared.py: hull skin from quads, about 20 triangles a plate; quads must be counter-clockwise from outside or the plates come out inside out (dark).
