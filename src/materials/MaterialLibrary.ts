/**
 * Material library — procedural triplanar PBR for every palette name in docs/ASSET_SPEC.md.
 *
 * GLBs arrive with no UVs/textures, only palette material names and COLOR_0 = (AO, edge wear,
 * cavity dirt). `apply(root)` swaps every material for a library material that:
 *   • samples GPU-generated tileable PBR sets by triplanar projection (object space on anything
 *     that moves or is instanced per creature, world space on static kit/terrain so 200 repeated
 *     tiles show one continuous, never-repeating surface),
 *   • layers baked AO, edge chips to bare metal, scratches, rust, cavity grime, run-off, dust,
 *   • adds the special looks (glass, chitin thin-film, crystal, lava, ember, light strips, …),
 *   • stays a stock MeshPhysicalMaterial underneath: three's lights, shadows, fog, env maps and
 *     tone mapping are untouched.
 *
 * See README.md in this folder for the full API and conventions.
 */
import * as THREE from 'three';
import type { MaterialLibraryApi } from '../core/engine';
import { TextureForge } from './gen/textureForge';
import { FALLBACK_NAME, PALETTE, PALETTE_NAMES, type MatSpec, type ProjectionSpace } from './palette';
import { Composite, compositeFamily, type CompositeFamily, type PartSpin } from './composite';
import { createShadowMaterial } from './shader/shadow';
import { patchMaterial, type ShaderFlags, type UniformMap } from './shader/patch';

export type SpaceOption = ProjectionSpace | 'auto';

export interface ResolveOptions {
  /** Projection space. 'auto' (default) = the palette default for that material. */
  space?: SpaceOption;
  /** Compile the per-instance / per-object FX path (needs the aEvFx / aEvGlow attributes; see instancing.ts). */
  fx?: boolean;
  color?: string | number;
  emissive?: string | number;
  emissiveIntensity?: number;
  /** Extra cache discriminator for callers that want a private instance. */
  key?: string;
}

export interface ApplyOptions {
  /** Tints `hull_accent` (paint) and `emissive_primary` (glow) — a tower's signature colour. */
  signatureColor?: string;
  /** Force a projection space for the whole subtree ('object' for anything that moves). */
  space?: SpaceOption;
  /** Use FX-capable materials (for meshes that will get aEvFx/aEvGlow attributes). */
  fx?: boolean;
}

/** Metadata stored on every library material at `material.userData.ev`. */
export interface EvMaterialInfo {
  name: string;
  space: ProjectionSpace;
  fx: boolean;
  opts: ResolveOptions;
  castShadow: boolean;
  /** Returns the FX-capable twin of this material (cached). */
  toFx(): THREE.Material;
  /** Shadow-pass twin for `mesh.customDepthMaterial`; undefined when three's default is right. */
  shadowMaterial(): THREE.Material | undefined;
  /**
   * The shared many-in-one material that can draw this one, and its row there (see composite.ts); null when none can.
   * `fx`: the version with per-instance FX (`hard` family only).
   */
  composite(spin?: PartSpin, fx?: boolean): { material: THREE.Material; row: number } | null;
}

export interface MaterialLibraryUniforms {
  time: { value: number };
  powerLevel: { value: number };
  /** xy = wind direction (world xz, unit), z = strength 0..1, w = turbulence 0..1. */
  wind: { value: THREE.Vector4 };
  /** Blast impulses bending foliage: x, z = world position, y = radius, w = signed amplitude. */
  impulses: { value: THREE.Vector4[] };
  /** Status tint colours addressed by the FX attribute (see instancing.ts TINT). */
  tintPalette: { value: THREE.Color[] };
  dissolveColor: { value: THREE.Color };
  flashColor: { value: THREE.Color };
}

/** Node names (docs/ASSET_SPEC.md rig contract) whose subtrees are animated by code. */
const ANIMATED_NODE = /^(yaw|pitch|barrel|spin|anim_|glow|body|head|jaw|abdomen|tail|leg_|wing_)/;

const v4 = (a = 0, b = 0, c = 0, d = 0): THREE.Vector4 => new THREE.Vector4(a, b, c, d);
function colorV4(hex: number, w: number, gain = 1): THREE.Vector4 {
  const c = new THREE.Color(hex);
  return new THREE.Vector4(c.r * gain, c.g * gain, c.b * gain, w);
}

