# kit-blocks running notes

- kit_block_a..f exported (5.8-7.8k tris each, 10-12 materials = draw calls per block). Checked in the viewer and in /dev/world.html.
- `kit/_kit_blocks_common.py`: low-triangle helpers (skid, louvre, fan, cabinet, ladder, flange), `slim()` (folds palette slots, KIT_PROFILE=1 lists the costliest pieces)
  and `check_normals()`: ray test for back-facing surfaces. `lathe(cap=False)` recalculates normals and can flip an open bowl; Cycles hides it, the engine culls it.
- kit_block_f stack mouths equal the stand-in's VENT_STACK_TOPS, but assemble.ts only adds steam anchors when the block is NOT a GLB, so steam is off with this model.
- The engine flattens kit GLBs, so `spin_fan` on block a does not turn in the game.
