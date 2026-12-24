/**
 * Procedural stand-in rigs, used only while a tower GLB is missing. They follow the same node contract as the real
 * models (yaw, pitch, barrel*, muzzle*, spin*, glow*, anim_*, fx_*), so every animation and weapon effect works with them.
 */
import * as THREE from 'three';
import type { TowerKind } from '../../core/types';

const mats = new Map<string, THREE.Material>();
/** Placeholder material that only carries a palette name; materials.apply() swaps it. */
function named(n: string): THREE.Material {
  let m = mats.get(n);
  if (!m) { m = new THREE.MeshBasicMaterial(); m.name = n; mats.set(n, m); }
  return m;
}

const cyl = (r0: number, r1: number, h: number, seg = 24): THREE.BufferGeometry => new THREE.CylinderGeometry(r0, r1, h, seg);
const tube = (r: number, len: number): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, len, 18).rotateX(Math.PI / 2).translate(0, 0, len / 2);
const box = (x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(x, y, z, 1, 1, 1);
const torus = (R: number, r: number): THREE.BufferGeometry => new THREE.TorusGeometry(R, r, 12, 48).rotateX(Math.PI / 2);

export function createStandin(kind: TowerKind, mark: number, name: string): THREE.Object3D {
  const root = new THREE.Object3D();
  root.name = name;
  root.userData.evSpace = 'object';
  const node = (n: string, parent: THREE.Object3D, x = 0, y = 0, z = 0, ud: Record<string, unknown> = {}): THREE.Object3D => {
    const o = new THREE.Object3D(); o.name = n; o.position.set(x, y, z); Object.assign(o.userData, ud); parent.add(o); return o;
  };
  const mesh = (n: string, parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: string, x = 0, y = 0, z = 0, ud: Record<string, unknown> = {}): THREE.Mesh => {
    const m = new THREE.Mesh(geo, named(mat)); m.name = n; m.position.set(x, y, z); Object.assign(m.userData, ud); parent.add(m); return m;
  };
  const k = 1 + mark * 0.12;

  mesh('base', root, cyl(1.45, 1.65, 0.3, 8), 'hull_secondary', 0, 0.15, 0);
  mesh('base1', root, cyl(1.1, 1.35, 0.42, 24), 'hull_primary', 0, 0.5, 0);
  mesh('glow_ring', root, torus(1.18, 0.05), 'emissive_primary', 0, 0.72, 0);
  for (let i = 0; i < 4; i++) { const a = (i + 0.5) * Math.PI / 2; mesh('foot', root, box(0.5, 0.36, 0.5), 'metal_dark', Math.sin(a) * 1.3, 0.2, Math.cos(a) * 1.3); }

  const gun = (h: number, muzzles: [number, number][], len: number, rad: number, barrelMat = 'metal_heat'): { yaw: THREE.Object3D; pitch: THREE.Object3D } => {
    const yaw = node('yaw', root, 0, 0.75, 0);
    mesh('mount', yaw, cyl(0.7, 0.9, 0.35), 'metal_dark', 0, 0.15, 0);
    mesh('fork', yaw, box(0.22, h, 0.7), 'hull_primary', -0.72 * k, h / 2, 0);
    mesh('fork', yaw, box(0.22, h, 0.7), 'hull_primary', 0.72 * k, h / 2, 0);
    const pitch = node('pitch', yaw, 0, h * 0.8, 0);
    muzzles.forEach(([x, y], i) => {
      mesh(`barrel${i + 1}`, pitch, tube(rad, len), barrelMat, x, y, 0.3);
      node(`muzzle${i + 1}`, pitch, x, y, 0.3 + len);
    });
    node('fx_main', pitch, 0, 0, 0.3 + len);
    return { yaw, pitch };
  };

  switch (kind) {
    case 'sentry': {
      const { pitch } = gun(1.0, mark < 2 ? [[-0.35, 0], [0.35, 0]] : [[-0.5, 0], [-0.25, 0], [0.25, 0], [0.5, 0]], 1.3, 0.09);
      mesh('body', pitch, box(1.15 * k, 0.6, 1.1), 'hull_primary');
      mesh('glow_sight', pitch, box(0.4, 0.1, 0.1), 'emissive_primary', 0, 0.35, 0.5);
      node('fx_eject', pitch, 0.6, 0, -0.1); node('fx_eject2', pitch, -0.6, 0, -0.1);
      break;
    }
    case 'scorch': {
      const { yaw, pitch } = gun(0.8, [[0, 0]], 1.1, 0.22);
      mesh('tank', yaw, new THREE.CapsuleGeometry(0.34, 0.7, 6, 18), 'hull_accent', -0.45, 0.8, -0.7);
      mesh('tank', yaw, new THREE.CapsuleGeometry(0.34, 0.7, 6, 18), 'hull_accent', 0.45, 0.8, -0.7);
      mesh('body', pitch, box(0.9, 0.7, 0.9), 'hull_primary');
      mesh('glow_pilot', pitch, torus(0.24, 0.05).rotateX(Math.PI / 2), 'emissive_primary', 0, 0, 1.36);
      break;
    }
    case 'lance': {
      const { pitch } = gun(2.6 * k, [[0, 0]], 1.2, 0.12, 'metal_bare');
      for (let i = 0; i < 3; i++) mesh(`glow_lens${i}`, pitch, torus(0.42 - i * 0.1, 0.05).rotateX(Math.PI / 2), 'emissive_primary', 0, 0, 0.4 + i * 0.45);
      mesh('body', pitch, new THREE.SphereGeometry(0.42, 28, 18), 'glass_dark');
      mesh('spin_cap', root, torus(0.75, 0.1), 'copper', 0, 1.5, 0, { axis: 'Z', speed: 1.2 });
      break;
    }
    case 'rail': {
      const { yaw, pitch } = gun(1.1, [[0, 0]], 2.6, 0.1);
      mesh('rail', pitch, box(0.16, 0.42, 3.0), 'metal_bare', -0.26, 0, 1.4);
      mesh('rail', pitch, box(0.16, 0.42, 3.0), 'metal_bare', 0.26, 0, 1.4);
      mesh('glow_rail', pitch, box(0.24, 0.08, 2.8), 'emissive_primary', 0, 0.1, 1.4);
      mesh('body', pitch, box(1.0, 0.8, 1.4), 'hull_primary', 0, 0, -0.4);
      mesh('weight', yaw, box(1.2, 0.8, 0.6), 'hull_secondary', 0, 0.6, -1.0);
      node('fx_charge', pitch, 0, 0, 0.4);
      break;
    }
    case 'mortar': {
      const { yaw, pitch } = gun(0.9, [[0, 0]], 1.5, 0.42, 'metal_dark');
      mesh('glow_bore', pitch, torus(0.44, 0.06).rotateX(Math.PI / 2), 'emissive_primary', 0, 0, 1.75);
      mesh('body', pitch, new THREE.SphereGeometry(0.62, 28, 18), 'hull_primary');
      mesh('anim_hoist', yaw, box(0.4, 0.4, 0.4), 'hazard', 0.95, 0.3, -0.6, { motion: 'slide', axis: 'Z', dist: 0.8 });
      break;
    }
    case 'javelin': {
      const cells: [number, number][] = [];
      const nx = mark < 2 ? 3 : 4, ny = mark < 2 ? 2 : 3;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) cells.push([(i - (nx - 1) / 2) * 0.4, (j - (ny - 1) / 2) * 0.4]);
      const yaw = node('yaw', root, 0, 0.75, 0);
      mesh('arm', yaw, box(0.4, 1.1, 0.5), 'hull_secondary', 0, 0.5, 0);
      const pitch = node('pitch', yaw, 0, 1.2, 0);
      mesh('pod', pitch, box(nx * 0.42, ny * 0.42, 1.4), 'hull_primary');
      cells.forEach(([x, y], i) => { mesh(`glow_cell${i}`, pitch, tube(0.13, 0.05), 'emissive_primary', x, y, 0.7); node(`muzzle${i + 1}`, pitch, x, y, 0.78); });
      node('fx_main', pitch, 0, 0, 0.8);
      mesh('spin_dish', yaw, new THREE.SphereGeometry(0.4, 20, 8, 0, Math.PI), 'metal_bare', 0, 1.9, -0.4, { axis: 'Z', speed: 1.5 });
      break;
    }
    case 'stasis': {
      for (let i = 0; i < 3; i++) { const a = i * 2.094; mesh('arm', root, box(0.22, 1.7, 0.4), 'hull_primary', Math.sin(a) * 1.1, 1.4, Math.cos(a) * 1.1).rotation.set(0, a, 0); }
      mesh('spin_ring', root, new THREE.TorusGeometry(0.75, 0.08, 12, 48).rotateX(1.2), 'metal_bare', 0, 1.8, 0, { axis: 'Z', speed: 0.9 });
      mesh('glow_core', root, new THREE.SphereGeometry(0.34, 28, 18), 'emissive_primary', 0, 1.8, 0);
      node('fx_main', root, 0, 1.8, 0);
      break;
    }
    case 'quake': {
      for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; mesh('leg', root, box(0.24, 3.0, 0.3), 'hull_primary', Math.sin(a) * 1.0, 1.9, Math.cos(a) * 1.0); }
      mesh('crown', root, cyl(1.15, 1.15, 0.3), 'hull_secondary', 0, 3.4, 0);
      const h = mesh('anim_hammer', root, cyl(0.5, 0.62, 1.2), 'metal_dark', 0, 1.35, 0, { motion: 'slide', axis: 'Z', dist: 1.25 });
      mesh('glow_hammer', h, torus(0.58, 0.05), 'emissive_primary', 0, -0.3, 0);
      node('fx_main', root, 0, 0.75, 0);
      break;
    }
    case 'arc': {
      mesh('column', root, cyl(0.24, 0.42, 2.6), 'ceramic', 0, 1.9, 0);
      for (let i = 0; i < 3 + mark; i++) mesh('coil', root, torus(0.62 - i * 0.07, 0.11), 'copper', 0, 1.3 + i * 0.42, 0);
      mesh('glow_top', root, new THREE.SphereGeometry(0.38, 28, 18), 'emissive_primary', 0, 3.4, 0);
      node('fx_main', root, 0, 3.4, 0);
      break;
    }
    case 'beacon': {
      mesh('mast', root, cyl(0.12, 0.24, 3.4), 'metal_bare', 0, 2.3, 0);
      const s = node('spin_head', root, 0, 3.4, 0, { axis: 'Z', speed: 1.1 });
      mesh('dish', s, new THREE.SphereGeometry(0.75, 28, 12, 0, Math.PI * 2, 0, 1.0).rotateX(-Math.PI / 2), 'hull_primary', 0, 0, 0.55);
      mesh('glow_holo', root, torus(0.6, 0.04), 'emissive_primary', 0, 4.1, 0);
      node('fx_main', root, 0, 4.1, 0);
      break;
    }
    case 'dronebay': {
      mesh('deck', root, cyl(1.5, 1.5, 0.3, 8), 'hull_primary', 0, 0.9, 0);
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        const p = node(`leafpivot${i}`, root, 0, 1.08, 0); p.rotation.y = a;
        mesh(`anim_iris${i}`, p, box(0.62, 0.06, 0.6), 'metal_dark', 0, 0, 0.32, { motion: 'slide', axis: 'Y', dist: -0.6 });
      }
      for (let i = 0; i < 2 + mark; i++) {
        const a = i * Math.PI * 2 / (2 + mark), x = Math.sin(a) * 1.1, z = Math.cos(a) * 1.1;
        mesh(`glow_pad${i}`, root, torus(0.34, 0.035), 'emissive_primary', x, 1.08, z);
        node(`fx_pad${i}`, root, x, 1.2, z);
      }
      node('fx_main', root, 0, 1.2, 0);
      break;
    }
  }
  return root;
}
