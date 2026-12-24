/**
 * Instanced rendering of all towers that share a model (kind + mark). Every mesh of the model is one InstancedMesh;
 * meshes on the same bone share one matrix attribute, all meshes share the per-tower FX attribute (flash, dissolve,
 * tint, cloak) and each glow* part has its own emissive gain. 60 towers therefore cost as many draw calls as the number
 * of distinct models on the map, not the number of towers.
 */
import * as THREE from 'three';
import { shareGeometry, toFxMaterial, type EvMaterialInfo } from '../../materials';
import { mergeLocal, type RigModel } from './rig';

/** What a batch needs from a tower occupying one of its slots. */
export interface BatchMember {
  slot: number;
  readonly bones: THREE.Object3D[];
}

const noRaycast = (): void => undefined;
/** Main-pass material of the shadow casters: they only have instances while the shadow pass draws them. */
const HIDDEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

function dyn(array: Float32Array, size: number): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(array, size);
  a.setUsage(THREE.DynamicDrawUsage);
  return a;
}

export class ModelBatch {
  readonly members: BatchMember[] = [];
  private cap = 0;
  private meshes: THREE.InstancedMesh[] = [];
  /** One depth-only caster per bone instead of one per material: roughly 5× fewer draws in every shadow cascade. */
  private casters: THREE.InstancedMesh[] = [];
  private casterGeo = new Map<number, THREE.BufferGeometry>();
  /** One matrix attribute per bone that carries geometry. */
  private boneAttr: { bone: number; fixed: boolean; attr: THREE.InstancedBufferAttribute }[] = [];
  private fx!: THREE.InstancedBufferAttribute;
  private bodyGlow!: THREE.InstancedBufferAttribute;
  private glow: THREE.InstancedBufferAttribute[] = [];
  private fixedDirty = true;

  constructor(readonly model: RigModel, private parent: THREE.Object3D) {}

  private allocate(cap: number): void {
    this.release();
    this.cap = cap;
    const M = this.model;
    this.fx = dyn(new Float32Array(cap * 4), 4);
    this.bodyGlow = dyn(new Float32Array(cap).fill(1), 1);
    this.glow = M.glows.map(() => dyn(new Float32Array(cap).fill(1), 1));
    const byBone = new Map<number, THREE.InstancedBufferAttribute>();
    const cast = new Map<number, { geos: THREE.BufferGeometry[]; depth: THREE.Material | undefined }>();
    for (const p of M.parts) {
      let m = byBone.get(p.bone);
      if (!m) {
        m = dyn(new Float32Array(cap * 16), 16);
        byBone.set(p.bone, m);
        this.boneAttr.push({ bone: p.bone, fixed: p.fixed, attr: m });
      }
      const geo = shareGeometry(p.geometry);
      geo.setAttribute('aEvFx', this.fx);
      geo.setAttribute('aEvGlow', p.glow >= 0 ? this.glow[p.glow] : this.bodyGlow);
      const mat = toFxMaterial(p.material);
      const mesh = new THREE.InstancedMesh(geo, mat, 0);
      mesh.instanceMatrix = m;
      mesh.count = 0;
      mesh.name = `${M.name}:${M.bones[p.bone].name}`;
      const info = mat.userData.ev as EvMaterialInfo | undefined;
      mesh.castShadow = false;
      if (info ? info.castShadow : true) {
        const c = cast.get(p.bone);
        if (c) c.geos.push(p.geometry); else cast.set(p.bone, { geos: [p.geometry], depth: info?.shadowMaterial() });
      }
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.raycast = noRaycast;
      this.meshes.push(mesh);
      this.parent.add(mesh);
    }
    for (const [bone, c] of cast) {
      let src = this.casterGeo.get(bone);
      if (!src) { src = mergeLocal(c.geos); this.casterGeo.set(bone, src); }
      const geo = shareGeometry(src);
      geo.setAttribute('aEvFx', this.fx);
      geo.setAttribute('aEvGlow', this.bodyGlow);
      const mesh = new THREE.InstancedMesh(geo, HIDDEN, 0);
      mesh.instanceMatrix = byBone.get(bone)!;
      mesh.count = 0;
      mesh.name = `${M.name}:${M.bones[bone].name}:shadow`;
      mesh.castShadow = true;
      mesh.customDepthMaterial = c.depth;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.raycast = noRaycast;
      mesh.onBeforeShadow = () => { mesh.count = this.members.length; };
      mesh.onAfterShadow = () => { mesh.count = 0; };
      this.casters.push(mesh);
      this.parent.add(mesh);
    }
    this.fixedDirty = true;
  }

  private release(): void {
    for (const m of this.meshes) { this.parent.remove(m); m.dispose(); }
    for (const m of this.casters) { this.parent.remove(m); m.dispose(); }
    this.meshes = [];
    this.casters = [];
    this.boneAttr = [];
  }

  add(m: BatchMember): void {
    if (this.members.length >= this.cap) this.allocate(Math.max(8, this.cap * 2));
    m.slot = this.members.length;
    this.members.push(m);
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
  setBodyGlow(slot: number, v: number): void { (this.bodyGlow.array as Float32Array)[slot] = v; }
  setGlow(index: number, slot: number, v: number): void { (this.glow[index].array as Float32Array)[slot] = v; }

  /** Upload this frame's bones and FX values. */
  commit(): void {
    const n = this.members.length;
    if (this.cap === 0) return;
    for (let i = 0; i < this.meshes.length; i++) { const m = this.meshes[i]; m.count = n; m.visible = n > 0; }
    for (let i = 0; i < this.casters.length; i++) this.casters[i].visible = n > 0;
    if (n === 0) return;
    for (let i = 0; i < this.boneAttr.length; i++) {
      const b = this.boneAttr[i];
      if (b.fixed && !this.fixedDirty) continue;
      const arr = b.attr.array as Float32Array;
      for (let k = 0; k < n; k++) this.members[k].bones[b.bone].matrixWorld.toArray(arr, k * 16);
      b.attr.needsUpdate = true;
    }
    this.fixedDirty = false;
    this.fx.needsUpdate = true;
    this.bodyGlow.needsUpdate = true;
    for (let i = 0; i < this.glow.length; i++) this.glow[i].needsUpdate = true;
  }

  dispose(): void {
    this.release();
    for (const g of this.casterGeo.values()) g.dispose();
    this.casterGeo.clear();
    this.members.length = 0;
    this.cap = 0;
  }
}
