# Asset spec — Blender (Python) → GLB → engine

All 3D models are authored as **Blender Python scripts** (`assets/blender/**.py`), run headless,
and exported as GLB to `public/models/`. Scripts are the source of truth and are committed.
No downloaded models/textures. Shape comes from Blender; **surface detail comes from the
engine's material library** (triplanar procedural PBR keyed by material name), so no UVs or
image textures are required.

Blender: `.tools/blender/blender` (4.5 LTS, Cycles OptiX on the RTX GPU works headless).

```bash
.tools/blender/blender -b --python assets/blender/towers/sentry.py          # builds, exports, renders previews
```

Shared library: `assets/blender/lib/` (import via `sys.path.insert(0, <assets/blender>)`):
scene reset, primitives with bevels, boolean helpers, greeble/panel-line helpers, material
slots, vertex-color bake (AO + edge wear), GLB export, preview render (contact sheet).

## Conventions (hard rules)

- **Units**: 1 Blender unit = 1 m. Grid cell = 4 m.
- **Up/forward**: Blender Z-up; model **faces −Y in Blender** (→ +Z in glTF/three.js).
  Model origin = ground contact center (z=0 at the ground).
- **Apply all transforms & modifiers on meshes before export.** Node transforms that remain are
  only the *pivot placement* of animated nodes (location; rotation identity unless stated).
- Export: `export_format='GLB'`, `export_yup=True`, `export_apply=True`, vertex colors on,
  **no** animations, no cameras/lights, custom properties on (`export_extras=True`).
- **Smooth shading with weighted normals + real bevels** (2–3 segment bevels on hard edges; no
  razor-sharp 90° edges on anything bigger than a bolt). Hard-surface quality bar: layered
  forms, panel lines, vents, bolts, cables, hinges — greebles with purpose, not noise.
- **Vertex colors** (`COLOR_0`, linear): R = ambient occlusion (1 = open), G = edge wear /
  convexity (1 = exposed edge), B = cavity dirt (1 = dirty crevice), A = 1.
- **Triangle budgets** (after modifiers): tower 20–60k, small enemy 4–10k, medium 8–18k, large
  15–30k, boss 40–80k, kit tile 1–6k, prop 2–20k, landmark ≤ 80k.
- Name every object meaningfully; **one mesh object per animated part**; static geometry of a
  part should be joined into as few objects as there are materials.

## Material palette (assign by these exact names; engine swaps them)

Player tech:
`hull_primary` (painted armor, warm white), `hull_secondary` (painted armor, dark blue-grey),
`hull_accent` (tower signature color paint/stripe), `metal_dark` (gunmetal),
`metal_bare` (brushed steel), `metal_heat` (heat-blued/burnt steel for barrels, nozzles),
`copper` (coils, pipes), `rubber` (cables, bellows, tires), `ceramic` (insulators),
`carbon` (composite panels), `glass` (lenses, canopies), `glass_dark`,
`emissive_primary` (signature glow — engine tints per tower & pulses), `emissive_secondary`
(status/warning lights), `screen` (holo/display surfaces), `hazard` (yellow-black stripes).

Chorus (aliens):
`chitin_dark` (iridescent black-violet shell), `chitin_light` (bone-white ridges/claws),
`chitin_mid` (purple-brown leathery plates), `flesh` (soft joints, sacs),
`membrane` (translucent wings/sacs), `crystal` (resonant crystal — emissive, magenta/violet,
pulses), `crystal_core` (inner brighter core), `eye` (small emissive eyes).

Environment:
`concrete`, `plate_floor` (deck plating), `plate_trim`, `grating`, `pipe`, `rock`, `rock_dark`,
`ice`, `sand_stone`, `basalt`, `lava_glow` (emissive), `foliage_a`, `foliage_b`, `fungus` (violet cap skin), `moss` (matte, static), `bark`,
`bio_glow` (bioluminescent emissive), `snow`, `solar_cell`, `lamp_warm` (steady warm lens), `light_strip` (emissive, driven by
base power level), `ember` (the core itself — blazing emissive).

Each material in Blender should get a reasonable Principled BSDF look (base color, metallic,
roughness, emission) so previews read correctly; exact look is finalised engine-side.

## Towers — `public/models/tower_<id>_mk<1|2|3>.glb`

Footprint: fits a 3.4 m diameter circle (Mk III may reach 3.7 m). Height 2.5–7 m.
Node hierarchy (names are a contract; `*` = optional numeric suffix, multiple allowed):

```
tower_<id>_mk<n>            (root empty at origin)
├─ base                     static base/pedestal meshes (joined per material: base, base.001…)
└─ yaw                      empty/mesh; pivot on the vertical axis through origin; engine rotates around world-up
   ├─ (meshes that turn with the turret)
   └─ pitch                 pivot at the elevation hinge; engine rotates around its local X (Blender X)
      ├─ barrel*            parts that recoil along the fire axis (local −Y in Blender)
      ├─ muzzle*            EMPTY at each barrel tip, −Y (Blender) pointing out along the fire direction
      └─ …
├─ spin*                    continuously spinning parts; custom props: axis ("X"|"Y"|"Z" Blender local), speed (rad/s)
├─ glow*                    meshes using emissive_* whose intensity the engine animates (charge, firing)
├─ fx_*                     EMPTIES for effect anchors (fx_vent, fx_charge, fx_eject, fx_pad…)
└─ anim_*                   other code-driven parts; custom props describe motion:
                            {"motion":"slide","axis":"Z","dist":0.6} | {"motion":"hinge","axis":"X","angle":35}
```

