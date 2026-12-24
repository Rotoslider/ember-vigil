/**
 * Cheaper drawing for scenery that never moves: LOD for ordinary and instanced meshes (`StaticLods`), merging of a
 * model's parts per material (`mergeStatic`), and one depth-only mesh that casts the shadows of everything
 * (`ShadowBake`), so a whole platform costs one draw per shadow cascade.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYERS, type QualityLevel } from '../core/engine';
import type { PartSpin } from '../materials';
import { lodView, requestLods, viewDistance, type LodSet } from '../render';

/** GLB contract: `axis` is a Blender-local axis name; convert to three.js local space. */
export function resolveSpinAxis(node: THREE.Object3D): THREE.Vector3 {
  const u = node.userData as { spinAxis?: number[]; axis?: string };
  if (Array.isArray(u.spinAxis) && u.spinAxis.length === 3) return new THREE.Vector3(u.spinAxis[0], u.spinAxis[1], u.spinAxis[2]).normalize();
  const a = typeof u.axis === 'string' ? u.axis.toUpperCase() : 'Z';
  if (a === 'X') return new THREE.Vector3(1, 0, 0);
  if (a === 'Y') return new THREE.Vector3(0, 0, -1);
  return new THREE.Vector3(0, 1, 0);
}

/** How a mesh turns if it hangs below a `spin*` node, in the space of the model root (`inv` = root world matrix inverse). */
export function spinOf(mesh: THREE.Object3D, inv: THREE.Matrix4): PartSpin | undefined {
  for (let n: THREE.Object3D | null = mesh; n; n = n.parent) {
    if (!/^spin/i.test(n.name) || (n as THREE.Mesh).isMesh && n.parent && /^spin/i.test(n.parent.name)) continue;
    const speed = Number((n.userData as { speed?: number }).speed ?? 0.6), m = new THREE.Matrix4().multiplyMatrices(inv, n.matrixWorld);
    if (!Number.isFinite(speed) || speed === 0) return undefined;
    return { pivot: new THREE.Vector3().setFromMatrixPosition(m), axis: resolveSpinAxis(n).transformDirection(m), speed };
  }
  return undefined;
}

const ERRORS = [0.012, 0.035, 0.08];
/** Shadow casters may deviate this much, metres (about one shadow texel at the gameplay camera). */
const SHADOW_ERROR: Record<QualityLevel, number> = { ultra: 0.07, high: 0.1, medium: 0.14, low: 0.18 };

function shallowGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.index = src.index;
  for (const n of Object.keys(src.attributes)) g.setAttribute(n, src.attributes[n]);
  if (!src.boundingSphere) src.computeBoundingSphere();
  g.boundingSphere = src.boundingSphere;
  g.boundingBox = src.boundingBox;
  return g;
}

export class StaticLods {
  private items: { mesh: THREE.Mesh; lods: LodSet; scale: number }[] = [];
  private x = Infinity; private y = 0; private z = 0; private mpp = 0; private age = 0;

  /** Give a static mesh levels of detail. World matrices must be final. */
  add(mesh: THREE.Mesh): void {
    if (Array.isArray(mesh.material) || mesh.geometry.getAttribute('position').count < 60) return;
    const e = (mesh.material as THREE.MeshStandardMaterial).emissive as THREE.Color | undefined;
    const lods = requestLods(mesh.geometry, ERRORS, { vanish: !!e && e.r + e.g + e.b === 0, groupAttribute: mesh.geometry.getAttribute('aEvMat') ? 'aEvMat' : undefined });
    mesh.geometry = shallowGeometry(mesh.geometry);
    mesh.updateWorldMatrix(true, false);
    this.items.push({ mesh, lods, scale: mesh.matrixWorld.getMaxScaleOnAxis() });
  }

  dispose(): void {
    for (const it of this.items) it.mesh.geometry.dispose();
    this.items = [];
  }

  private distance(mesh: THREE.Mesh): number {
    const inst = mesh as THREE.InstancedMesh;
    if (!inst.isInstancedMesh) {
      const s = mesh.geometry.boundingSphere!, e = mesh.matrixWorld.elements, c = s.center;
      return Math.max(0, viewDistance(e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12], e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13], e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14]) - s.radius);
    }
    const a = inst.instanceMatrix.array;
    let best = Infinity;
    for (let i = 0; i < inst.count; i++) {
      const o = i * 16, dx = a[o + 12] - lodView.x, dy = a[o + 13] - lodView.y, dz = a[o + 14] - lodView.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    return Math.max(0, Math.sqrt(best) - mesh.geometry.boundingSphere!.radius);
  }

  update(dt: number): void {
    this.age += dt;
    const moved = Math.abs(lodView.x - this.x) + Math.abs(lodView.y - this.y) + Math.abs(lodView.z - this.z);
    if (moved < 1 && this.mpp === lodView.metresPerPixel && this.age < 0.5) return;
    this.age = 0;
    this.x = lodView.x; this.y = lodView.y; this.z = lodView.z; this.mpp = lodView.metresPerPixel;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const index = it.lods.forError((this.distance(it.mesh) * lodView.metresPerPixel) / it.scale);
      it.mesh.geometry.index = index;
      it.mesh.visible = index.count > 0;
    }
  }
}

