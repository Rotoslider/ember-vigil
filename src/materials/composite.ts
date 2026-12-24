/**
 * Composite materials: many palette materials in one draw call.
 *
 * A structure block or a crate uses 8–12 palette materials, and every material is a draw for every level of detail. Most
 * of them run the same shader with other numbers and another texture set. A composite is that shader once, with the numbers
 * in a small data texture (one row per material), the texture sets as layers of an array texture, and the row index as a
 * vertex attribute (`aEvMat`). The surface code is the library's own (see patch.ts), so the picture stays the same.
 *
 * Two families, because three compiles these features per material, not per pixel:
 *  - `hard`: painted / metal parts, small lamps, screens. No clear coat (only visible on lamp glass up close).
 *  - `flora`: leaves, moss, bark, glowing caps and the rock they grow on: wind, back-light, both sides, clear coat.
 *
 * Use `mergeComposites(parts)` for models drawn many times or never moved. For units with per-object FX ask a material for
 * `composite(undefined, true)`: the same table behind a second program that has the FX attributes and the clear coat
 * (towers: src/view/towers/batch.ts merges per bone and keeps recoil, glow gain, dissolve and tint).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TextureForge, TextureSetId } from './gen/textureForge';
import type { EvMaterialInfo } from './MaterialLibrary';
import type { MatSpec, ProjectionSpace } from './palette';
import { patchMaterial, type UniformMap } from './shader/patch';
import { EVM_FEATURES } from './shader/vertex';

export type CompositeFamily = 'hard' | 'flora';

const HARD = new Set([
  'hull_primary', 'hull_secondary', 'hull_accent', 'metal_dark', 'metal_bare', 'metal_heat', 'copper', 'rubber', 'ceramic', 'carbon', 'emissive_primary',
  'emissive_secondary', 'screen', 'hazard', 'concrete', 'plate_floor', 'plate_trim', 'grating', 'pipe', 'light_strip', 'lamp_warm',
]);
const FLORA = new Set(['foliage_a', 'foliage_b', 'fungus', 'moss', 'bark', 'bio_glow', 'rock_dark']);

export function compositeFamily(name: string): CompositeFamily | null {
  return HARD.has(name) ? 'hard' : FLORA.has(name) ? 'flora' : null;
}

/** Texels per row; the shader reads them by position (see compositeSurface in patch.ts). */
export const COMPOSITE_COLS = 18;
const ROWS = 192;

/** A part that turns about a fixed axis of the model (a fan, a dish). Slow ones sway to and fro: their shadow is baked. */
export interface PartSpin { pivot: THREE.Vector3; axis: THREE.Vector3; /** rad/s */ speed: number }
/** Below this speed a part sways by SWAY radians instead of turning round. */
const SWAY_BELOW = 0.5, SWAY = 0.35;

/** Same colour data for every row, one layer per texture set, grown on demand. */
class LayerStack {
  readonly uniform: { value: THREE.DataArrayTexture | null } = { value: null };
  private layers: Uint8Array[] = [];
  constructor(private readonly srgb: boolean) {}
  add(src: THREE.DataTexture): void {
    const data = src.image.data as unknown as Uint8Array, size = src.image.width;
    this.layers.push(data);
    const all = new Uint8Array(size * size * 4 * this.layers.length);
    this.layers.forEach((l, i) => { if (l.length === size * size * 4) all.set(l, i * size * size * 4); });
    const t = new THREE.DataArrayTexture(all, size, size, this.layers.length);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.colorSpace = this.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 16;
    t.unpackAlignment = 4;
    t.needsUpdate = true;
    this.uniform.value?.dispose();
    this.uniform.value = t;
  }
  dispose(): void { this.uniform.value?.dispose(); this.uniform.value = null; this.layers = []; }
}

export class Composite {
  readonly material: THREE.MeshPhysicalMaterial;
  /** Half floats: every fragment reads fifteen texels of its row, and full floats take the card twice as long to fetch. */
  private readonly data = new Uint16Array(COMPOSITE_COLS * ROWS * 4);
  private readonly table: THREE.DataTexture;
  private readonly rows = new Map<string, number>();
  private readonly sets = new Map<TextureSetId, number>();
  private readonly a = new LayerStack(true);
  private readonly b = new LayerStack(false);
  private readonly shared: UniformMap;

