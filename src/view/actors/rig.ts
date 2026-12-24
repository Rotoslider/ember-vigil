/**
 * RigBatch: draws any number of copies of a small rigid model (core, drone, shell, missile) with one InstancedMesh per
 * material, posed on the GPU from a RigTexture, plus one shadow caster. `spin*` nodes (nested ones too) rotate per
 * instance. Level of detail follows the nearest copy.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYERS } from '../../core/engine';
import { shareGeometry, toFxMaterial } from '../../materials';
import { castWithLod, requestLods, viewDistance, type LodSet } from '../../render';
import { mergeParts, RigTexture } from '../shared/rigTexture';

interface AnimNode { parent: number; rest: THREE.Matrix4; axis: THREE.Vector3; speed: number }
interface Part { mesh: THREE.InstancedMesh; lods: LodSet }

const LODS = [0.004, 0.012, 0.03, 0.07];

const KEEP = new Set(['position', 'normal', 'color', 'tangent']);

/** `axis` props are Blender-space (Z up, glTF export maps Y → −Z); `spinAxis` is already three-space. */
function spinAxis(node: THREE.Object3D): THREE.Vector3 {
  const u = node.userData as { spinAxis?: number[]; axis?: string };
  if (Array.isArray(u.spinAxis) && u.spinAxis.length === 3) return new THREE.Vector3().fromArray(u.spinAxis).normalize();
  const a = String(u.axis ?? 'Z').toUpperCase();
  return a === 'X' ? new THREE.Vector3(1, 0, 0) : a === 'Y' ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
}

function normalized(src: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = src.clone();
  for (const name of Object.keys(g.attributes)) if (!KEEP.has(name)) g.deleteAttribute(name);
  g.applyMatrix4(m);
  return g;
}

const M = new THREE.Matrix4();
const R = new THREE.Matrix4();

export class RigBatch {
  readonly root = new THREE.Group();
  count = 0;
  private nodes: AnimNode[] = [];
  private world: THREE.Matrix4[] = [];
  private parts: Part[] = [];
  private anchors = new Map<string, THREE.Vector3>();
  private tex: RigTexture;
  private bases: THREE.InstancedBufferAttribute;
  private fx: THREE.InstancedBufferAttribute;
  private caster: THREE.InstancedMesh | null = null;
  private near = Infinity;

