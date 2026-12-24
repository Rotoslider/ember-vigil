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

/**
 * Structure blocks are dressing: their paint is pulled far below the towers' ivory hulls and signature colours, so the
 * brightest things on the deck are the ones the player acts on.
 */
const MUTED: Record<string, string> = { hull_primary: '#5d5a55', hull_secondary: '#29303a', hull_accent: '#24505c', hazard: '#6d5716', ceramic: '#6a665f' };

export interface PlatformMaterials {
  /** Like `resolve`, with the muted paint of structure blocks. */
  resolveMuted(slot: string): THREE.Material;
  /** Muted twin of a library material (the material itself when it has none). */
  mute(material: THREE.Material): THREE.Material;
  /** Palette name or `@strip` / `@lamp` / `@hearth`. */
  resolve(slot: string): THREE.Material;
  readonly strip: THREE.MeshStandardMaterial;
  readonly lamp: THREE.MeshStandardMaterial;
  readonly hearth: THREE.MeshStandardMaterial;
  dispose(): void;
}

export function createPlatformMaterials(lib: MaterialLibraryApi, power: PowerState): PlatformMaterials {
  const strip = createPowerMaterial(power, 'platform_strip', STRIP_COLOR, 1.7);
  const lamp = createPowerMaterial(power, 'platform_lamp', LAMP_COLOR, 6);
  const hearth = createPowerMaterial(power, 'platform_hearth', HEARTH_COLOR, 5.5);
  const muted = (name: string): THREE.Material | null => (MUTED[name] ? lib.variant(name, { color: MUTED[name], key: 'platform_muted' }) : null);
  return {
    strip, lamp, hearth,
    resolveMuted(slot: string): THREE.Material { return muted(slot) ?? this.resolve(slot); },
    mute: (material) => muted(material.name.replace(/\.\d+$/, '')) ?? material,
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