interface ImpulseState { amp: number; age: number; }

export class MaterialLibrary implements MaterialLibraryApi {
  readonly uniforms: MaterialLibraryUniforms = {
    time: { value: 0 },
    powerLevel: { value: 1 },
    wind: { value: new THREE.Vector4(1, 0, 0.3, 0.3) },
    impulses: { value: [v4(0, 1, 0, 0), v4(0, 1, 0, 0), v4(0, 1, 0, 0), v4(0, 1, 0, 0)] },
    tintPalette: {
      value: [
        new THREE.Color(0xffb020), // 0 elite (gold)
        new THREE.Color(0x66c8ff), // 1 slowed (frost)
        new THREE.Color(0xff5a10), // 2 burning
        new THREE.Color(0xbfe8ff), // 3 shocked
        new THREE.Color(0xffe14a), // 4 marked
        new THREE.Color(0xff2a3a), // 5 enraged
        new THREE.Color(0x40ff9a), // 6 healed / buffed
        new THREE.Color(0xffffff), // 7 free
      ],
    },
    dissolveColor: { value: new THREE.Color(0xe040fb).multiplyScalar(1.0) },
    flashColor: { value: new THREE.Color(0xffffff) },
  };
  readonly forge: TextureForge;
  private cache = new Map<string, THREE.MeshPhysicalMaterial>();
  private composites = new Map<CompositeFamily, Composite>();
  private warned = new Set<string>();
  private impulseState: ImpulseState[] = [{ amp: 0, age: 0 }, { amp: 0, age: 0 }, { amp: 0, age: 0 }, { amp: 0, age: 0 }];
  private impulseNext = 0;

  constructor(opts?: { textureSize?: number }) {
    this.forge = new TextureForge(opts?.textureSize ?? 1024);
  }

  /** Every palette name the library knows. */
  names(): readonly string[] {
    return PALETTE_NAMES;
  }

  /** The data behind a palette name (read-only; edit palette.ts to change looks). */
  spec(name: string): MatSpec | undefined {
    return PALETTE[MaterialLibrary.cleanName(name)];
  }

  /** Strip Blender's ".001" duplicate suffixes. */
  static cleanName(name: string): string {
    return name.replace(/\.\d+$/, '');
  }

  get(name: string, opts?: ResolveOptions): THREE.Material {
    return this.resolve(name, opts ?? {});
  }

  variant(name: string, opts: { color?: string; emissive?: string; emissiveIntensity?: number; key?: string }): THREE.Material {
    return this.resolve(name, opts);
  }

  /** Core lookup: palette name + options → cached shared material. */
  resolve(rawName: string, opts: ResolveOptions): THREE.MeshPhysicalMaterial {
    let name = MaterialLibrary.cleanName(rawName);
    let spec = PALETTE[name];
    if (!spec) {
      if (!this.warned.has(name)) {
        this.warned.add(name);
        console.warn(`[materials] unknown palette material "${name}" — using ${FALLBACK_NAME}`);
      }
      name = FALLBACK_NAME;
      spec = PALETTE[name];
    }
    const space: ProjectionSpace = !opts.space || opts.space === 'auto' ? spec.space : opts.space;
    const fx = !!opts.fx;
    const key = `${name}|${space}|${fx ? 'x' : ''}|${opts.color ?? ''}|${opts.emissive ?? ''}|${opts.emissiveIntensity ?? ''}|${opts.key ?? ''}`;
    let mat = this.cache.get(key);
    if (!mat) {
      mat = this.build(name, spec, space, fx, opts);
      this.cache.set(key, mat);
    }
    return mat;
  }

