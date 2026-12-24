/**
 * Per-instance and per-object shader FX for library materials — without one material per object.
 *
 * Every library material has an "FX twin" (same look, compiled with EVM_FX) that reads two extra
 * vertex attributes:
 *
 *   aEvFx   vec4   x = hit flash 0..1
 *                  y = dissolve 0..1 (noisy erosion with a glowing edge; 1 = gone)
 *                  z = status tint, packed as  paletteIndex + amount  (see TINT / packTint)
 *                  w = cloak 0..1 (stippled shimmering transparency; works in the opaque pass)
 *   aEvGlow float  emissive gain (1 = palette default, 0 = dark, >1 = overdriven)
 *
 * • InstancedMesh (enemies): `createInstancedFx(mesh)` adds both as InstancedBufferAttributes.
 * • Ordinary meshes (towers, glow* parts, the Hearth): `attachObjectFx(root)` gives each mesh a
 *   shallow geometry wrapper that shares every vertex buffer with the source and carries ONE
 *   1-element instanced attribute pair. WebGL2 feeds element 0 of a divisor-1 attribute to
 *   non-instanced draws, so the shared material receives per-object values with no uniform
 *   traffic, no extra shader programs and no material clones — objects keep batching by material.
 */
import * as THREE from 'three';
import type { EvMaterialInfo } from './MaterialLibrary';

/** Indices into `materials.uniforms.tintPalette`. */
export const TINT = { elite: 0, slowed: 1, burning: 2, shocked: 3, marked: 4, enraged: 5, buffed: 6, custom: 7 } as const;
export type TintName = keyof typeof TINT;

/** Pack a palette index and an amount (0..1) into the aEvFx.z channel. */
export function packTint(tint: TintName | number, amount: number): number {
  const i = typeof tint === 'number' ? tint : TINT[tint];
  return i + Math.min(Math.max(amount, 0), 0.99);
}

/** The FX-capable twin of a library material (returns the input for foreign materials). */
export function toFxMaterial(material: THREE.Material): THREE.Material {
  const info = material.userData.ev as EvMaterialInfo | undefined;
  return info ? info.toFx() : material;
}

const twins = new WeakMap<THREE.Material, Map<string, THREE.Material>>();
/**
 * The same material under a second identity, for meshes of another kind (`tag`: instanced, tinted…). three keeps one
 * program per material: drawing plain and instanced meshes with the same object makes it look the program up again at
 * every switch. Uniform objects stay shared, so global effects reach the twin; later edits of the original do not.
 */
export function materialTwin<T extends THREE.Material>(src: T, tag: string): T {
  let m = twins.get(src);
  if (!m) {
    const made = m = new Map<string, THREE.Material>();
    twins.set(src, made);
    src.addEventListener('dispose', () => { for (const x of made.values()) x.dispose(); made.clear(); });
  }
  let t = m.get(tag) as T | undefined;
  if (t) return t;
  const keep = src.userData;
  src.userData = {}; // Material.copy() would push the library handles through JSON
  t = src.clone() as T;
  src.userData = keep;
  t.userData = keep;
  const s = src as T & { defines?: Record<string, unknown> };
  if (s.defines) (t as T & { defines?: Record<string, unknown> }).defines = { ...s.defines };
  // instances of static scenery are re-packed whenever the camera moves: seed their pattern by place, not by slot
  if (tag === 'tinted' && keep.ev) (t as T & { defines?: Record<string, unknown> }).defines!.EVM_PLACED = '';
  t.onBeforeCompile = src.onBeforeCompile;
  t.customProgramCacheKey = src.customProgramCacheKey;
  m.set(tag, t);
  return t;
}

function swapToFx(mesh: THREE.Mesh): void {
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(toFxMaterial) : toFxMaterial(mesh.material);
  const first = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  mesh.customDepthMaterial = (first?.userData.ev as EvMaterialInfo | undefined)?.shadowMaterial();
}

/**
 * A new BufferGeometry sharing all attribute buffers / index with `src` (no vertex data is copied
 * or re-uploaded). Dispose the wrapper together with its mesh: that also frees the shared GPU buffers, which is
 * harmless for other users (their vertex arrays keep the old ones alive, new users upload again), but do not do it
 * while buffers that change every frame are still in use elsewhere.
 */
