/** Spent brass thrown out by Sentry guns: one InstancedMesh, tiny CPU ballistics, one bounce. */
import * as THREE from 'three';
import type { MaterialLibraryApi } from '../../core/engine';
import { materialTwin } from '../../materials';

const CAP = 256;
const LIFE = 1.3;
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _m = new THREE.Matrix4();

export class Casings {
  private mesh: THREE.InstancedMesh;
  private d = new Float32Array(CAP * 9); // x y z vx vy vz age ground spin
  private next = 0;
  private live = 0;
  constructor(private parent: THREE.Object3D, materials: MaterialLibraryApi) {
    const g = new THREE.CylinderGeometry(0.045, 0.05, 0.2, 8);
    this.mesh = new THREE.InstancedMesh(g, materialTwin(materials.get('copper'), 'instanced'), CAP);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.mesh.raycast = () => undefined;
    this.clear();
    parent.add(this.mesh);
  }
  eject(x: number, y: number, z: number, vx: number, vy: number, vz: number, ground: number): void {
    const o = this.next * 9; this.next = (this.next + 1) % CAP;
    const d = this.d;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz; d[o + 6] = 0; d[o + 7] = ground; d[o + 8] = this.next * 1.7;
    this.live = LIFE;
  }
  clear(): void { for (let i = 0; i < CAP; i++) this.d[i * 9 + 6] = LIFE; this.live = 0; }
  update(dt: number): void {
    this.mesh.visible = this.live > 0;
    if (this.live <= 0) return;
    this.live -= dt;
    const d = this.d, arr = this.mesh.instanceMatrix.array as Float32Array;
    let n = 0;
    for (let i = 0; i < CAP; i++) {
      const o = i * 9;
      if (d[o + 6] >= LIFE) continue;
      d[o + 6] += dt;
      d[o + 4] -= 16 * dt;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt;
      if (d[o + 1] < d[o + 7] && d[o + 4] < 0) { d[o + 1] = d[o + 7]; d[o + 4] *= -0.35; d[o + 3] *= 0.5; d[o + 5] *= 0.5; }
      const a = d[o + 6], sp = d[o + 8] + Math.min(a, 0.7) * 22;
      _e.set(sp, sp * 0.6, 1.2);
      _s.setScalar(Math.min(1, (LIFE - a) * 5));
      _m.compose(_p.set(d[o], d[o + 1], d[o + 2]), _q.setFromEuler(_e), _s).toArray(arr, n++ * 16);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose(): void { this.parent.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.dispose(); }
}