  private build(name: string, s: MatSpec, space: ProjectionSpace, fx: boolean, opts: ResolveOptions): THREE.MeshPhysicalMaterial {
    const mat = new THREE.MeshPhysicalMaterial({
      color: opts.color ?? s.color,
      metalness: s.metalness,
      roughness: s.roughness,
      emissive: opts.emissive ?? s.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? s.emissiveIntensity ?? 1,
      transparent: !!s.transparent,
      side: s.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      clearcoat: s.clearcoat ?? 0,
      clearcoatRoughness: s.clearcoatRoughness ?? 0,
      iridescence: s.iridescence ?? 0,
      iridescenceIOR: s.iridescenceIOR ?? 1.3,
      ior: s.ior ?? 1.5,
    });
    if (s.iridescenceThickness) {
      mat.iridescenceThicknessMinimum = s.iridescenceThickness[0];
      mat.iridescenceThicknessMaximum = s.iridescenceThickness[1];
    }
    if (s.sheen) {
      mat.sheen = 1;
      mat.sheenColor.setRGB(s.sheen[0], s.sheen[1], s.sheen[2]);
      mat.sheenRoughness = 0.5;
    }
    if (s.transparent) mat.depthWrite = false;
    mat.name = name;

    const set = this.forge.get(s.set);
    const micro = this.forge.get('micro');
    const e = s.edge;
    const d = s.dirt;
    const sss = s.sss ? colorV4(s.sss[0], s.sss[1]) : v4();
    const u: UniformMap = {
      evmTexA: { value: set.a },
      evmTexB: { value: set.b },
      evmGrunge: { value: this.forge.grunge() },
      evmMicro: { value: micro.b },
      evmTime: this.uniforms.time,
      evmPower: this.uniforms.powerLevel,
      evmTint2: { value: new THREE.Color(s.color2 ?? 0x000000) },
      evmPbr: { value: v4(s.cavityMetal ?? 0, 0, s.roughAdd ?? 0, s.normalScale ?? 1) },
      evmScales: { value: v4(s.scale, s.microScale ?? 7.3, s.grungeScale ?? (space !== 'object' ? 0.19 : 0.95), s.macroScale ?? (space !== 'object' ? 0.035 : 0.3)) },
      evmEdge: { value: e ? v4(e.gain, e.noise, e.threshold, e.softness) : v4(0, 0, 9, 1) },
      evmEdgeColor: { value: e ? colorV4(e.color, e.metalness, e.colorGain ?? 1) : v4() },
      evmEdgeB: { value: e ? v4(e.roughness, e.multiply ? 1 : 0, e.scratch, e.primer) : v4() },
      evmDirt: { value: d ? v4(d.cavity, d.noise, d.dust, d.streak) : v4() },
      evmDirtColor: { value: d ? colorV4(d.color, d.roughness) : v4(0, 0, 0, 0.9) },
      evmVar: { value: v4(s.macroVar?.[0] ?? 0.2, s.macroVar?.[1] ?? 0.15, s.cavityAO ?? 0.7, s.microStrength ?? 0.18) },
      evmAnim: { value: v4(...(s.anim ?? [0, 0, 0, 0])) },
      evmMisc: { value: v4(...(s.misc ?? [0, 0, 0, 0])) },
      evmSss: { value: sss },
      evmWind: this.uniforms.wind,
      evmWindParams: { value: v4(s.wind?.flex ?? 0, s.wind?.flutter ?? 0, 0, 0) },
      evmImpulse: this.uniforms.impulses,
      evmTintPalette: this.uniforms.tintPalette,
      evmDissolveColor: this.uniforms.dissolveColor,
      evmFlashColor: this.uniforms.flashColor,
    };
    const flags: ShaderFlags = {
      feature: s.feature ?? 'none',
      world: space === 'world',
      antitile: !!s.antitile,
      cellvar: !!s.cellvar,
      wind: !!s.wind,
      backlight: !!s.sss,
      fx,
      rigid: space === 'rigid',
    };
    patchMaterial(mat, flags, u);
    let shadow: THREE.MeshDepthMaterial | undefined;
    const info: EvMaterialInfo = {
      name, space, fx, opts: { ...opts, space, fx },
      castShadow: s.castShadow ?? !s.transparent,
      toFx: () => (fx ? mat : this.resolve(name, { ...opts, space, fx: true })),
      shadowMaterial: () => (flags.fx || flags.wind ? (shadow ??= createShadowMaterial(flags, u)) : undefined),
      composite: (spin, forFx) => {
        const family = fx || s.transparent || space === 'rigid' ? null : compositeFamily(name);
        if (!family || (forFx && family !== 'hard')) return null;
        const c = this.compositeOf(family, u);
        return { material: forFx ? c.fxMaterial(u) : c.material, row: c.row(mat, s, space, u, spin) };
      },
    };
    mat.userData.ev = info;
    mat.userData.evUniforms = u;
    return mat;
  }