  constructor(readonly family: CompositeFamily, private readonly forge: TextureForge, shared: UniformMap) {
    this.table = new THREE.DataTexture(this.data, COMPOSITE_COLS, ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
    this.table.minFilter = this.table.magFilter = THREE.NearestFilter;
    const flora = family === 'flora';
    this.material = new THREE.MeshPhysicalMaterial({ side: flora ? THREE.DoubleSide : THREE.FrontSide, clearcoat: flora ? 1 : 0, clearcoatRoughness: flora ? 0.3 : 0 });
    this.material.name = `composite_${family}`;
    this.shared = { ...shared, evmTable: { value: this.table }, evmArrA: this.a.uniform, evmArrB: this.b.uniform };
    patchMaterial(this.material, {
      feature: 'none', world: false, antitile: false, cellvar: false, wind: flora, backlight: flora, fx: false, composite: family,
    }, this.shared);
  }

  private fx: THREE.MeshPhysicalMaterial | null = null;
  /** The FX-capable twin: same table and textures, per-instance flash / dissolve / tint / cloak / glow. */
  fxMaterial(u: UniformMap): THREE.MeshPhysicalMaterial {
    if (this.fx) return this.fx;
    const m = this.fx = new THREE.MeshPhysicalMaterial({ clearcoat: 1 });
    m.name = `composite_${this.family}_fx`;
    patchMaterial(m, {
      feature: 'none', world: false, antitile: false, cellvar: false, wind: false, backlight: false, fx: true, composite: this.family,
    }, { ...this.shared, evmTintPalette: u.evmTintPalette, evmDissolveColor: u.evmDissolveColor, evmFlashColor: u.evmFlashColor });
    return m;
  }

  /** Row of a library material, added on first use. */
  row(mat: THREE.MeshPhysicalMaterial, spec: MatSpec, space: ProjectionSpace, u: UniformMap, spin?: PartSpin): number {
    const key = spin ? `${mat.uuid}|${spin.pivot.toArray().join()}|${spin.axis.toArray().join()}|${spin.speed}` : mat.uuid;
    const known = this.rows.get(key);
    if (known !== undefined) return known;
    const n = this.rows.size;
    if (n >= ROWS) { console.warn('[materials] composite table is full'); return 0; }
    this.rows.set(key, n);
    let layer = this.sets.get(spec.set);
    if (layer === undefined) {
      layer = this.sets.size;
      this.sets.set(spec.set, layer);
      const set = this.forge.get(spec.set);
      this.a.add(set.a);
      this.b.add(set.b);
    }
    const put = (col: number, v: readonly number[]): void => { this.data.set(v.map((x) => THREE.DataUtils.toHalfFloat(x)), (n * COMPOSITE_COLS + col) * 4); };
    const vec = (name: string): number[] => (u[name].value as THREE.Vector4).toArray();
    const tint2 = u.evmTint2.value as THREE.Color, e = mat.emissive, k = mat.emissiveIntensity;
    put(0, [mat.color.r, mat.color.g, mat.color.b, mat.metalness]);
    // without the clear coat, coated parts keep their gloss by being smoother
    put(1, [e.r * k, e.g * k, e.b * k, this.family === 'hard' && mat.clearcoat > 0.5 ? mat.roughness * 0.55 : mat.roughness]);
    put(2, [tint2.r, tint2.g, tint2.b, EVM_FEATURES[spec.feature ?? 'none']]);
    ['evmPbr', 'evmScales', 'evmEdge', 'evmEdgeColor', 'evmEdgeB', 'evmDirt', 'evmDirtColor', 'evmVar', 'evmAnim', 'evmMisc', 'evmSss'].forEach((name, i) => put(3 + i, vec(name)));
    const world = space === 'world';
    put(14, [spec.wind?.flex ?? 0, spec.wind?.flutter ?? 0, (world ? 1 : 0) + (world && spec.cellvar ? 2 : 0) + (spec.antitile ? 4 : 0), layer]);
    put(15, [mat.clearcoat, mat.clearcoatRoughness, 0, 0]);
    if (spin) {
      const slow = Math.abs(spin.speed) < SWAY_BELOW;
      put(16, [spin.pivot.x, spin.pivot.y, spin.pivot.z, spin.speed]);
      put(17, [spin.axis.x, spin.axis.y, spin.axis.z, slow ? SWAY : 0]);
    }
    this.table.needsUpdate = true;
    return n;
  }

  dispose(): void { this.material.dispose(); this.fx?.dispose(); this.table.dispose(); this.a.dispose(); this.b.dispose(); }
}

export interface CompositePart { geometry: THREE.BufferGeometry; material: THREE.Material; spin?: PartSpin }

/**
 * Join the parts of a model that a composite can draw. Parts that no composite covers, and families with a single part,
 * come back untouched. The geometry of a joined part is new; the caller disposes it (and may dispose the sources).
 * For levels of detail pass `{ groupAttribute: 'aEvMat' }` to requestLods, so every material keeps its own outline.
 */
export function mergeComposites<T extends CompositePart>(parts: readonly T[]): { parts: (T | (T & { composite: true }))[]; replaced: T[] } {
  const groups = new Map<THREE.Material, { part: T; row: number }[]>(), out: (T | (T & { composite: true }))[] = [], replaced: T[] = [];
  for (const p of parts) {
    const g = p.geometry, hit = (p.material.userData.ev as EvMaterialInfo | undefined)?.composite?.(p.spin);
    if (!hit || !g.index || !g.getAttribute('normal') || g.getAttribute('color')?.itemSize !== 4) { out.push(p); continue; }
    const l = groups.get(hit.material);
    if (l) l.push({ part: p, row: hit.row }); else groups.set(hit.material, [{ part: p, row: hit.row }]);
  }
  for (const [material, list] of groups) {
    const geometry = list.length > 1 || list[0].part.spin ? mergeGeometries(list.map(({ part, row }) => {
      const s = part.geometry, g = new THREE.BufferGeometry(), n = s.getAttribute('position').count;
      for (const k of ['position', 'normal', 'color']) g.setAttribute(k, plain(s.getAttribute(k)));
      g.setAttribute('aEvMat', new THREE.BufferAttribute(new Float32Array(n).fill(row), 1));
      g.setIndex(new THREE.BufferAttribute(Uint32Array.from(s.index!.array), 1));
      return g;
    }), false) : null;
    if (!geometry) { for (const l of list) out.push(l.part); continue; }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    for (const l of list) replaced.push(l.part);
    out.push({ ...list[0].part, geometry, material, composite: true, spin: list.find((l) => l.part.spin)?.part.spin });
  }
  return { parts: out, replaced };
}

/** Float copy of an attribute: exported models may be quantised, and only equal layouts can be merged. */
function plain(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const n = a.itemSize, out = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = a.getComponent(i, c);
  return new THREE.BufferAttribute(out, n);
}
