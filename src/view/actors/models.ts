/** Actor models: the GLB when it exists, otherwise a procedural stand-in good enough to ship. */
import * as THREE from 'three';
import type { AssetStoreApi, MaterialLibraryApi } from '../../core/engine';
import { bakeVertexMasks } from '../../materials';

export type ActorModel = 'ember_core' | 'drone_warden' | 'projectile_shell' | 'projectile_missile';

class Kit {
  readonly root = new THREE.Group();
  constructor(private mats: MaterialLibraryApi) {}
  add(mat: THREE.Material | string, geo: THREE.BufferGeometry, parent: THREE.Object3D = this.root, x = 0, y = 0, z = 0): THREE.Mesh {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    bakeVertexMasks(g);
    const m = new THREE.Mesh(g, typeof mat === 'string' ? this.mats.get(mat) : mat);
    m.position.set(x, y, z);
    m.castShadow = mat !== 'ember';
    parent.add(m);
    return m;
  }
  spin(name: string, axis: [number, number, number], speed: number, parent: THREE.Object3D = this.root, x = 0, y = 0, z = 0): THREE.Object3D {
    const o = new THREE.Object3D();
    o.name = name;
    o.userData = { spinAxis: axis, speed };
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  }
  empty(name: string, x: number, y: number, z: number): void {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(x, y, z);
    this.root.add(o);
  }
}

/** Ring with a rectangular section around +Y. */
function band(r: number, w: number, t: number, segs = 56): THREE.BufferGeometry {
  const h = w / 2, c = t * 0.25;
  const pts = [[r - t / 2, -h + c], [r - t / 2 + c, -h], [r + t / 2 - c, -h], [r + t / 2, -h + c], [r + t / 2, h - c], [r + t / 2 - c, h], [r - t / 2 + c, h], [r - t / 2, h - c], [r - t / 2, -h + c]];
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), segs);
}

function emberCore(mats: MaterialLibraryApi): THREE.Group {
  const k = new Kit(mats);
  k.add('ember', new THREE.IcosahedronGeometry(0.21, 4)).name = 'core';
  const outer = k.spin('spin_outer', [0, 1, 0], 0.9);
  const a = band(0.385, 0.075, 0.035); a.rotateX(Math.PI / 2);
  k.add('copper', a, outer);
  for (let i = 0; i < 8; i++) {
    const g = new THREE.BoxGeometry(0.1, 0.03, 0.05);
    g.translate(0, 0.405, 0); g.rotateZ((i / 8) * Math.PI * 2);
    k.add(i % 2 ? 'hull_primary' : 'metal_dark', g, outer);
  }
  const mid = k.spin('spin_mid', [1, 0, 0], -1.4, outer);
  k.add('metal_bare', band(0.325, 0.05, 0.026), mid);
  const inner = k.spin('spin_inner', [0, 0, 1], 2, mid);
  const c = band(0.272, 0.036, 0.02); c.rotateZ(Math.PI / 2);
  k.add('copper', c, inner);
  return k.root;
}

function drone(mats: MaterialLibraryApi, signature: string): THREE.Group {
  const k = new Kit(mats);
  const glow = mats.variant('emissive_primary', { emissive: signature, emissiveIntensity: 5 });
  const hull = new THREE.SphereGeometry(0.34, 28, 18); hull.scale(0.82, 0.46, 1.3);
  k.add('hull_primary', hull);
  const belly = new THREE.CapsuleGeometry(0.16, 0.44, 6, 18); belly.rotateX(Math.PI / 2);
  k.add('metal_dark', belly, k.root, 0, -0.1, -0.02);
  const canopy = new THREE.SphereGeometry(0.2, 22, 14); canopy.scale(0.9, 0.55, 1.15);
  k.add('glass_dark', canopy, k.root, 0, 0.08, 0.2);
  const eye = new THREE.SphereGeometry(0.075, 16, 12);
  k.add(glow, eye, k.root, 0, -0.06, 0.41);
  const fin = new THREE.BoxGeometry(0.03, 0.2, 0.26); fin.rotateX(-0.35);
  k.add('hull_secondary', fin, k.root, 0, 0.17, -0.34);
  k.add(glow, new THREE.BoxGeometry(0.035, 0.03, 0.16), k.root, 0, 0.255, -0.37);
  for (const sx of [-1, 1]) {
    const gun = new THREE.CylinderGeometry(0.024, 0.03, 0.42, 10); gun.rotateX(Math.PI / 2);
    k.add('metal_heat', gun, k.root, sx * 0.13, -0.14, 0.3);
    for (const sz of [-1, 1]) {
      const x = sx * 0.56, z = sz * 0.46;
      const arm = new THREE.BoxGeometry(0.44, 0.05, 0.1); arm.rotateY(-Math.atan2(z * 0.8, x));
      k.add('hull_secondary', arm, k.root, x * 0.58, 0.02, z * 0.58);
      k.add('hull_primary', band(0.265, 0.12, 0.04, 40), k.root, x, 0.03, z);
      k.add(glow, band(0.244, 0.024, 0.012, 40), k.root, x, -0.02, z);
      k.add('metal_dark', new THREE.CylinderGeometry(0.05, 0.065, 0.13, 14), k.root, x, 0.02, z);
      const rotor = k.spin(`spin_rotor${sx > 0 ? 'R' : 'L'}${sz > 0 ? 'F' : 'B'}`, [0, 1, 0], sx * sz * 38, k.root, x, 0.07, z);
      for (let i = 0; i < 3; i++) {
        const blade = new THREE.BoxGeometry(0.2, 0.01, 0.055); blade.rotateX(0.35); blade.translate(0.125, 0, 0); blade.rotateY((i / 3) * Math.PI * 2);
        k.add('carbon', blade, rotor);
      }
    }
  }
  k.add('metal_bare', new THREE.CylinderGeometry(0.07, 0.045, 0.09, 16), k.root, 0, -0.29, 0);
  k.empty('tow_anchor', 0, -0.34, 0);
  k.empty('muzzle1', 0.13, -0.14, 0.52);
  k.empty('muzzle2', -0.13, -0.14, 0.52);
  return k.root;
}

