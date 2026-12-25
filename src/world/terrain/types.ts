/** Public types of the terrain module (module-local; src/core is frozen). */
import type * as THREE from 'three';
import type { BiomeId, EnvSettings, Vec3 } from '../../core/types';

/**
 * Platform footprint in WORLD metres. `cells` is row-major, `cols × rows` with
 * cols = round((maxX − minX) / CELL), rows = round((maxZ − minZ) / CELL); non-zero = covered by deck.
 * Deck height still comes from `MapDef.levels`.
 */
export interface TerrainFootprint {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  cells: Uint8Array;
}

/** Uniform block other materials can spread into their own `uniforms` to sample the field. */
export interface ReactiveUniforms {
  /** RGBA: R scorch (persistent) · G trail/trample (slow decay) · B creep (per-entrance) · A heat (fresh burn, cools). */
  uReactiveTex: { value: THREE.Texture };
  /** RGBA16F: RG impulse vector in world xz (signed, pushes away from blasts) · B magnitude · A unused. */
  uReactiveWind: { value: THREE.Texture };
  /** (minX, minZ, 1/sizeX, 1/sizeZ): uv = (world.xz − rect.xy) · rect.zw. */
  uReactiveRect: { value: THREE.Vector4 };
  /** Seconds (drives creep pulse / ember flicker in consumers). */
  uReactiveTime: { value: number };
}

export interface ReactiveField {
  /** Current main field texture (ping-ponged: read it through `uniforms` or re-read each frame). */
  readonly texture: THREE.Texture;
  readonly windTexture: THREE.Texture;
  /** Shared uniform objects — kept current every frame; spread into ShaderMaterial uniforms. */
  readonly uniforms: ReactiveUniforms;
  /** GLSL declarations + helpers (`reactiveSample`, `reactiveWind`, `reactiveUv`) for vertex or fragment shaders. */
  readonly glsl: string;
  /** World-space rectangle covered by the field. */
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  readonly resolution: number;
}

export type WaterKind = 'water' | 'ice' | 'lava' | 'none';

export interface BiomePalette {
  rock: string;
  rockAlt: string;
  soil: string;
  cover: string;
  coverAlt: string;
  accent: string;
  glow: string;
  liquidShallow: string;
  liquidDeep: string;
  mist: string;
}

/** One scatter rule: which model(s), where, how many. */
export interface PropRule {
  id: string;
  /** Candidate GLB base names in public/models (first that exists wins per variant). */
  glb: string[];
  /** Procedural fallback generator id (see proceduralProps.ts). */
  fallback: string;
  /** Number of fallback variants to generate. */
  variants: number;
  /** Target instance count at 'ultra'. */
  count: number;
  /** Min/max uniform scale. */
  scale: [number, number];
  /** Ring (metres from the footprint edge) in which instances may appear. */
  range: [number, number];
  /** Max ground slope (1 − normal.y) allowed. */
  maxSlope: number;
  /** 0–1: how strongly instances gather into clusters (noise density map). */
  cluster: number;
  /** Sink into the ground (fraction of scale). */
  sink?: number;
  /** Align to ground normal 0–1. */
  align?: number;
  /** Keep above (true) / only near (false) liquid; undefined = don't care. */
  shore?: 'avoid' | 'near';
  /** Foliage: sways in wind and bends from impulses. */
  sway?: number;
}

export interface CoverRule {
  kind: 'blade' | 'fern' | 'tuft' | 'pebble' | 'drift' | 'shard' | 'sprout';
  /** Instances at 'ultra'. */
  count: number;
  radius: number;
  color: string;
  colorTip: string;
  height: [number, number];
  maxSlope: number;
  glow?: number;
  /** 0–1 patchiness. */
  cluster: number;
}

export interface BiomeLife {
  motes: 'fireflies' | 'snow' | 'sand' | 'embers' | 'dust' | 'none';
  moteColor: string;
  moteCount: number;
  fogBanks: number;
  fogColor: string;
  devils: number;
  lightning: number;
  lightningColor: string;
}

export interface BiomePreset {
  id: BiomeId;
  name: string;
  blurb: string;
  env: EnvSettings;
  palette: BiomePalette;
  water: WaterKind;
  /** Liquid surface below the lowest deck (metres). */
  liquidDrop: number;
  /** Ground gap below the deck (metres, 3–10). */
  basinDepth: number;
  props: PropRule[];
  cover: CoverRule[];
  life: BiomeLife;
}

export interface TerrainHandle {
  readonly root: THREE.Group;
  /** Natural ground height (metres) at world x,z — matches the rendered mesh. */
  heightAt(x: number, z: number): number;
  /** 0–1 Hearth power: dims/flickers world-side survey beacons. */
  setPower(level: number): void;
  scorch(pos: Vec3, radius: number, strength?: number): void;
  trail(pos: Vec3, radius: number): void;
  impulse(pos: Vec3, radius: number, strength: number): void;
  setCreep(entranceId: string, amount: number): void;
  update(dt: number, elapsed: number): void;
  dispose(): void;
  readonly field: ReactiveField;
  /** Extras (not in the contract of src/core, handy for the world builder). */
  readonly preset: BiomePreset;
  /** Liquid surface height, or null when the biome has none (orbital). */
  readonly liquidLevel: number | null;
  /** Full terrain extent in metres. */
  readonly size: number;
}