export function shareGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.name = src.name;
  g.index = src.index;
  for (const name of Object.keys(src.attributes)) g.setAttribute(name, src.attributes[name]);
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.drawRange.start = src.drawRange.start;
  g.drawRange.count = src.drawRange.count;
  if (!src.boundingBox) src.computeBoundingBox();
  if (!src.boundingSphere) src.computeBoundingSphere();
  g.boundingBox = src.boundingBox;
  g.boundingSphere = src.boundingSphere;
  g.userData = src.userData;
  return g;
}

export interface FxValues {
  flash?: number;
  dissolve?: number;
  /** Packed tint — use packTint(). */
  tint?: number;
  cloak?: number;
  glow?: number;
}

// ───────────────────────────────────────────────────────────── instanced

export interface InstancedFx {
  readonly mesh: THREE.InstancedMesh;
  /** Raw per-instance data, 4 floats each: flash, dissolve, tint, cloak. Call commit() after writing. */
  readonly fx: Float32Array;
  /** Raw per-instance emissive gain. Call commit() after writing. */
  readonly glow: Float32Array;
  set(index: number, v: FxValues): void;
  /** Reset an instance to neutral (no flash/dissolve/tint/cloak, glow 1). */
  reset(index: number): void;
  /** Upload changes (cheap; call once per frame after all set() calls). */
  commit(): void;
}

/**
 * Make an InstancedMesh FX-capable: swaps its material(s) for FX twins and adds per-instance
 * attributes sized to the mesh's capacity. Safe to share source geometry between several
 * InstancedMeshes — each gets its own wrapper.
 */
export function createInstancedFx(mesh: THREE.InstancedMesh): InstancedFx {
  const cap = mesh.instanceMatrix.count;
  const fx = new Float32Array(cap * 4);
  const glow = new Float32Array(cap).fill(1);
  const aFx = new THREE.InstancedBufferAttribute(fx, 4);
  const aGlow = new THREE.InstancedBufferAttribute(glow, 1);
  aFx.setUsage(THREE.DynamicDrawUsage);
  aGlow.setUsage(THREE.DynamicDrawUsage);
  const geo = shareGeometry(mesh.geometry);
  geo.setAttribute('aEvFx', aFx);
  geo.setAttribute('aEvGlow', aGlow);
  mesh.geometry = geo;
  swapToFx(mesh);
  let dirtyFx = false;
  let dirtyGlow = false;
  return {
    mesh, fx, glow,
    set(i, v) {
      const o = i * 4;
      if (v.flash !== undefined) { fx[o] = v.flash; dirtyFx = true; }
      if (v.dissolve !== undefined) { fx[o + 1] = v.dissolve; dirtyFx = true; }
      if (v.tint !== undefined) { fx[o + 2] = v.tint; dirtyFx = true; }
      if (v.cloak !== undefined) { fx[o + 3] = v.cloak; dirtyFx = true; }
      if (v.glow !== undefined) { glow[i] = v.glow; dirtyGlow = true; }
    },
    reset(i) {
      fx.fill(0, i * 4, i * 4 + 4);
      glow[i] = 1;
      dirtyFx = dirtyGlow = true;
    },
    commit() {
      if (dirtyFx) { aFx.needsUpdate = true; dirtyFx = false; }
      if (dirtyGlow) { aGlow.needsUpdate = true; dirtyGlow = false; }
    },
  };
}

// ───────────────────────────────────────────────────────────── per object

export interface ObjectFx {
  /** Meshes driven by this handle. */
  readonly meshes: readonly THREE.Mesh[];
  flash: number;
  dissolve: number;
  /** Packed tint — use packTint(). */
  tint: number;
  cloak: number;
  /** Emissive gain for every emissive material under the root (1 = palette default). */
  glow: number;
  set(v: FxValues): void;
}

/**
 * Give a tower / part / prop its own FX values while it keeps using the shared library materials.
 * All meshes under `root` share one tiny attribute pair, so one handle drives the whole subtree;
 * call it on a single `glow*` mesh to animate just that part (a mesh keeps the innermost handle
 * it was attached with — attach the whole-tower handle first, part handles after).
 */
