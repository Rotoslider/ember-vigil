/**
 * Instanced rendering of all towers that share a model (kind + mark). The parts of a model are merged per material and
 * posed on the GPU from one RigTexture (matrix and emissive gain per part). Paint, metal, lamps and screens are one
 * composite material (materials/composite.ts, FX version), so a model costs one draw for all of them, one per special
 * material (glass, solar cells, crystal) and one shadow caster, whatever its number of moving parts and of towers. Level of detail
 * follows the nearest tower.
 */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import { shareGeometry, toFxMaterial, type EvMaterialInfo } from '../../materials';
import { castWithLod, KEEP_GROUP, requestLods, viewDistance, type LodSet } from '../../render';
import { casterMaterialFor, mergeParts, type RigTexture } from '../shared/rigTexture';
import type { RigModel } from './rig';

/** What a batch needs from a tower occupying one of its slots. */
export interface BatchMember {
  slot: number;
  readonly bones: THREE.Object3D[];
}

/** Surface deviation of the simplified meshes, metres. */
export const TOWER_LODS = [0.012, 0.035, 0.08, 0.16];

/** Frames an empty batch keeps its meshes. */
const RETIRE_FRAMES = 1800;

const noRaycast = (): void => undefined;

function dyn(array: Float32Array, size: number): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(array, size);
  a.setUsage(THREE.DynamicDrawUsage);
  return a;
}

/** Emissive parts carry the read of a tower at any distance and never vanish. */
const glows = (m: THREE.Material): boolean => { const e = (m as THREE.MeshStandardMaterial).emissive; return !!e && e.r + e.g + e.b > 0; };

/** What actually draws a rig part: the composite with the part's row in it, or the FX twin of its own material. */
function drawnBy(material: THREE.Material): { material: THREE.Material; row?: number } {
  return (material.userData.ev as EvMaterialInfo | undefined)?.composite?.(undefined, true) ?? { material: toFxMaterial(material) };
}

interface Merged { geometry: THREE.BufferGeometry; material: THREE.Material; depth: THREE.Material | undefined; lods: LodSet; shadow: boolean }

export class ModelBatch {
  readonly members: BatchMember[] = [];
  private cap = 0;
  private meshes: { mesh: THREE.InstancedMesh; lods: LodSet; shadow: boolean }[] = [];
  private merged: Merged[] | null = null;
  /** Model bones that carry geometry, in rig-texture order, and the glow each of them follows (−1 = body). */
  private bones: { bone: number; fixed: boolean; glow: number }[] = [];
  private fx!: THREE.InstancedBufferAttribute;
  private bases!: THREE.InstancedBufferAttribute;
  private bodyGlow = new Float32Array(0);
  private glow: Float32Array[] = [];
  private base = 0;
  private fixedDirty = true;
  private near = 0;
  private idle = 0;

  constructor(readonly model: RigModel, private parent: THREE.Object3D, private tex: RigTexture, private relayout: () => void) {}

  /** Slots reserved in the rig texture. */
  get matrices(): number { return this.cap * this.bones.length; }

  /** Assign the batch's range in the rig texture. */
  layout(base: number): void {
    this.base = base;
    this.fixedDirty = true;
    if (!this.cap) return;
    const a = this.bases.array as Float32Array;
    for (let i = 0; i < this.cap; i++) a[i] = base + i * this.bones.length;
    this.bases.needsUpdate = true;
  }

  private merge(): Merged[] {
    if (this.merged) return this.merged;
    const M = this.model, index = new Map<number, number>();
    const byMaterial = new Map<THREE.Material, { geometry: THREE.BufferGeometry; bone: number; row?: number; keep: boolean }[]>();
    const casters: { geometry: THREE.BufferGeometry; bone: number }[] = [];
    let depth: THREE.Material | undefined, casterMaterial: THREE.Material | undefined;
    for (const p of M.parts) {
      let bone = index.get(p.bone);
      if (bone === undefined) {
        bone = this.bones.length;
        index.set(p.bone, bone);
        this.bones.push({ bone: p.bone, fixed: p.fixed, glow: p.glow });
      }
      const by = drawnBy(p.material), item = { geometry: p.geometry, bone, row: by.row, keep: glows(p.material) };
      const list = byMaterial.get(by.material);
      if (list) list.push(item); else byMaterial.set(by.material, [item]);
      const info = p.material.userData.ev as EvMaterialInfo | undefined;
      if (info && !info.castShadow) continue;
      casters.push(item);
      casterMaterial ??= p.material;
    }
    const out: Merged[] = [];
    for (const [material, list] of byMaterial) {
      const geometry = mergeParts(list, true);
      // simplified per bone and material, so nothing fuses; needed only while the request is made
      const group = new Float32Array(geometry.getAttribute('position').count);
      let v = 0;
      for (const p of list) { const n = p.geometry.getAttribute('position').count; group.fill(p.bone * 256 + (p.row ?? 0) + (p.keep ? KEEP_GROUP : 0), v, v + n); v += n; }
      geometry.setAttribute('aGroup', new THREE.BufferAttribute(group, 1));
      out.push({
        geometry, material: this.tex.material(material), depth: undefined, shadow: false,
        lods: requestLods(geometry, TOWER_LODS, { groupAttribute: 'aGroup', vanish: true }, `${M.name}:${out.length}`),
      });
      geometry.deleteAttribute('aGroup');
    }
    if (casterMaterial) {
      const geometry = mergeParts(casters, false), fx = toFxMaterial(casterMaterial);
      depth = (fx.userData.ev as EvMaterialInfo | undefined)?.shadowMaterial() ?? new THREE.MeshDepthMaterial();
      out.push({
        geometry, material: casterMaterialFor(casterMaterial.side), depth: this.tex.material(depth), shadow: true,
        lods: requestLods(geometry, TOWER_LODS, { groupAttribute: 'aBone', shadow: true }, `${M.name}:shadow`),
      });
    }
    return this.merged = out;
  }

