# src/materials: procedural PBR material library

GLBs have no UVs or textures, only palette material names and COLOR_0 = (AO, edge wear, cavity dirt). This module turns
those names into finished materials: GPU-generated tileable PBR sets, triplanar projection, chips / scratches / rust /
grime from the vertex masks, plus the special looks. Everything is a stock `MeshPhysicalMaterial` patched through
`onBeforeCompile`, so three's lights, shadows, fog, env maps and tone mapping apply as usual.

## Use

```ts
const materials = createMaterialLibrary();            // once
materials.update(dt);                                 // every frame
materials.apply(root, { signatureColor: '#ff9a30' }); // swap a GLB's materials by name (AssetStore already did this once)
materials.get('plate_floor');                         // shared material; never mutate it
materials.variant('emissive_primary', { emissive: '#f40', emissiveIntensity: 3 });
materials.uniforms.powerLevel.value = 0.4;            // light_strip / screen dim and flicker
materials.setWind(1, 0.4, 0.6, 0.3);                  // foliage and bark sway (direction x/z, strength, turbulence)
materials.addImpulse(x, z, radius, 1);                // a blast whips nearby foliage (4 at a time)
await materials.prewarm(renderer, scene, camera);     // compile behind the loading screen
```

`apply()` may be called again on a clone (e.g. for its signature colour): `hull_accent` takes it as paint and
`emissive_primary` as glow. Variants are cached per colour.

**Projection space.** Moving parts must use object space, static scenery world space (so 200 identical deck tiles show
one continuous surface). `apply()` decides in this order: `opts.space`, then `userData.evSpace` ('object' | 'world') on
the node or an ancestor, then animated rig names (yaw, pitch, barrel, spin, anim_, glow, body, head, leg_, ...), then
the palette default. AssetStore tags towers, enemies, drones, projectiles and ember cores as 'object'. When moving any
other prop, or instancing one that moves, ask for `get(name, { space: 'object' })`.

A third space, `rigid`, sticks to the object like `object` but keeps the pattern's size in metres however much the
instance is scaled (asteroids: `get('basalt', { space: 'rigid' })`). The `tinted` twin that static scenery is drawn with
does the same and seeds its pattern by place, so re-packed instances keep their look.

**Vertex masks** need a vec4 `color` attribute; without one a mesh renders unworn (AO 1). For procedural geometry use
`bakeVertexMasks(geometry)`. AssetStore widens vec3 exports.

## Glow and status FX without extra materials (instancing.ts)

Two vertex attributes drive an "FX twin" of any library material: `aEvFx` = (flash, dissolve, packed tint, cloak) and
`aEvGlow` = emissive gain (1 = default, 0 = dark, above 1 = overdriven).

```ts
// towers, glow* parts, the Hearth: one handle per object, no new materials or programs
const tower = attachObjectFx(root);
const coil = attachObjectFx(root.getObjectByName('glow_ring')!);   // whole tower first, parts after
coil.glow = 0.3 + charge * 2;  tower.flash = 1;  tower.dissolve = 0.4;  tower.tint = packTint('buffed', 0.6);

// enemies: one row per instance
const fx = createInstancedFx(instancedMesh);          // after the material is assigned
fx.set(i, { flash: 1, dissolve: 0, tint: packTint('elite', 0.8), cloak: 0, glow: 1 });
fx.commit();                                          // once per frame
```

- A part attached separately leaves the whole-object handle; drive both when flashing the whole tower.
- Dissolve and cloak use discard, so they work in the opaque pass; shadows dissolve and fade with them.
- `TINT` indexes `uniforms.tintPalette` (slot `custom` is free). `uniforms.dissolveColor` / `flashColor` are global.
- Wrapped geometries share GPU buffers with the source: dispose the wrapper together with its mesh (never while others still update the shared buffers).
- `materialTwin(mat, 'instanced')`: use it when the same library material is drawn by plain and by instanced meshes, or three
  looks the program up again at every switch.
- World-space materials seed their variation from the instance position, object-space ones from `gl_InstanceID`: instances of the
  latter must keep their slot.
- Building meshes by hand (not through `apply()` or the FX helpers) with foliage or bark: set
  `mesh.customDepthMaterial = (mat.userData.ev as EvMaterialInfo).shadowMaterial()` so shadows sway too.
- Directional and spot shadows only; point-light shadows ignore wind, dissolve and cloak.

## Many materials in one draw (composite.ts)

`mergeComposites(parts)` joins the parts of a model whose palette materials run the same shader with other numbers. The numbers
sit in a data texture (one row per material), the texture sets in an array texture, and the vertex attribute `aEvMat` picks the row.
The surface code is the library's own, rewritten by `compositeSurface()` in `shader/patch.ts`: a new `#if EVM_FEATURE` block needs
its feature listed in `FAMILY_FEATURES` there. Two families: `hard` (paint, metal, lamps, screens) and `flora` (leaves, bark, moss,
glow caps, dark rock). Glass, ice, snow, basalt, solar cells stay separate draws. For per-object FX ask a `hard` material for `composite(undefined, true)`: same table, FX attributes and clear coat (towers).
Parts below a `spin*` node keep turning (`PartSpin`: fans go round, slow parts sway because their shadow is baked).
Pass `groupAttribute: 'aEvMat'` to `requestLods`, so every material keeps its outline.

## Files

`palette.ts` (all looks as data; tune here), `composite.ts`, `gen/` (texture sets), `shader/` (vertex, fragment, shadow, patch),
`instancing.ts`, `vertexMasks.ts`, `studioEnv.ts` (neutral env map for dev pages).
To add a material: one entry in `palette.ts`; to add a surface: one entry in `gen/surfaces*.ts`.

## Dev page

`/dev/materials.html`: `?group=tech|chorus|env`, `?only=a,b`, `?view=tex|floor|fx`, `&power= &wind= &zoom= &t=`.