  private compositeOf(family: CompositeFamily, u: UniformMap): Composite {
    let c = this.composites.get(family);
    if (!c) {
      const shared: UniformMap = {};
      for (const k of ['evmGrunge', 'evmMicro', 'evmTime', 'evmPower', 'evmWind', 'evmImpulse']) shared[k] = u[k];
      this.composites.set(family, c = new Composite(family, this.forge, shared));
    }
    return c;
  }

  /** The FX-capable twin (per-instance flash / dissolve / tint / cloak / glow) of a library material. */
  fx(material: THREE.Material): THREE.Material {
    const info = material.userData.ev as EvMaterialInfo | undefined;
    return info ? info.toFx() : material;
  }

  apply(root: THREE.Object3D, opts?: ApplyOptions): void {
    const forced = opts?.space;
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Decide the projection space: explicit option > userData.evSpace on the node or an ancestor >
      // rig contract (animated subtrees must be object space) > palette default.
      let space: SpaceOption = forced ?? 'auto';
      if (space === 'auto') {
        for (let n: THREE.Object3D | null = mesh; n; n = n.parent) {
          const tag = n.userData?.evSpace as SpaceOption | undefined;
          if (tag === 'object' || tag === 'world') { space = tag; break; }
          if (ANIMATED_NODE.test(n.name)) { space = 'object'; break; }
          if (n === root) break;
        }
      }
      const swap = (src: THREE.Material): THREE.Material => {
        const prev = src.userData?.ev as EvMaterialInfo | undefined;
        const n = prev ? prev.name : MaterialLibrary.cleanName(src.name);
        const o2: ResolveOptions = { space, fx: opts?.fx };
        if (opts?.signatureColor && n === 'emissive_primary') o2.emissive = opts.signatureColor;
        if (opts?.signatureColor && n === 'hull_accent') o2.color = opts.signatureColor;
        return this.resolve(n, o2);
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      const first = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material | undefined;
      const info = first?.userData.ev as EvMaterialInfo | undefined;
      mesh.castShadow = info ? info.castShadow : true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = info?.shadowMaterial();
    });
  }

  /** Global wind for foliage. `dirX/dirZ` need not be normalised; strength and turbulence are 0..1. */
  setWind(dirX: number, dirZ: number, strength: number, turbulence = 0.3): void {
    const l = Math.hypot(dirX, dirZ) || 1;
    this.uniforms.wind.value.set(dirX / l, dirZ / l, strength, turbulence);
  }

  /** A blast: foliage within `radius` whips away from `(x, z)` and springs back (4 concurrent slots). */
  addImpulse(x: number, z: number, radius: number, strength = 1): void {
    const i = this.impulseNext;
    this.impulseNext = (i + 1) % this.impulseState.length;
    this.impulseState[i] = { amp: strength, age: 0 };
    this.uniforms.impulses.value[i].set(x, Math.max(radius, 0.1), z, strength);
  }

  /** Compile every cached material's program up front (call after loading, behind the loading screen). */
  async prewarm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    await renderer.compileAsync(scene, camera);
  }

  update(dt: number): void {
    this.uniforms.time.value += dt;
    for (let i = 0; i < this.impulseState.length; i++) {
      const st = this.impulseState[i];
      if (st.amp === 0) continue;
      st.age += dt;
      // damped spring: whip out, overshoot back, settle
      const v = st.amp * Math.exp(-st.age * 2.6) * Math.cos(st.age * 7.5);
      if (st.age > 3) { st.amp = 0; this.uniforms.impulses.value[i].w = 0; } else this.uniforms.impulses.value[i].w = v;
    }
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    this.cache.clear();
    for (const c of this.composites.values()) c.dispose();
    this.composites.clear();
    this.forge.dispose();
  }
}

/** Create the shared material library. Keep this signature. */
export function createMaterialLibrary(opts?: { textureSize?: number }): MaterialLibrary {
  return new MaterialLibrary(opts);
}