/**
 * Merge the parts of `root` that share a material into one mesh each. Subtrees for which `keep` returns true (moving
 * parts) stay as they are. Returns the new geometries for the caller to dispose.
 */
export function mergeStatic(root: THREE.Object3D, keep: (o: THREE.Object3D) => boolean): THREE.BufferGeometry[] {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map<string, THREE.Mesh[]>();
  const visit = (o: THREE.Object3D): void => {
    if (keep(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(m.material) && m.geometry.index) {
      const attrs = Object.keys(m.geometry.attributes).sort().map((n) => `${n}${m.geometry.attributes[n].itemSize}`).join();
      const key = `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${m.renderOrder}|${m.layers.mask}|${attrs}`;
      const list = groups.get(key);
      if (list) list.push(m); else groups.set(key, [m]);
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  const owned: THREE.BufferGeometry[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map((m) => m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
    const geo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!geo) continue;
    geo.computeBoundingSphere();
    const first = list[0], mesh = new THREE.Mesh(geo, first.material);
    mesh.name = `${first.name || root.name}:merged`;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    mesh.layers.mask = first.layers.mask;
    mesh.customDepthMaterial = first.customDepthMaterial;
    for (const m of list) {
      // keep the node (anchors and moving children hang below it), drop only its drawing
      if (m.children.length) { m.visible = true; m.layers.mask = 0; m.castShadow = false; } else m.removeFromParent();
    }
    root.add(mesh);
    owned.push(geo);
  }
  return owned;
}

/** Collects casters, then replaces them by one simplified position-only mesh as soon as the simplifier is done. */
export class ShadowBake {
  private casters: { mesh: THREE.Mesh; lods: LodSet }[] = [];
  private baked: THREE.Mesh | null = null;
  private dead = false;
  private error: number;

  constructor(quality: QualityLevel) { this.error = SHADOW_ERROR[quality]; }

  /** Register a static mesh; it keeps casting by itself until the bake is ready. */
  add(mesh: THREE.Mesh): void {
    if (!mesh.castShadow || mesh.layers.mask === 0) return;
    mesh.updateWorldMatrix(true, false);
    this.casters.push({ mesh, lods: requestLods(mesh.geometry, [this.error], { shadow: true }) });
  }

  async finish(parent: THREE.Object3D): Promise<void> {
    await Promise.all(this.casters.map((c) => c.lods.ready));
    if (this.dead || !this.casters.length) return;
    parent.updateWorldMatrix(true, true);
    const v = new THREE.Vector3(), world = new THREE.Matrix4(), inst = new THREE.Matrix4();
    let nv = 0, ni = 0;
    // only the vertices a simplified index still uses are copied
    const plans = this.casters.map(({ mesh, lods }) => {
      const index = lods.forError(this.error), P = mesh.geometry.getAttribute('position');
      const remap = new Int32Array(P.count).fill(-1), used: number[] = [];
      for (let i = 0; i < index.count; i++) { const q = index.getX(i); if (remap[q] < 0) { remap[q] = used.length; used.push(q); } }
      const im = mesh as THREE.InstancedMesh, copies = im.isInstancedMesh ? im.count : 1;
      nv += used.length * copies; ni += index.count * copies;
      return { mesh, index, P, remap, used, copies };
    });
    const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni);
    let o = 0, k = 0;
    for (const p of plans) for (let c = 0; c < p.copies; c++) {
      world.copy(p.mesh.matrixWorld);
      if ((p.mesh as THREE.InstancedMesh).isInstancedMesh) { (p.mesh as THREE.InstancedMesh).getMatrixAt(c, inst); world.multiply(inst); }
      for (let i = 0; i < p.used.length; i++) v.fromBufferAttribute(p.P, p.used[i]).applyMatrix4(world).toArray(pos, (o + i) * 3);
      for (let i = 0; i < p.index.count; i++) idx[k++] = o + p.remap[p.index.getX(i)];
      o += p.used.length;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    mesh.name = 'static_shadow';
    mesh.castShadow = true;
    mesh.layers.set(LAYERS.SHADOW_ONLY);
    mesh.matrixAutoUpdate = false;
    // positions are in world space already
    parent.updateWorldMatrix(true, false);
    mesh.matrix.copy(parent.matrixWorld).invert();
    parent.add(mesh);
    for (const c of this.casters) c.mesh.castShadow = false;
    this.casters = [];
    this.baked = mesh;
  }

  dispose(): void {
    this.dead = true;
    this.casters = [];
    if (!this.baked) return;
    this.baked.removeFromParent();
    this.baked.geometry.dispose();
    (this.baked.material as THREE.Material).dispose();
    this.baked = null;
  }
}