Not every tower uses `pitch`/`barrel` (stasis, arc, beacon, quake, dronebay have none or use
`spin*`/`anim_*`), but every tower has `base` and at least one `fx_*` empty named `fx_main`
at its visual "action point". Drone Bay additionally exports `drone_warden.glb` (root, `body`,
`spin*` rotors, `glow*`, `tow_anchor` empty underneath).

## Enemies — `public/models/enemy_<id>.glb`

Rigid-segment creatures; the engine animates them procedurally and renders with instancing,
so **parts must be separate objects with pivots at joints, in a neutral standing pose**.

```
enemy_<id>                  (root empty at origin, ground contact at z=0, faces −Y in Blender)
└─ body                     main thorax/hull; pivot at its center of mass
   ├─ head                  pivot at the neck
   │  └─ jaw*               pivot at hinge; prop {"motion":"hinge","axis":"X","angle":25}
   ├─ abdomen / tail1 → tail2 → tail3   chain, each pivot at its joint (secondary motion)
   ├─ leg_<L|R><i>_a        upper leg segment, pivot at the HIP (i = 1 front … n rear)
   │  └─ leg_<L|R><i>_b     lower leg segment, pivot at the KNEE
   │     └─ leg_<L|R><i>_tip   EMPTY at the foot tip (rest position on the ground, z≈0)
   ├─ wing_<L|R><i>         pivot at wing root; prop {"motion":"flap","axis":"Y","angle":40}
   ├─ spin* / glow* / anim_*   as for towers
   ├─ core_anchor           EMPTY where a carried Ember core is held (required)
   └─ hit_center            EMPTY at the visual center of mass (required)
```

- Legs must be straight-ish two-segment chains (hip→knee→tip) so analytic 2-bone IK works;
  segment geometry runs along the line from its pivot to the child pivot.
- Sizes (body length): small ≈ 1.2–1.6 m, medium ≈ 2–2.8 m, large ≈ 3.5–4.5 m, huge ≈ 6 m,
  boss ≈ 8–10 m. Flyers are modelled at z=0 too (engine lifts them).
- Hover/fly types have no legs; add tendrils/fins as `tail*`/`anim_*`.

## Hearth, cores, portals — `public/models/`

`hearth.glb` (core housing, ~7 m footprint, open cage/pedestal with `core_slot_0..N-1` EMPTIES
in a ring (N=12, engine uses the first `coreCount`), `spin*` rings, `glow*`, `fx_main`),
`ember_core.glb` (≈0.8 m: `core` sphere with `ember`, counter-rotating `spin*` cage rings),
`portal_entrance.glb` (Chorus rift gate: alien crystal arch ~6 m wide, `fx_main`),
`portal_exit.glb` (variant), `projectile_shell.glb`, `projectile_missile.glb`, `drone_warden.glb`.

## Platform kit — `public/models/kit_*.glb` (cell = 4 × 4 m, origin at cell center, top surface at z=0)

`kit_floor_path` (walk-only deck: worn plating with tread and guide light strips),
`kit_floor_open` (walk+build deck: hex-socket plate with subtle emissive nodes),
`kit_pad_build` (raised 0.25 m armored build pad with socket ring + corner lights),
`kit_floor_plain_a/b` (filler deck variants), `kit_edge_straight`, `kit_edge_corner_out`,
`kit_edge_corner_in` (0.5 m skirt/trim pieces placed on the border of the platform; modelled
for the −Y edge of a cell), `kit_railing`, `kit_ramp` (4 m run, 1.5 m rise, rises toward +Y),
`kit_pillar` (support leg, 1 m tall segment, stackable), `kit_underside` (truss chunk),
`kit_block_a…f` (4×4 m "structure" cells: generator, tank cluster, container stack, pump
station, antenna relay, vent stack — 2–6 m tall), `kit_light_post`.

## Biome props — `public/models/prop_<biome>_<name>.glb`

verdant: glow-cap tree ×2, fern cluster, vine arch, spore pod, mossy rock ×3.
glacier: ice spire ×3, snow rock ×3, frozen antenna wreck, ice arch.
dunes: mesa rock ×3, rib-bone arch, dry coral tree ×2, wind-carved pillar.
caldera: basalt column cluster ×3, lava vent, slag heap, obsidian shard ×2.
orbital: solar array, hull module ×2, antenna boom, asteroid ×3, docking clamp.
shared: crashed dropship landmark, comms dish landmark, cargo crate ×2, barrel cluster.

## Preview / QA (every model)

Each script ends by exporting the GLB **and** rendering a contact sheet
`assets/previews/<name>.png` (front-3/4, side, top-down gameplay angle ~55°, detail close-up)
with the shared studio lighting, so the author (and the art director) can *look at it*.
Iterate until it clears the bar: strong silhouette from the gameplay angle, clear function,
layered detail, clean bevels, correct pivots, materials from the palette, no z-fighting, no
inverted normals, no floating parts.
