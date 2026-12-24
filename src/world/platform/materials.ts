/**
 * Slot → material resolution for the platform. Palette names come from ctx.materials; `@slots`
 * are platform-owned, power-driven emissives so every deck light obeys setPower().
 */
import * as THREE from 'three';
import type { MaterialLibraryApi } from '../../core/engine';
import { GeoBuilder } from './geo';
import { createPowerMaterial, type PowerState } from './power';

export const STRIP_COLOR = new THREE.Color(0.36, 0.9, 1.0);
export const LAMP_COLOR = new THREE.Color(1.0, 0.86, 0.68);
export const HEARTH_COLOR = new THREE.Color(1.0, 0.66, 0.2);

export interface PlatformMaterials {
  /** Palette name or `@strip` / `@lamp` / `@hearth`. */
  resolve(slot: string): THREE.Material;
  readonly strip: THREE.MeshStandardMaterial;
  readonly lamp: THREE.MeshStandardMaterial;
  readonly hearth: THREE.MeshStandardMaterial;
  dispose(): void;
}

export function createPlatformMaterials(lib: MaterialLibraryApi, power: PowerState): PlatformMaterials {
  const strip = createPowerMaterial(power, 'platform_strip', STRIP_COLOR, 2.6);
  const lamp = createPowerMaterial(power, 'platform_lamp', LAMP_COLOR, 6);
  const hearth = createPowerMaterial(power, 'platform_hearth', HEARTH_COLOR, 5.5);
  return {
    strip, lamp, hearth,
    resolve(slot: string): THREE.Material {
      if (slot === '@strip') return strip;
      if (slot === '@lamp') return lamp;
      if (slot === '@hearth') return hearth;
      return lib.get(slot);
    },
    dispose(): void {
      strip.dispose();
      lamp.dispose();
      hearth.dispose();
    },
  };
}

/** Turn a builder into meshes (one per slot) parented to a group. */
export function meshesFromBuilder(g: GeoBuilder, mats: PlatformMaterials, name: string, shadows = true): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  for (const [slot, geo] of g.build()) {
    const mesh = new THREE.Mesh(geo, mats.resolve(slot));
    mesh.name = `${name}:${slot}`;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
