# kit-floors running log
- floors.py + _kit_floors_util.py. DONE v2 (exported, seen in the game): kit_floor_path, kit_floor_open, kit_floor_plain_a, kit_floor_plain_b, kit_pad_build.
- exported v1 of edge_straight, edge_corner_out/in, railing, ramp, pillar, underside, light_post; next: in-game review, kit_assembly preview
- fixed: plate tops detached from rims so the engine LOD (3.5 cm error at gameplay distance) does not smear shading; re-exported all
- DONE: all 13 GLBs + assets/previews/kit_assembly.png final. Checked in platform.html (verdant, dunes, glacier) and viewer.html.
- Known: pad_build is 1,628 tris (target 1,500); edge_corner_in reaches 2.86 m on purpose (knee plate over the skirt junction);
  "negative volume" warning on light_post comes from open shells, not flipped normals; plain_a/b only seen in viewer.html, not placed on the sample map.