function shell(mats: MaterialLibraryApi, signature: string): THREE.Group {
  const k = new Kit(mats);
  const glow = mats.variant('emissive_primary', { emissive: signature, emissiveIntensity: 7 });
  const body = new THREE.LatheGeometry([[0, -0.36], [0.15, -0.34], [0.19, -0.26], [0.19, 0.08], [0.15, 0.24], [0.07, 0.38], [0, 0.42]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  body.rotateX(Math.PI / 2);
  k.add('metal_dark', body);
  for (const z of [-0.18, -0.02]) { const b = band(0.196, 0.055, 0.03, 32); b.rotateX(Math.PI / 2); k.add(glow, b, k.root, 0, 0, z); }
  for (let i = 0; i < 4; i++) { const f = new THREE.BoxGeometry(0.02, 0.17, 0.16); f.translate(0, 0.22, -0.3); f.rotateZ((i / 4) * Math.PI * 2); k.add('hull_primary', f); }
  return k.root;
}

function missile(mats: MaterialLibraryApi, signature: string): THREE.Group {
  const k = new Kit(mats);
  const glow = mats.variant('emissive_primary', { emissive: signature, emissiveIntensity: 7 });
  const body = new THREE.LatheGeometry([[0, -0.5], [0.06, -0.5], [0.075, -0.44], [0.075, 0.24], [0.06, 0.38], [0.025, 0.5], [0, 0.52]].map(([x, y]) => new THREE.Vector2(x, y)), 20);
  body.rotateX(Math.PI / 2);
  k.add('hull_primary', body);
  const nose = band(0.08, 0.05, 0.012, 24); nose.rotateX(Math.PI / 2); k.add('hull_accent', nose, k.root, 0, 0, 0.2);
  const noz = new THREE.CylinderGeometry(0.045, 0.062, 0.07, 16); noz.rotateX(Math.PI / 2); k.add('metal_heat', noz, k.root, 0, 0, -0.52);
  const burn = new THREE.SphereGeometry(0.045, 12, 10); k.add(glow, burn, k.root, 0, 0, -0.55);
  for (let i = 0; i < 4; i++) {
    for (const [z, h] of [[-0.4, 0.13], [0.08, 0.08]]) { const f = new THREE.BoxGeometry(0.014, h, 0.13); f.translate(0, 0.07 + h / 2, z); f.rotateZ((i / 4 + 0.125) * Math.PI * 2); k.add('metal_dark', f); }
  }
  return k.root;
}

export async function loadActorModel(assets: AssetStoreApi, mats: MaterialLibraryApi, name: ActorModel, signature: string): Promise<THREE.Object3D> {
  const obj = await assets.load(name);
  if (!obj.userData.placeholder) {
    mats.apply(obj, { signatureColor: signature });
    return obj;
  }
  switch (name) {
    case 'ember_core': return emberCore(mats);
    case 'drone_warden': return drone(mats, signature);
    case 'projectile_shell': return shell(mats, signature);
    case 'projectile_missile': return missile(mats, signature);
  }
}