export function attachObjectFx(root: THREE.Object3D): ObjectFx {
  const fx = new Float32Array(4);
  const glow = new Float32Array([1]);
  const aFx = new THREE.InstancedBufferAttribute(fx, 4);
  const aGlow = new THREE.InstancedBufferAttribute(glow, 1);
  aFx.setUsage(THREE.DynamicDrawUsage);
  aGlow.setUsage(THREE.DynamicDrawUsage);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    // re-wrapping an already wrapped geometry is fine (attributes are simply replaced on a new wrapper)
    const geo = shareGeometry(mesh.geometry);
    geo.setAttribute('aEvFx', aFx);
    geo.setAttribute('aEvGlow', aGlow);
    mesh.geometry = geo;
    swapToFx(mesh);
    meshes.push(mesh);
  });
  const h: ObjectFx = {
    meshes,
    get flash() { return fx[0]; },
    set flash(v: number) { if (fx[0] !== v) { fx[0] = v; aFx.needsUpdate = true; } },
    get dissolve() { return fx[1]; },
    set dissolve(v: number) { if (fx[1] !== v) { fx[1] = v; aFx.needsUpdate = true; } },
    get tint() { return fx[2]; },
    set tint(v: number) { if (fx[2] !== v) { fx[2] = v; aFx.needsUpdate = true; } },
    get cloak() { return fx[3]; },
    set cloak(v: number) { if (fx[3] !== v) { fx[3] = v; aFx.needsUpdate = true; } },
    get glow() { return glow[0]; },
    set glow(v: number) { if (glow[0] !== v) { glow[0] = v; aGlow.needsUpdate = true; } },
    set(v) {
      if (v.flash !== undefined) h.flash = v.flash;
      if (v.dissolve !== undefined) h.dissolve = v.dissolve;
      if (v.tint !== undefined) h.tint = v.tint;
      if (v.cloak !== undefined) h.cloak = v.cloak;
      if (v.glow !== undefined) h.glow = v.glow;
    },
  };
  return h;
}

/**
 * Tiny self-contained demo used by /dev/materials.html?view=fx: a row of instanced blocks cycling
 * through flash / dissolve / tints / cloak, plus per-object glow on ordinary meshes.
 * Returns an update(elapsedSeconds) function.
 */
export function buildFxDemo(
  scene: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  materials: { body: THREE.Material; glow: THREE.Material },
): (t: number) => void {
  const COUNT = 8;
  const inst = new THREE.InstancedMesh(geometry, materials.body, COUNT);
  inst.castShadow = inst.receiveShadow = true;
  const m = new THREE.Matrix4();
  for (let i = 0; i < COUNT; i++) {
    m.makeRotationY(i * 0.7).setPosition((i - (COUNT - 1) / 2) * 2.6, 0, 0);
    inst.setMatrixAt(i, m);
  }
  scene.add(inst);
  const ifx = createInstancedFx(inst);

  const glowers: ObjectFx[] = [];
  for (let i = 0; i < COUNT; i++) {
    const mesh = new THREE.Mesh(geometry, materials.glow);
    mesh.position.set((i - (COUNT - 1) / 2) * 2.6, 0, 2.6);
    mesh.scale.setScalar(0.7);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    glowers.push(attachObjectFx(mesh));
  }
  const tints: TintName[] = ['elite', 'slowed', 'burning', 'shocked'];
  return (t: number) => {
    const cyc = (t * 0.35) % 1;
    ifx.set(0, { flash: Math.max(0, 1 - ((t * 1.5) % 1) * 4) });
    ifx.set(1, { dissolve: cyc });
    ifx.set(2, { dissolve: 0.45 });
    for (let k = 0; k < 4; k++) ifx.set(3 + k, { tint: packTint(tints[k], 0.55 + 0.4 * Math.sin(t * 2 + k)) });
    ifx.set(7, { cloak: 0.5 + 0.5 * Math.sin(t * 0.9) });
    ifx.commit();
    for (let i = 0; i < glowers.length; i++) glowers[i].glow = (i / (COUNT - 1)) * 2.5 * (0.75 + 0.25 * Math.sin(t * 3 + i));
  };
}
