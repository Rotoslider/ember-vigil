/**
 * RigBatch: draws any number of copies of a small rigid model (core, drone, shell, missile) with one
 * InstancedMesh per (animated part, material). `spin*` nodes (nested ones too) rotate per instance.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createInstancedFx, type InstancedFx } from '../../materials';

interface AnimNode { parent: number; rest: THREE.Matrix4; axis: THREE.Vector3; speed: number }
interface Part { node: number; fx: InstancedFx }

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
    for (const g of groups.values()) {
      // a merge needs one attribute set; keep what every geometry has
      if (g.geos.some((x) => !x.index)) g.geos = g.geos.map((x) => (x.index ? x.toNonIndexed() : x));
      const common = [...KEEP].filter((k) => g.geos.every((x) => x.hasAttribute(k)));
      for (const x of g.geos) for (const k of Object.keys(x.attributes)) if (!common.includes(k)) x.deleteAttribute(k);
      const geo = g.geos.length > 1 ? mergeGeometries(g.geos) : g.geos[0];
      if (!geo) continue;
      const mesh = new THREE.InstancedMesh(geo, g.material, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = g.shadow;
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.parts.push({ node: g.node, fx: createInstancedFx(mesh) });
      this.root.add(mesh);
    }
    this.world = this.nodes.map(() => new THREE.Matrix4());
  }

  /** Rest position of a named node in model space, or null. */
  anchor(name: string): THREE.Vector3 | null { return this.anchors.get(name) ?? null; }

  begin(): void { this.count = 0; }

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
    for (let p = 0; p < this.parts.length; p++) {
      const part = this.parts[p];
      part.fx.mesh.setMatrixAt(i, this.world[part.node]);
      part.fx.glow[i] = glow;
    }
  }

  end(): void {
    for (let p = 0; p < this.parts.length; p++) {
      const { mesh } = this.parts[p].fx;
      mesh.count = this.count;
      if (!this.count) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.getAttribute('aEvGlow').needsUpdate = true;
    }
  }

  dispose(): void {
    for (const p of this.parts) p.fx.mesh.dispose();
    this.root.removeFromParent();
  }
}
