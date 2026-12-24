/**
 * Instanced drawing of one enemy kind: one InstancedMesh per material (all parts merged, posed through the shared
 * RigTexture) plus a single merged shadow caster on a layer only the shadow cameras see. The kind shares one FX
 * attribute pair (and a second one for the eyes). Slots are stable for a unit's life because the library shaders
 * decorrelate surface patterns by gl_InstanceID.
 */
import * as THREE from 'three';
import { shareGeometry, toFxMaterial, type EvMaterialInfo } from '../../materials';
import { castWithLod, requestLods, viewDistance, type LodSet } from '../../render';
import type { Rig } from './rig';
import { casterMaterialFor, mergeParts, type RigTexture } from './rigTexture';
import type { Unit } from './unit';

/** Layer seen by the shadow cameras but not by the main camera. */
const SHADOW_LAYER = 13;
/** Parts smaller than this (bounding radius, m) cast no shadow. */
const MIN_SHADOW_RADIUS = 0.09;

/** Surface deviation of the simplified meshes, metres (before the unit's scale). */
const ENEMY_LODS = [0.01, 0.025, 0.05, 0.1];

/** Eyes and crystals are how a player finds an enemy: emissive parts never vanish. */
const glows = (m: THREE.Material): boolean => { const e = (m as THREE.MeshStandardMaterial).emissive; return !!e && e.r + e.g + e.b > 0; };

interface Part {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  depth?: THREE.Material;
  eyes: boolean;
  shadowOnly: boolean;
  lods: LodSet;
}

