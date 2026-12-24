/** Test helper: the node tree of a shipped GLB as plain Object3Ds (names, transforms, props, one box per mesh; no textures or GPU). */
import { readFileSync, existsSync } from 'node:fs';
import * as THREE from 'three';

interface Gltf {
  scenes: { nodes: number[] }[];
  nodes: { name?: string; children?: number[]; mesh?: number; translation?: number[]; rotation?: number[]; scale?: number[]; extras?: Record<string, unknown> }[];
  meshes: { primitives: { attributes: Record<string, number> }[] }[];
  accessors: { min?: number[]; max?: number[] }[];
}

export function loadRigTree(name: string): THREE.Object3D | null {
  const file = new URL(`../../../public/models/${name}.glb`, import.meta.url);
  if (!existsSync(file)) return null;
  const b = readFileSync(file);
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as Gltf;
  const build = (i: number): THREE.Object3D => {
    const n = j.nodes[i];
    let o: THREE.Object3D;
    if (n.mesh === undefined) o = new THREE.Object3D();
    else {
      const box = new THREE.Box3();
      for (const p of j.meshes[n.mesh].primitives) {
        const a = j.accessors[p.attributes.POSITION];
        box.union(new THREE.Box3(new THREE.Vector3().fromArray(a.min!), new THREE.Vector3().fromArray(a.max!)));
      }
      const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      o = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z).translate(c.x, c.y, c.z));
    }
    o.name = THREE.PropertyBinding.sanitizeNodeName(n.name ?? '');
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    if (n.extras) Object.assign(o.userData, n.extras);
    for (const c of n.children ?? []) o.add(build(c));
    return o;
  };
  const root = new THREE.Group();
  for (const i of j.scenes[0].nodes) root.add(build(i));
  return root;
}
