# src/assets: GLB store

```ts
const assets = createAssetStore(materials);
await assets.preload(names, (done, total) => ...);   // 8 at a time, duplicates ignored
const obj = await assets.load('tower_sentry_mk1');   // fresh clone: shared geometry and materials, own transforms
assets.has('tower_sentry_mk1');                      // true once attempted and found
const { present, missing } = await assets.manifest();// HEAD probes of every expected model, nothing downloaded
```

- `load()` never rejects. A missing or corrupt GLB gives a labelled placeholder (`userData.placeholder === true`) that
  carries the usual rig nodes (yaw, pitch, muzzle1, fx_main / body, hit_center, core_anchor). Corrupt files also warn.
- glTF extras arrive in `node.userData`; the model root's extras are copied to the returned object.
- GLTFLoader strips dots from node names: Blender's `base.001` is `base001`. Materials keep theirs; the library ignores
  the suffix. A mesh with several materials becomes a group named after the node, one child mesh per material.
- `template(name)` is the cached original (read-only), useful for pulling geometry into InstancedMesh.
- A failed lookup is cached too: reload the page after a new model lands.
- `EXPECTED_MODELS` in `manifest.ts` is the list. Prop spellings are a guess at what the artists will use.

`/dev/viewer.html` without parameters lists what exists; `?model=a,b&spin=1&zoom=2&rig=1&sig=%23ff9a30` shows models,
`?all=towers` a whole family. Tests: `npx vitest run src/assets`.
