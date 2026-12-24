/** Things every actor sub-system shares. */
import * as THREE from 'three';
import type { ViewContext } from '../types';
import type { GlowSprites, GroundMarks, FxShared } from './fxGlow';

export interface ActorShared {
  ctx: ViewContext;
  glow: GlowSprites;
  marks: GroundMarks;
  fx: FxShared;
}

export const COL = {
  ember: new THREE.Color(1.0, 0.56, 0.16),
  emberHot: new THREE.Color(1.0, 0.82, 0.5),
  alarm: new THREE.Color(1.0, 0.13, 0.05),
  cyan: new THREE.Color(0.2, 0.8, 1.0),
  green: new THREE.Color(0.22, 1.0, 0.4),
  teal: new THREE.Color(0.12, 0.95, 0.62),
  yellow: new THREE.Color(1.0, 0.72, 0.16),
  violet: new THREE.Color(0.55, 0.25, 1.0),
  magenta: new THREE.Color(1.0, 0.12, 0.62),
  spore: new THREE.Color(0.5, 1.0, 0.3),
  lance: new THREE.Color(0.55, 0.88, 1.0),
} as const;

export interface Moving { x: number; y: number; z: number; px: number; py: number; pz: number }
/** Position between the previous and current sim tick. */
export function lerpPos(o: Moving, alpha: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(o.px + (o.x - o.px) * alpha, o.py + (o.y - o.py) * alpha, o.pz + (o.z - o.pz) * alpha);
}

export const UP = new THREE.Vector3(0, 1, 0);