export class EnemyBatch {
  readonly group = new THREE.Group();
  /** First matrix of slot 0 in the rig texture; assigned by layout(). */
  private base = 0;
  /** Rig nodes that carry geometry, in bone order. */
  private bones: number[] = [];
  private parts: Part[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  private fx!: THREE.InstancedBufferAttribute;
  private glow!: THREE.InstancedBufferAttribute;
  private eyeFx!: THREE.InstancedBufferAttribute;
  private eyeGlow!: THREE.InstancedBufferAttribute;
  private bases!: THREE.InstancedBufferAttribute;
  private capacity = 0;
  private used: Uint8Array = new Uint8Array(0);
  private high = 0;
  private count = 0;
  /** Distance of the nearest unit written this frame. */
  private near = Infinity;
  private shown = 0;

  constructor(readonly rig: Rig, capacity: number, private tex: RigTexture) {
    this.group.name = `enemies_${rig.kind}`;
    const byMaterial = new Map<THREE.Material, { geometry: THREE.BufferGeometry; bone: number }[]>();
    const casters: { geometry: THREE.BufferGeometry; bone: number }[] = [];
    let casterMaterial: THREE.Material | undefined;
    for (let i = 0; i < rig.nodes.length; i++) {
      const meshes = rig.nodes[i].meshes;
      if (!meshes.length) continue;
      const bone = this.bones.length;
      this.bones.push(i);
      let radius = 0;
      const solid: THREE.BufferGeometry[] = [];
      for (const m of meshes) {
        const list = byMaterial.get(m.material);
        if (list) list.push({ geometry: m.geometry, bone });
        else byMaterial.set(m.material, [{ geometry: m.geometry, bone }]);
        const info = m.material.userData.ev as EvMaterialInfo | undefined;
        if (info && !info.castShadow) continue;
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        radius = Math.max(radius, m.geometry.boundingSphere!.radius);
        solid.push(m.geometry);
        casterMaterial ??= m.material;
      }
      if (radius >= MIN_SHADOW_RADIUS) for (const geometry of solid) casters.push({ geometry, bone });
    }
    for (const [material, list] of byMaterial) {
      const info = material.userData.ev as EvMaterialInfo | undefined;
      const geometry = mergeParts(list, true), name = info?.name ?? material.name;
      this.parts.push({
        name, geometry, material: tex.material(toFxMaterial(material)), eyes: info?.name === 'eye', shadowOnly: false,
        lods: requestLods(geometry, ENEMY_LODS, { groupAttribute: 'aBone', vanish: !glows(material) }, `enemy_${rig.kind}:${name}:${this.parts.length}`),
      });
    }
    if (casters.length && casterMaterial) {
      const fx = toFxMaterial(casterMaterial);
      const depth = (fx.userData.ev as EvMaterialInfo | undefined)?.shadowMaterial() ?? new THREE.MeshDepthMaterial();
      const geometry = mergeParts(casters, false);
      this.parts.push({
        name: 'shadow', geometry, material: casterMaterialFor(casterMaterial.side), depth: tex.material(depth), eyes: false, shadowOnly: true,
        lods: requestLods(geometry, ENEMY_LODS, { groupAttribute: 'aBone', shadow: true }, `enemy_${rig.kind}:shadow`),
      });
    }
    this.resize(capacity);
  }

  /** Matrices this batch needs in the rig texture. */
  get matrices(): number { return this.capacity * this.bones.length; }

  /** Assign the batch's range in the rig texture. */
  layout(base: number): void {
    this.base = base;
    const a = this.bases.array as Float32Array;
    for (let i = 0; i < this.capacity; i++) a[i] = base + i * this.bones.length;
    this.bases.needsUpdate = true;
  }

  private resize(capacity: number): void {
    const attr = (n: number, fill: number, old: THREE.InstancedBufferAttribute | undefined): THREE.InstancedBufferAttribute => {
      const a = new Float32Array(capacity * n).fill(fill);
      if (old) a.set(old.array as Float32Array);
      const b = new THREE.InstancedBufferAttribute(a, n);
      b.setUsage(THREE.DynamicDrawUsage);
      return b;
    };
    for (const m of this.meshes) { this.group.remove(m); m.geometry.dispose(); m.dispose(); }
    this.meshes.length = 0;
    this.fx = attr(4, 0, this.fx);
    this.eyeFx = attr(4, 0, this.eyeFx);
    this.glow = attr(1, 1, this.glow);
    this.eyeGlow = attr(1, 1, this.eyeGlow);
    this.bases = attr(1, 0, undefined);
    const used = new Uint8Array(capacity);
    used.set(this.used);
    this.used = used;
    this.capacity = capacity;
    for (const p of this.parts) {
      const geo = shareGeometry(p.geometry);
      geo.setAttribute('aEvFx', p.eyes ? this.eyeFx : this.fx);
      geo.setAttribute('aEvGlow', p.eyes ? this.eyeGlow : this.glow);
      geo.setAttribute('aRigBase', this.bases);
      const mesh = new THREE.InstancedMesh(geo, p.material, 1);
      mesh.name = `${this.rig.kind}:${p.name}`;
      mesh.count = this.high;
      mesh.frustumCulled = false; // instances roam the whole map; the kind is hidden while it has no units
      mesh.matrixAutoUpdate = false;
      if (p.shadowOnly) {
        mesh.layers.set(SHADOW_LAYER);
        mesh.castShadow = true;
        mesh.customDepthMaterial = p.depth;
        castWithLod(mesh, p.lods, () => this.shown);
      } else {
        mesh.receiveShadow = true;
        mesh.castShadow = false;
      }
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Reserve a slot. Returns true in `grown` when the texture layout must be rebuilt. */
  alloc(): { slot: number; grown: boolean } {
    let i = 0;
    while (i < this.capacity && this.used[i]) i++;
    const grown = i === this.capacity;
    if (grown) this.resize(this.capacity * 2);
    this.used[i] = 1;
    this.count++;
    if (i >= this.high) this.high = i + 1;
    return { slot: i, grown };
  }

  free(slot: number): void {
    if (slot < 0 || !this.used[slot]) return;
    this.used[slot] = 0;
    this.count--;
    this.hide(slot);
    while (this.high > 0 && !this.used[this.high - 1]) this.high--;
  }

  private hide(slot: number): void {
    this.tex.clear(this.base + slot * this.bones.length, this.bones.length);
  }

  /** Copy a unit's pose and FX channels into its slot. */
  write(u: Unit): void {
    const s = u.slot;
    if (u.hidden) { this.hide(s); return; }
    this.near = Math.min(this.near, viewDistance(u.world[12], u.world[13], u.world[14]));
    const o = this.base + s * this.bones.length;
    for (let i = 0; i < this.bones.length; i++) this.tex.set(o + i, u.world, this.bones[i] * 16);
    const f = s * 4;
    const fx = this.fx.array as Float32Array, ex = this.eyeFx.array as Float32Array;
    fx[f] = ex[f] = u.flash;
    fx[f + 1] = ex[f + 1] = u.dissolve;
    fx[f + 2] = u.tint;
    ex[f + 2] = u.eyeTint;
    fx[f + 3] = ex[f + 3] = u.cloak;
    (this.glow.array as Float32Array)[s] = u.glow;
    (this.eyeGlow.array as Float32Array)[s] = u.eyeGlow;
  }

  /** Upload the frame's FX channels; returns whether the kind is on the field. */
  commit(): boolean {
    const on = this.count > 0;
    this.group.visible = on;
    if (!on) return false;
    const near = Number.isFinite(this.near) ? this.near : 0;
    this.near = Infinity;
    this.shown = near;
    for (let i = 0; i < this.meshes.length; i++) {
      const mesh = this.meshes[i], part = this.parts[i];
      mesh.count = this.high;
      if (part.shadowOnly) continue;
      const index = part.lods.pick(near);
      mesh.geometry.index = index;
      mesh.visible = index.count > 0;
    }
    this.fx.needsUpdate = this.eyeFx.needsUpdate = this.glow.needsUpdate = this.eyeGlow.needsUpdate = true;
    return true;
  }

  /** Make every material compile during loading: one instance per mesh, posed by zero matrices. */
  warm(on: boolean): void {
    this.group.visible = on || this.count > 0;
    for (const m of this.meshes) m.count = on ? 1 : this.high;
  }

  dispose(): void {
    for (const m of this.meshes) { m.geometry.dispose(); m.dispose(); }
    for (const p of this.parts) p.geometry.dispose();
    this.group.removeFromParent();
  }
}