  private allocate(cap: number): void {
    this.release();
    const parts = this.merge();
    const M = this.model;
    this.cap = cap;
    this.fx = dyn(new Float32Array(cap * 4), 4);
    this.bases = dyn(new Float32Array(cap), 1);
    this.bodyGlow = new Float32Array(cap).fill(1);
    this.glow = M.glows.map(() => new Float32Array(cap).fill(1));
    for (const p of parts) {
      const geo = shareGeometry(p.geometry);
      geo.setAttribute('aEvFx', this.fx);
      geo.setAttribute('aRigBase', this.bases);
      const mesh = new THREE.InstancedMesh(geo, p.material, 1);
      mesh.count = 0;
      mesh.name = `${M.name}:${p.shadow ? 'shadow' : p.material.name}`;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.raycast = noRaycast;
      mesh.castShadow = p.shadow;
      mesh.receiveShadow = !p.shadow;
      if (p.shadow) {
        mesh.layers.set(LAYERS.SHADOW_ONLY);
        mesh.customDepthMaterial = p.depth;
        castWithLod(mesh, p.lods, () => this.near);
      }
      this.meshes.push({ mesh, lods: p.lods, shadow: p.shadow });
      this.parent.add(mesh);
    }
    this.relayout();
  }

  private release(): void {
    for (const m of this.meshes) { this.parent.remove(m.mesh); m.mesh.geometry.dispose(); m.mesh.dispose(); }
    this.meshes = [];
  }

  add(m: BatchMember): void {
    m.slot = this.members.length;
    this.members.push(m);
    if (this.members.length > this.cap) this.allocate(Math.max(4, this.cap * 2));
    this.fixedDirty = true;
  }

  remove(m: BatchMember): void {
    const last = this.members.pop();
    if (last && last !== m) { this.members[m.slot] = last; last.slot = m.slot; }
    m.slot = -1;
    this.fixedDirty = true;
  }

  /** The tower's root moved (build punch, sell collapse): re-upload its fixed parts this frame. */
  touch(): void { this.fixedDirty = true; }

  setFx(slot: number, flash: number, dissolve: number, tint: number, cloak: number): void {
    const a = this.fx.array as Float32Array, o = slot * 4;
    a[o] = flash; a[o + 1] = dissolve; a[o + 2] = tint; a[o + 3] = cloak;
  }
  setBodyGlow(slot: number, v: number): void { this.bodyGlow[slot] = v; }
  setGlow(index: number, slot: number, v: number): void { this.glow[index][slot] = v; }

  /** Write this frame's bones and FX values. Returns whether the model is on the field. */
  commit(): boolean {
    const n = this.members.length;
    if (this.cap === 0) return false;
    if (n === 0) {
      for (let i = 0; i < this.meshes.length; i++) this.meshes[i].mesh.visible = false;
      // a model nobody uses any more (everything upgraded or sold) gives its buffers back
      if (++this.idle > RETIRE_FRAMES) this.dispose();
      return false;
    }
    this.idle = 0;
    let near = Infinity;
    const stride = this.bones.length;
    for (let k = 0; k < n; k++) {
      const m = this.members[k], o = this.base + k * stride;
      const e = m.bones[0].matrixWorld.elements;
      near = Math.min(near, viewDistance(e[12], e[13], e[14]));
      for (let i = 0; i < stride; i++) {
        const b = this.bones[i];
        if (!b.fixed || this.fixedDirty) this.tex.set(o + i, m.bones[b.bone].matrixWorld.elements, 0);
        this.tex.setGlow(o + i, b.glow >= 0 ? this.glow[b.glow][k] : this.bodyGlow[k]);
      }
    }
    for (let i = 0; i < this.meshes.length; i++) {
      const { mesh, lods, shadow } = this.meshes[i];
      mesh.count = n;
      if (shadow) { mesh.visible = true; continue; }
      const index = lods.pick(near);
      mesh.geometry.index = index;
      mesh.visible = index.count > 0;
    }
    this.near = near;
    this.fixedDirty = false;
    this.fx.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.release();
    for (const m of this.merged ?? []) m.geometry.dispose();
    this.merged = null;
    this.bones = [];
    this.members.length = 0;
    this.cap = 0;
  }
}

/**
 * Stand-ins that make every tower program compile while the mission loads: one empty instanced mesh per material, with
 * the vertex layout the real batches use. Remove the group once compiled; the programs stay with the materials.
 */
export function warmupGroup(models: Iterable<RigModel>, tex: RigTexture): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 4], ['aBone', 1], ['aEvMat', 1]] as const) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
  for (const [name, size] of [['aEvFx', 4], ['aRigBase', 1]] as const) geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(size), size));
  const seen = new Set<THREE.Material>();
  const add = (material: THREE.Material): void => {
    if (seen.has(material)) return;
    seen.add(material);
    const mesh = new THREE.InstancedMesh(geo, material, 1);
    mesh.count = 0;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  for (const m of models) for (const p of m.parts) {
    add(tex.material(drawnBy(p.material).material));
    const depth = (toFxMaterial(p.material).userData.ev as EvMaterialInfo | undefined)?.shadowMaterial();
    if (depth) add(tex.material(depth));
  }
  return group;
}