  constructor(template: THREE.Object3D, readonly capacity: number, name: string) {
    this.root.name = `actors:${name}`;
    template.position.set(0, 0, 0);
    template.quaternion.identity();
    template.scale.setScalar(1);
    template.updateMatrixWorld(true);
    // node 0 is the static body
    this.nodes.push({ parent: -1, rest: new THREE.Matrix4(), axis: new THREE.Vector3(0, 1, 0), speed: 0 });
    const groups = new Map<string, { node: number; material: THREE.Material; shadow: boolean; geos: THREE.BufferGeometry[] }>();
    const visit = (o: THREE.Object3D, node: number, inv: THREE.Matrix4): void => {
      let n = node, base = inv;
      if (/^spin/i.test(o.name)) {
        const speed = Number((o.userData as { speed?: number }).speed ?? 1);
        this.nodes.push({ parent: node, rest: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), axis: spinAxis(o), speed: Number.isFinite(speed) ? speed : 1 });
        n = this.nodes.length - 1;
        base = new THREE.Matrix4().copy(o.matrixWorld).invert();
      }
      if (o.name && !this.anchors.has(o.name)) this.anchors.set(o.name, new THREE.Vector3().setFromMatrixPosition(o.matrixWorld));
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material)) {
        const key = `${n}|${mesh.material.uuid}`;
        let g = groups.get(key);
        if (!g) groups.set(key, g = { node: n, material: mesh.material, shadow: mesh.castShadow, geos: [] });
        g.geos.push(normalized(mesh.geometry, new THREE.Matrix4().multiplyMatrices(base, o.matrixWorld)));
      }
      for (const c of o.children) visit(c, n, base);
    };
    visit(template, 0, new THREE.Matrix4());
    const byMaterial = new Map<THREE.Material, { geometry: THREE.BufferGeometry; bone: number }[]>();
    const casters: THREE.BufferGeometry[] = [];
    for (const g of groups.values()) for (const geometry of g.geos) {
      const list = byMaterial.get(g.material);
      if (list) list.push({ geometry, bone: g.node }); else byMaterial.set(g.material, [{ geometry, bone: g.node }]);
      if (g.shadow) casters.push(geometry.clone().applyMatrix4(this.restWorld(g.node)));
    }
    this.tex = new RigTexture(capacity * this.nodes.length, true);
    this.bases = new THREE.InstancedBufferAttribute(Float32Array.from({ length: capacity }, (_, i) => i * this.nodes.length), 1);
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    for (const [material, list] of byMaterial) {
      const merged = mergeParts(list, true);
      const lods = requestLods(merged, LODS, { groupAttribute: 'aBone' }, `actor_${name}:${this.parts.length}`);
      const geo = shareGeometry(merged);
      geo.setAttribute('aEvFx', this.fx);
      geo.setAttribute('aRigBase', this.bases);
      const mesh = new THREE.InstancedMesh(geo, this.tex.material(toFxMaterial(material)), 1);
      mesh.receiveShadow = true;
      this.addPart(mesh, lods, material.name);
    }
    if (casters.length) {
      // the shadow is cast by the rest pose: at this size nobody can tell a turned rotor from a still one
      for (const c of casters) for (const k of Object.keys(c.attributes)) if (k !== 'position') c.deleteAttribute(k);
      const mixed = casters.some((c) => !c.index);
      const merged = mergeGeometries(mixed ? casters.map((c) => (c.index ? c.toNonIndexed() : c)) : casters);
      if (merged) {
        const mesh = this.caster = new THREE.InstancedMesh(shareGeometry(merged), new THREE.MeshBasicMaterial(), capacity);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.layers.set(LAYERS.SHADOW_ONLY);
        mesh.castShadow = true;
        const lods = requestLods(merged, LODS, { shadow: true }, `actor_${name}:shadow`);
        this.addPart(mesh, lods, 'shadow');
        castWithLod(mesh, lods, () => this.near);
      }
    }
    this.world = this.nodes.map(() => new THREE.Matrix4());
  }

  private addPart(mesh: THREE.InstancedMesh, lods: LodSet, name: string): void {
    mesh.name = `${this.root.name}:${name}`;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    this.parts.push({ mesh, lods });
    this.root.add(mesh);
  }

  private restWorld(node: number): THREE.Matrix4 {
    const m = new THREE.Matrix4();
    for (let k = node; k > 0; k = this.nodes[k].parent) m.premultiply(this.nodes[k].rest);
    return m;
  }

  /** Rest position of a named node in model space, or null. */
  anchor(name: string): THREE.Vector3 | null { return this.anchors.get(name) ?? null; }

  begin(): void { this.count = 0; this.near = Infinity; }

  /** Add one copy. `spin` is the accumulated spin time in seconds, `glow` the emissive gain. */
  push(matrix: THREE.Matrix4, spin: number, glow = 1): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.world[0].copy(matrix);
    for (let k = 1; k < this.nodes.length; k++) {
      const n = this.nodes[k];
      R.makeRotationAxis(n.axis, (spin * n.speed) % (Math.PI * 2));
      this.world[k].multiplyMatrices(this.world[n.parent], M.multiplyMatrices(n.rest, R));
    }
    const e = matrix.elements, base = i * this.nodes.length;
    this.near = Math.min(this.near, viewDistance(e[12], e[13], e[14]));
    for (let k = 0; k < this.nodes.length; k++) {
      this.tex.set(base + k, this.world[k].elements, 0);
      this.tex.setGlow(base + k, glow);
    }
    this.caster?.setMatrixAt(i, matrix);
  }

  end(): void {
    for (let p = 0; p < this.parts.length; p++) {
      const { mesh, lods } = this.parts[p];
      mesh.count = this.count;
      mesh.visible = this.count > 0;
      if (mesh.visible && mesh !== this.caster) mesh.geometry.index = lods.pick(this.near);
    }
    if (!this.count) return;
    this.tex.upload();
    if (this.caster) this.caster.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const p of this.parts) { p.mesh.geometry.dispose(); p.mesh.dispose(); }
    (this.caster?.material as THREE.Material | undefined)?.dispose();
    this.tex.dispose();
    this.root.removeFromParent();
  }
}
