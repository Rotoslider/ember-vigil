/**
 * Order of the opaque draws. three groups by material first and only then goes front to back, so with merged and
 * instanced scenery the ground was usually shaded before the platform that hides a third of it. Fragments are the
 * expensive part of a frame: what stands on top goes first, the ground it covers last, the sky after everything
 * (its renderOrder). Within a group the order stays three's own: by material, then front to back.
 */
import type * as THREE from 'three';

/** Later in the frame = larger. Found by the names of an object's groups. */
const RANKS: readonly [RegExp, number][] = [
  [/^terrain_(surface|station)$/, 3],
  [/^terrain_(cover|props)$/, 2],
  [/^terrain_/, 3], // liquids, and whatever else hangs below the terrain's root
  [/^platform:/, 1],
];
const known = new WeakMap<THREE.Object3D, number>();

export function drawRank(object: THREE.Object3D): number {
  let rank = known.get(object);
  if (rank !== undefined) return rank;
  rank = 0;
  for (let o: THREE.Object3D | null = object; o && rank === 0; o = o.parent) for (const [name, r] of RANKS) if (name.test(o.name)) { rank = r; break; }
  known.set(object, rank);
  return rank;
}

export interface OpaqueItem { groupOrder: number; renderOrder: number; object: THREE.Object3D; material: THREE.Material; z: number; id: number }

/** For `renderer.setOpaqueSort`. */
export function opaqueOrder(a: OpaqueItem, b: OpaqueItem): number {
  return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || drawRank(a.object) - drawRank(b.object)
    || a.material.id - b.material.id || a.z - b.z || a.id - b.id;
}
