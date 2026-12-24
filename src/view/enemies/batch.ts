/**
 * Instanced drawing of one enemy kind. Every rig node owns one instance-matrix buffer shared by all its meshes
 * (one InstancedMesh per material), and the whole kind shares one FX attribute pair (plus one for the eyes), so a
 * frame uploads `nodes + 4` small buffers per kind no matter how many materials the model uses.
 * Slots are stable for a unit's life: library shaders decorrelate patterns by gl_InstanceID.
 */
import * as THREE from 'three';
import { shareGeometry, toFxMaterial, type EvMaterialInfo } from '../../materials';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rig } from './rig';
import type { Unit } from './unit';

/** Layer seen by the shadow cameras but not by the main camera: merged per-node shadow casters live here. */
const SHADOW_LAYER = 13;
/** Parts smaller than this (bounding radius, m) cast no shadow. */
const MIN_SHADOW_RADIUS = 0.09;

interface Part {
  node: number;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  depth?: THREE.Material;
  eyes: boolean;
  shadowOnly: boolean;
}

/** Positions + normals of all opaque pieces of a node, merged for the shadow pass. */
function shadowGeometry(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const packed = list.every((g) => g.index && !(g.getAttribute('position') as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute);
  const ready = list.map((g) => {
    const s = new THREE.BufferGeometry();
    s.setAttribute('position', g.getAttribute('position'));
    s.setAttribute('normal', g.getAttribute('normal'));
    if (g.index) s.setIndex(g.index);
    return packed || !g.index ? s : s.toNonIndexed();
  });
  return ready.length === 1 ? ready[0] : mergeGeometries(ready, false);
}

export class EnemyBatch {
  readonly group = new THREE.Group();
  private parts: Part[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  /** Per rig node: the shared matrix buffer (null when nothing hangs on the node). */
  private matrices: (THREE.InstancedBufferAttribute | null)[] = [];
  private fx!: THREE.InstancedBufferAttribute;
  private glow!: THREE.InstancedBufferAttribute;
  private eyeFx!: THREE.InstancedBufferAttribute;
  private eyeGlow!: THREE.InstancedBufferAttribute;
  private capacity = 0;
  private used: Uint8Array = new Uint8Array(0);
  private high = 0;
  private dirty = false;

  constructor(readonly rig: Rig, capacity: number) {
    this.group.name = `enemies_${rig.kind}`;
    for (let i = 0; i < rig.nodes.length; i++) {
      const casters: THREE.BufferGeometry[] = [];
      let caster: THREE.Material | undefined;
      let radius = 0;
      for (const m of rig.nodes[i].meshes) {
        const info = m.material.userData.ev as EvMaterialInfo | undefined;
        const material = toFxMaterial(m.material);
        this.parts.push({ node: i, geometry: m.geometry, material, eyes: info?.name === 'eye', shadowOnly: false });
        if (info ? info.castShadow : true) {
          casters.push(m.geometry);
          if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
          radius = Math.max(radius, m.geometry.boundingSphere!.radius);
          caster ??= material;
        }
      }
      if (!casters.length || radius < MIN_SHADOW_RADIUS || !caster) continue;
      const geometry = shadowGeometry(casters);
      if (!geometry) continue;
      const depth = (caster.userData.ev as EvMaterialInfo | undefined)?.shadowMaterial();
      this.parts.push({ node: i, geometry, material: caster, depth, eyes: false, shadowOnly: true });
    }
    this.resize(capacity);
  }

  private resize(capacity: number): void {
    const attr = (n: number, fill: number, old?: THREE.InstancedBufferAttribute): THREE.InstancedBufferAttribute => {
      const a = new Float32Array(capacity * n).fill(fill);
      if (old) a.set(old.array as Float32Array);
      const b = new THREE.InstancedBufferAttribute(a, n);
      b.setUsage(THREE.DynamicDrawUsage);
      return b;
    };
    const first = this.capacity === 0;
    for (const m of this.meshes) { this.group.remove(m); m.dispose(); }
    this.meshes.length = 0;
    this.fx = attr(4, 0, first ? undefined : this.fx);
    this.eyeFx = attr(4, 0, first ? undefined : this.eyeFx);
    this.glow = attr(1, 1, first ? undefined : this.glow);
    this.eyeGlow = attr(1, 1, first ? undefined : this.eyeGlow);
    this.matrices = this.rig.nodes.map((n, i) => (n.meshes.length ? attr(16, 0, this.matrices[i] ?? undefined) : null));
    const used = new Uint8Array(capacity);
    used.set(this.used);
    this.used = used;
    this.capacity = capacity;
    for (const p of this.parts) {
      const geo = shareGeometry(p.geometry);
      geo.setAttribute('aEvFx', p.eyes ? this.eyeFx : this.fx);
      geo.setAttribute('aEvGlow', p.eyes ? this.eyeGlow : this.glow);
      const mesh = new THREE.InstancedMesh(geo, p.material, 1);
      mesh.instanceMatrix = this.matrices[p.node]!;
      mesh.name = `${this.rig.kind}:${this.rig.nodes[p.node].name}${p.shadowOnly ? ':shadow' : ''}`;
      mesh.count = this.high;
      mesh.frustumCulled = false; // instances roam the whole map; the kind is hidden when it has no units
      mesh.matrixAutoUpdate = false;
      if (p.shadowOnly) {
        mesh.layers.set(SHADOW_LAYER);
        mesh.castShadow = true;
        mesh.customDepthMaterial = p.depth;
      } else {
        mesh.receiveShadow = true;
        mesh.castShadow = false;
      }
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  alloc(): number {
    let i = 0;
    while (i < this.capacity && this.used[i]) i++;
    if (i === this.capacity) this.resize(this.capacity * 2);
    this.used[i] = 1;
    if (i >= this.high) this.high = i + 1;
    this.dirty = true;
    return i;
  }

  free(slot: number): void {
    if (slot < 0) return;
    this.used[slot] = 0;
    this.hide(slot);
    while (this.high > 0 && !this.used[this.high - 1]) this.high--;
    this.dirty = true;
  }

  private hide(slot: number): void {
    for (const m of this.matrices) if (m) (m.array as Float32Array).fill(0, slot * 16, slot * 16 + 16);
    this.dirty = true;
  }

  /** Copy a unit's pose and FX channels into its slot. */
  write(u: Unit): void {
    const s = u.slot;
    this.dirty = true;
    if (u.hidden) { this.hide(s); return; }
    const W = u.world, o = s * 16;
    for (let i = 0; i < this.matrices.length; i++) {
      const m = this.matrices[i];
      if (!m) continue;
      const a = m.array as Float32Array;
      for (let k = 0, q = i * 16; k < 16; k++) a[o + k] = W[q + k];
    }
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

  /** Upload what changed this frame. */
  commit(): void {
    const on = this.high > 0;
    this.group.visible = on;
    if (!this.dirty) return;
    this.dirty = false;
    for (const m of this.meshes) m.count = this.high;
    if (!on) return;
    for (const m of this.matrices) if (m) m.needsUpdate = true;
    this.fx.needsUpdate = this.eyeFx.needsUpdate = this.glow.needsUpdate = this.eyeGlow.needsUpdate = true;
  }

  /** Make every material compile during loading: draws one zero-size instance per mesh. */
  warm(on: boolean): void {
    this.group.visible = on || this.high > 0;
    for (const m of this.meshes) m.count = on ? 1 : this.high;
  }

  get drawCalls(): number { return this.meshes.length; }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.group.removeFromParent();
  }
}
