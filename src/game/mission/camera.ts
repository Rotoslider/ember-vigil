/** Camera framing maths: the gameplay shot that fits the whole platform under the HUD. */
import * as THREE from 'three';
import { CELL, LEVEL_H, levelAt } from '../../core/types';
import type { MapDef, Vec3 } from '../../core/types';

export interface Framing { pos: Vec3; distance: number; yawDeg: number; pitchDeg: number }

/** World-space rectangle covered by the platform (everything that is not '.'). */
export function platformBounds(map: MapDef): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let z = 0; z < map.height; z++) for (let x = 0; x < map.width; x++) {
    if ((map.cells[z][x] ?? '.') === '.') continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z + 1);
  }
  if (x1 < x0) return { minX: 0, minZ: 0, maxX: map.width * CELL, maxZ: map.height * CELL };
  return { minX: x0 * CELL, minZ: z0 * CELL, maxX: x1 * CELL, maxZ: z1 * CELL };
}

/** Smallest distance at which every platform corner is inside the safe area of the screen. */
export function gameplayFraming(map: MapDef, fovDeg: number, aspect: number, yawDeg = 24, pitchDeg = 52): Framing {
  const b = platformBounds(map);
  const pos = { x: (b.minX + b.maxX) / 2, y: levelAt(map, Math.floor(map.width / 2), Math.floor(map.height / 2)) * LEVEL_H, z: (b.minZ + b.maxZ) / 2 };
  const cam = new THREE.PerspectiveCamera(fovDeg, aspect, 0.5, 5000);
  const yaw = THREE.MathUtils.degToRad(yawDeg), pitch = THREE.MathUtils.degToRad(pitchDeg);
  const v = new THREE.Vector3();
  const fits = (d: number): boolean => {
    cam.position.set(pos.x + Math.sin(yaw) * Math.cos(pitch) * d, pos.y + Math.sin(pitch) * d, pos.z + Math.cos(yaw) * Math.cos(pitch) * d);
    cam.lookAt(pos.x, pos.y, pos.z);
    cam.updateMatrixWorld();
    for (const x of [b.minX, b.maxX]) for (const z of [b.minZ, b.maxZ]) {
      v.set(x, pos.y, z).project(cam);
      if (v.z > 1 || Math.abs(v.x) > 0.97 || v.y > 0.84 || v.y < -0.76) return false;
    }
    return true;
  };
  let lo = 20, hi = 400;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return { pos, distance: Math.min(hi, 230), yawDeg, pitchDeg };
}
