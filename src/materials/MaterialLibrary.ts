/**
 * BASELINE material library — flat PBR stand-ins keyed by the palette in docs/ASSET_SPEC.md.
 * The materials module owner replaces the internals (procedural triplanar PBR, vertex-colour
 * AO/edge-wear, animated emissives) while keeping `createMaterialLibrary()` and the
 * MaterialLibraryApi contract intact.
 */
import * as THREE from 'three';
import type { MaterialLibraryApi } from '../core/engine';

interface Spec { color: number; metalness: number; roughness: number; emissive?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number }

const PALETTE: Record<string, Spec> = {
  hull_primary: { color: 0xd9d4c7, metalness: 0.3, roughness: 0.45 },
  hull_secondary: { color: 0x3a4452, metalness: 0.4, roughness: 0.5 },
  hull_accent: { color: 0x2aa9c9, metalness: 0.3, roughness: 0.4 },
  metal_dark: { color: 0x2a2d33, metalness: 0.9, roughness: 0.45 },
  metal_bare: { color: 0xa9adb3, metalness: 1, roughness: 0.3 },
  metal_heat: { color: 0x5a4a66, metalness: 1, roughness: 0.35 },
  copper: { color: 0xb87333, metalness: 1, roughness: 0.3 },
  rubber: { color: 0x151515, metalness: 0, roughness: 0.9 },
  ceramic: { color: 0xe8e4da, metalness: 0, roughness: 0.25 },
  carbon: { color: 0x1c1e22, metalness: 0.2, roughness: 0.6 },
  glass: { color: 0x9fd8ff, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.45 },
  glass_dark: { color: 0x10202c, metalness: 0.2, roughness: 0.08 },
  emissive_primary: { color: 0x111111, metalness: 0, roughness: 0.4, emissive: 0x33d6ff, emissiveIntensity: 4 },
  emissive_secondary: { color: 0x111111, metalness: 0, roughness: 0.4, emissive: 0xffa630, emissiveIntensity: 3 },
  screen: { color: 0x061018, metalness: 0, roughness: 0.2, emissive: 0x2288aa, emissiveIntensity: 1.5 },
  hazard: { color: 0xe0b000, metalness: 0.2, roughness: 0.6 },
  chitin_dark: { color: 0x1a1024, metalness: 0.6, roughness: 0.35 },
  chitin_light: { color: 0xd8cfc0, metalness: 0.1, roughness: 0.5 },
  chitin_mid: { color: 0x4a2b45, metalness: 0.3, roughness: 0.55 },
  flesh: { color: 0x6b2f4a, metalness: 0, roughness: 0.6 },
  membrane: { color: 0x9a4fb0, metalness: 0, roughness: 0.3, transparent: true, opacity: 0.6 },
  crystal: { color: 0x2a0a30, metalness: 0.1, roughness: 0.15, emissive: 0xe040fb, emissiveIntensity: 3 },
  crystal_core: { color: 0x200020, metalness: 0, roughness: 0.1, emissive: 0xff9cf7, emissiveIntensity: 6 },
  eye: { color: 0x000000, metalness: 0, roughness: 0.2, emissive: 0xff3060, emissiveIntensity: 5 },
  concrete: { color: 0x7d7f80, metalness: 0, roughness: 0.9 },
  plate_floor: { color: 0x4a4f57, metalness: 0.7, roughness: 0.55 },
  plate_trim: { color: 0x2f3338, metalness: 0.8, roughness: 0.45 },
  grating: { color: 0x26292d, metalness: 0.8, roughness: 0.6 },
  pipe: { color: 0x6c6f73, metalness: 0.9, roughness: 0.4 },
  rock: { color: 0x6b655c, metalness: 0, roughness: 0.95 },
  rock_dark: { color: 0x34302c, metalness: 0, roughness: 0.95 },
  ice: { color: 0xbfe6ff, metalness: 0, roughness: 0.12 },
  sand_stone: { color: 0xb98d5e, metalness: 0, roughness: 0.9 },
  basalt: { color: 0x24211f, metalness: 0.1, roughness: 0.8 },
  lava_glow: { color: 0x100000, metalness: 0, roughness: 0.6, emissive: 0xff5a10, emissiveIntensity: 5 },
  foliage_a: { color: 0x1f6b4a, metalness: 0, roughness: 0.7 },
  foliage_b: { color: 0x2c8f7a, metalness: 0, roughness: 0.7 },
  bark: { color: 0x3b2a22, metalness: 0, roughness: 0.9 },
  bio_glow: { color: 0x04121a, metalness: 0, roughness: 0.4, emissive: 0x30ffd0, emissiveIntensity: 3 },
  snow: { color: 0xf2f6fa, metalness: 0, roughness: 0.8 },
  solar_cell: { color: 0x0b1a3a, metalness: 0.6, roughness: 0.2 },
  light_strip: { color: 0x101010, metalness: 0, roughness: 0.4, emissive: 0x7fe9ff, emissiveIntensity: 3 },
  ember: { color: 0x2a1000, metalness: 0, roughness: 0.3, emissive: 0xffb030, emissiveIntensity: 8 },
};

class BasicMaterialLibrary implements MaterialLibraryApi {
  readonly uniforms = { time: { value: 0 }, powerLevel: { value: 1 } };
  private cache = new Map<string, THREE.Material>();

  get(name: string): THREE.Material {
    const key = name.replace(/\.\d+$/, '');
    let m = this.cache.get(key);
    if (!m) {
      const s = PALETTE[key] ?? { color: 0xff00ff, metalness: 0, roughness: 0.6 };
      const mat = new THREE.MeshStandardMaterial({
        color: s.color, metalness: s.metalness, roughness: s.roughness,
        emissive: s.emissive ?? 0x000000, emissiveIntensity: s.emissiveIntensity ?? 0,
        transparent: !!s.transparent, opacity: s.opacity ?? 1,
      });
      mat.name = key;
      m = mat;
      this.cache.set(key, m);
    }
    return m;
  }
  variant(name: string, opts: { color?: string; emissive?: string; emissiveIntensity?: number; key?: string }): THREE.Material {
    const key = `${name}|${opts.key ?? `${opts.color ?? ''}|${opts.emissive ?? ''}|${opts.emissiveIntensity ?? ''}`}`;
    let m = this.cache.get(key);
    if (!m) {
      const mat = (this.get(name) as THREE.MeshStandardMaterial).clone();
      if (opts.color) mat.color.set(opts.color);
      if (opts.emissive) mat.emissive.set(opts.emissive);
      if (opts.emissiveIntensity !== undefined) mat.emissiveIntensity = opts.emissiveIntensity;
      m = mat;
      this.cache.set(key, m);
    }
    return m;
  }
  apply(root: THREE.Object3D, opts?: { signatureColor?: string }): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const swap = (src: THREE.Material): THREE.Material => {
        const n = src.name.replace(/\.\d+$/, '');
        if (opts?.signatureColor && n === 'emissive_primary') return this.variant(n, { emissive: opts.signatureColor });
        if (opts?.signatureColor && n === 'hull_accent') return this.variant(n, { color: opts.signatureColor });
        return this.get(n);
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
  }
  update(dt: number): void {
    this.uniforms.time.value += dt;
  }
}

/** Create the shared material library. Keep this signature. */
export function createMaterialLibrary(): MaterialLibraryApi {
  return new BasicMaterialLibrary();
}
