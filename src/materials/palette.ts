/**
 * The palette: one MatSpec per material name in docs/ASSET_SPEC.md.
 * Everything here is data — tweak looks in this file, not in the shader.
 * Colours are sRGB hex. Scales are texture repeats per metre.
 */
import type { TextureSetId } from './gen/textureForge';
import type { FeatureName } from './shader/vertex';

/** world: seamless over static scenery · object: sticks to moving parts · rigid: sticks to the object at a constant size in metres. */
export type ProjectionSpace = 'object' | 'world' | 'rigid';

/** Edge layer: what shows where the top coat is worn through on exposed edges and scratches. */
export interface EdgeSpec {
  /** Multiplier on the baked edge mask (COLOR_0.g). */
  gain: number;
  /** How much the chip noise breaks the edge line up. */
  noise: number;
  /** Chip threshold (lower = more wear). */
  threshold: number;
  softness: number;
  /** Colour of the exposed layer (sRGB hex), or a multiplier on the base colour when `multiply`. */
  color: number;
  /** Brightness multiplier applied to `color` (lets `multiply` layers brighten). */
  colorGain?: number;
  metalness: number;
  roughness: number;
  multiply?: boolean;
  /** Scratches through the coat away from edges. */
  scratch: number;
  /** Dark undercoat halo around chips. */
  primer: number;
}

export interface DirtSpec {
  /** Gain on the baked cavity-dirt mask (COLOR_0.b); also scales rust on exposed steel. */
  cavity: number;
  /** Free-floating grime noise (works without baked masks). */
  noise: number;
  /** Dust settling on up-facing surfaces. */
  dust: number;
  /** Vertical run-off streaks on walls. */
  streak: number;
  color: number;
  roughness: number;
}

export interface MatSpec {
  set: TextureSetId;
  /** Tint multiplied with the texture albedo. */
  color: number;
  /** Secondary colour (hazard black, ice depth, foliage second hue, emergency light…). */
  color2?: number;
  metalness: number;
  /** Multiplier on the texture roughness. */
  roughness: number;
  roughAdd?: number;
  /** How much texture cavity kills metalness (patina, soot). */
  cavityMetal?: number;
  normalScale?: number;
  scale: number;
  microScale?: number;
  microStrength?: number;
  grungeScale?: number;
  macroScale?: number;
  /** [albedo, roughness] macro variation amounts. */
  macroVar?: [number, number];
  /** Texture cavity → ambient occlusion strength. */
  cavityAO?: number;
  feature?: FeatureName;
  /** Default projection. 'world' = seamless across repeated static pieces; 'object' = sticks to moving parts. */
  space: ProjectionSpace;
  antitile?: boolean;
  cellvar?: boolean;
  wind?: { flex: number; flutter: number };
  /** Back-light translucency [sRGB hex, strength]. */
  sss?: [number, number];
  edge?: EdgeSpec;
  dirt?: DirtSpec;
  emissive?: number;
  emissiveIntensity?: number;
  /** [speed rad/s, depth 0..1, sharpness (≥2 = blink), spatial frequency]. */
  anim?: [number, number, number, number];
  misc?: [number, number, number, number];
  transparent?: boolean;
  doubleSided?: boolean;
  castShadow?: boolean;
  clearcoat?: number;
  clearcoatRoughness?: number;
  iridescence?: number;
  iridescenceIOR?: number;
  iridescenceThickness?: [number, number];
  sheen?: [number, number, number];
  ior?: number;
}

const STEEL = 0xc4c6ca;

const chipToSteel = (o: Partial<EdgeSpec> = {}): EdgeSpec => ({
  gain: 0.8, noise: 1.0, threshold: 0.3, softness: 0.035, color: STEEL, metalness: 1, roughness: 0.34, scratch: 0.45, primer: 0.75, ...o,
});
const polishEdge = (o: Partial<EdgeSpec> = {}): EdgeSpec => ({
  gain: 0.95, noise: 1.0, threshold: 0.2, softness: 0.3, color: 0xffffff, colorGain: 1.9, metalness: 1, roughness: 0.2, multiply: true, scratch: 0.3, primer: 0, ...o,
});
const grime = (o: Partial<DirtSpec> = {}): DirtSpec => ({
  cavity: 1.0, noise: 0.3, dust: 0.22, streak: 0.45, color: 0x2a2520, roughness: 0.9, ...o,
});

const TECH: Record<string, MatSpec> = {
  hull_primary: {
    set: 'paint', color: 0xddd6c6, metalness: 0, roughness: 1.0, scale: 0.9, space: 'object',
    macroScale: 0.21, macroVar: [0.22, 0.2], edge: chipToSteel(), dirt: grime(),
  },
  hull_secondary: {
    set: 'paint', color: 0x3c4756, metalness: 0, roughness: 1.05, scale: 0.9, space: 'object',
    macroScale: 0.21, macroVar: [0.25, 0.2], edge: chipToSteel({ threshold: 0.28 }), dirt: grime({ color: 0x1c1915, dust: 0.3 }),
  },
  hull_accent: {
    set: 'paint', color: 0x2aa9c9, metalness: 0, roughness: 0.85, scale: 0.9, space: 'object',
    macroScale: 0.21, macroVar: [0.2, 0.2], edge: chipToSteel({ threshold: 0.27, scratch: 0.55 }), dirt: grime({ noise: 0.22 }),
  },
  metal_dark: {
    set: 'gunmetal', color: 0x66635f, metalness: 1, roughness: 1.0, scale: 1.1, space: 'object',
    macroScale: 0.25, macroVar: [0.3, 0.25], edge: polishEdge(), dirt: grime({ color: 0x15120f, noise: 0.28 }),
  },
  metal_bare: {
    set: 'brushed', color: 0xffffff, metalness: 1, roughness: 1.0, scale: 1.0, space: 'object',
    macroScale: 0.25, macroVar: [0.18, 0.3], edge: polishEdge({ colorGain: 1.35, roughness: 0.14 }), dirt: grime({ color: 0x1d1813, noise: 0.25, dust: 0.15 }),
  },
  metal_heat: {
    set: 'heat', color: 0xffffff, metalness: 1, roughness: 1.0, scale: 0.8, space: 'object', feature: 'heat', cavityMetal: 0.8,
    macroScale: 0.3, macroVar: [0.2, 0.2], edge: polishEdge({ colorGain: 1.5, threshold: 0.3 }), dirt: grime({ color: 0x0b0a0a, cavity: 1.2, noise: 0.35, dust: 0.05, streak: 0.2 }),
  },
  copper: {
    set: 'copper', color: 0xffffff, metalness: 1, roughness: 1.0, scale: 1.4, space: 'object', cavityMetal: 1,
    macroScale: 0.3, macroVar: [0.2, 0.25], edge: polishEdge({ colorGain: 1.3, roughness: 0.16 }),
    dirt: grime({ color: 0x3f8f78, roughness: 0.85, noise: 0.22, dust: 0.08, streak: 0.5 }),
  },
  rubber: {
    set: 'rubber', color: 0x3b3b3e, metalness: 0, roughness: 1.0, scale: 3.0, space: 'object', microStrength: 0.25,
    macroScale: 0.4, macroVar: [0.25, 0.15], cavityAO: 0.5,
    edge: { gain: 0.9, noise: 1.0, threshold: 0.25, softness: 0.3, color: 0xffffff, colorGain: 1.7, metalness: 0, roughness: 0.6, multiply: true, scratch: 0.25, primer: 0 },
    dirt: grime({ color: 0x5a5046, dust: 0.45, noise: 0.35 }),
  },
  ceramic: {
    set: 'ceramic', color: 0xf0ebe0, metalness: 0, roughness: 1.0, scale: 1.6, space: 'object', clearcoat: 1, clearcoatRoughness: 0.04, microStrength: 0.12,
    macroScale: 0.3, macroVar: [0.08, 0.1],
    edge: { gain: 0.7, noise: 1.0, threshold: 0.36, softness: 0.05, color: 0xb9a892, metalness: 0, roughness: 0.8, scratch: 0.1, primer: 0.3 },
    dirt: grime({ color: 0x2b241c, noise: 0.2, dust: 0.2 }),
  },
  carbon: {
    set: 'carbon', color: 0xffffff, metalness: 0, roughness: 1.0, scale: 2.2, space: 'object', clearcoat: 1, clearcoatRoughness: 0.07, normalScale: 1.2,
    microStrength: 0.1, macroScale: 0.3, macroVar: [0.15, 0.15], cavityAO: 0.6,
    edge: { gain: 0.8, noise: 1.0, threshold: 0.32, softness: 0.1, color: 0x8a8a86, metalness: 0, roughness: 0.75, scratch: 0.35, primer: 0 },
    dirt: grime({ noise: 0.22, dust: 0.3 }),
  },
  glass: {
    set: 'ceramic', color: 0x9fd8ff, metalness: 0, roughness: 0.6, scale: 0.7, space: 'object', feature: 'glass', transparent: true, doubleSided: false, castShadow: false,
    misc: [0.22, 0.6, 0, 0], microStrength: 0.05, normalScale: 0.15, iridescence: 0.35, iridescenceIOR: 1.4, iridescenceThickness: [250, 480], ior: 1.52,
    dirt: grime({ color: 0x4a443a, cavity: 0.8, noise: 0.16, dust: 0.3, streak: 0.5 }),
  },
  glass_dark: {
    set: 'ceramic', color: 0x1d3a52, metalness: 0, roughness: 0.6, scale: 0.7, space: 'object', feature: 'glass',
    misc: [1.0, 0.55, 0, 0], microStrength: 0.05, normalScale: 0.15, iridescence: 0.6, iridescenceIOR: 1.45, iridescenceThickness: [280, 560], ior: 1.6, clearcoat: 1, clearcoatRoughness: 0.03,
    dirt: grime({ color: 0x3a342c, cavity: 0.8, noise: 0.14, dust: 0.3, streak: 0.4 }),
  },
  emissive_primary: {
    set: 'paint', color: 0x202428, metalness: 0, roughness: 0.6, scale: 1.5, space: 'object', feature: 'emissive',
    emissive: 0x33d6ff, emissiveIntensity: 4, anim: [1.6, 0.18, 0, 0.6], clearcoat: 1, clearcoatRoughness: 0.08,
    dirt: grime({ cavity: 0.6, noise: 0.1, dust: 0.1, streak: 0.1 }),
  },
  emissive_secondary: {
    set: 'paint', color: 0x202428, metalness: 0, roughness: 0.6, scale: 1.5, space: 'object', feature: 'emissive',
    emissive: 0xffa630, emissiveIntensity: 3.2, anim: [2.6, 0.75, 3, 0], clearcoat: 1, clearcoatRoughness: 0.1,
    dirt: grime({ cavity: 0.6, noise: 0.1, dust: 0.1, streak: 0.1 }),
  },
  screen: {
    set: 'ceramic', color: 0x0c1218, metalness: 0, roughness: 0.5, scale: 0.7, space: 'object', feature: 'screen',
    emissive: 0x35c8e8, emissiveIntensity: 2.2, misc: [90, 9, 0, 0], clearcoat: 1, clearcoatRoughness: 0.05, normalScale: 0.1, microStrength: 0.04,
    dirt: grime({ cavity: 0.7, noise: 0.12, dust: 0.25, streak: 0.3, color: 0x3a342c }),
  },
  hazard: {
    set: 'paint', color: 0xe6b20a, color2: 0x131316, metalness: 0, roughness: 1.05, scale: 0.9, space: 'object', feature: 'hazard', misc: [3.2, 0, 0, 0],
    macroScale: 0.21, macroVar: [0.2, 0.2], edge: chipToSteel({ threshold: 0.22, scratch: 0.65, gain: 0.9 }), dirt: grime({ noise: 0.38 }),
  },
};

const chitinEdge = (color: number, gain = 1.5): EdgeSpec => ({
  gain: 0.95, noise: 1.0, threshold: 0.18, softness: 0.35, color, colorGain: gain, metalness: 0, roughness: 0.62, multiply: true, scratch: 0.3, primer: 0,
});

const CHORUS: Record<string, MatSpec> = {
  chitin_dark: {
    set: 'chitin', color: 0x3b2456, metalness: 0.62, roughness: 0.95, scale: 1.1, space: 'object', feature: 'chitin', misc: [1.3, 0.85, 0, 0],
    clearcoat: 0.75, clearcoatRoughness: 0.1, iridescence: 1, iridescenceIOR: 1.7, iridescenceThickness: [240, 720],
    macroScale: 0.35, macroVar: [0.35, 0.25], cavityAO: 0.8, microStrength: 0.2,
    edge: chitinEdge(0xd9c9ff, 2.4), dirt: { cavity: 1.1, noise: 0.25, dust: 0.0, streak: 0.25, color: 0x0c0612, roughness: 0.35 },
  },
  chitin_light: {
    set: 'chitin', color: 0xe2d8c6, metalness: 0, roughness: 1.35, scale: 1.3, space: 'object', feature: 'chitin', misc: [1.0, 0.25, 0, 0],
    clearcoat: 0.35, clearcoatRoughness: 0.25, iridescence: 0.3, iridescenceIOR: 1.5, iridescenceThickness: [300, 600], sss: [0xffc9a0, 0.35],
    macroScale: 0.4, macroVar: [0.25, 0.2], cavityAO: 0.9, microStrength: 0.3,
    edge: chitinEdge(0xffffff, 1.2), dirt: { cavity: 1.2, noise: 0.3, dust: 0.0, streak: 0.4, color: 0x3a2030, roughness: 0.55 },
  },
  chitin_mid: {
    set: 'chitin', color: 0x6a3a5e, metalness: 0.2, roughness: 1.7, scale: 1.5, space: 'object', feature: 'chitin', misc: [1.1, 0.55, 0, 0],
    clearcoat: 0.3, clearcoatRoughness: 0.3, iridescence: 0.6, iridescenceIOR: 1.6, iridescenceThickness: [260, 640],
    macroScale: 0.4, macroVar: [0.35, 0.25], cavityAO: 0.85, microStrength: 0.35,
    edge: chitinEdge(0xe8c0d8, 1.7), dirt: { cavity: 1.1, noise: 0.3, dust: 0.0, streak: 0.3, color: 0x14080f, roughness: 0.45 },
  },
  flesh: {
    set: 'flesh', color: 0x8c5a68, metalness: 0, roughness: 1.0, scale: 1.6, space: 'object', clearcoat: 0.6, clearcoatRoughness: 0.18, sss: [0xff5a6a, 0.45],
    macroScale: 0.4, macroVar: [0.3, 0.2], cavityAO: 0.8, microStrength: 0.15, normalScale: 1.2,
    dirt: { cavity: 1.0, noise: 0.25, dust: 0, streak: 0.2, color: 0x2a0a1e, roughness: 0.3 },
  },
  membrane: {
    set: 'flesh', color: 0xc27ad8, metalness: 0, roughness: 0.9, scale: 0.9, space: 'object', feature: 'membrane', transparent: true, doubleSided: true,
    misc: [0.3, 0, 0, 0], emissive: 0xe040fb, emissiveIntensity: 0.6, anim: [1.8, 0.6, 0, 2.0], sss: [0xff7ad8, 1.6],
    clearcoat: 0.5, clearcoatRoughness: 0.15, iridescence: 0.5, iridescenceIOR: 1.35, iridescenceThickness: [200, 500], macroScale: 0.4, macroVar: [0.2, 0.1], cavityAO: 0.3,
  },
  crystal: {
    set: 'crystal', color: 0x5a1e7a, metalness: 0, roughness: 0.8, scale: 1.4, space: 'object', feature: 'crystal',
    emissive: 0xd838ff, emissiveIntensity: 2.4, anim: [1.9, 0.55, 0, 1.2], misc: [0.14, 1.3, 1.1, 0.2],
    clearcoat: 1, clearcoatRoughness: 0.03, ior: 1.7, macroScale: 0.5, macroVar: [0.2, 0.1], cavityAO: 0.25, microStrength: 0.06,
  },
  crystal_core: {
    set: 'crystal', color: 0xff8cf0, metalness: 0, roughness: 0.7, scale: 2.0, space: 'object', feature: 'crystal',
    emissive: 0xff70ee, emissiveIntensity: 4.0, anim: [2.4, 0.4, 0, 2.0], misc: [0.08, 1.0, 0.6, 0.8],
    clearcoat: 1, clearcoatRoughness: 0.03, ior: 1.7, macroScale: 0.5, macroVar: [0.1, 0.1], cavityAO: 0.1, microStrength: 0.05,
  },
  eye: {
    set: 'ceramic', color: 0x1a0408, metalness: 0, roughness: 0.5, scale: 3.0, space: 'object', feature: 'emissive',
    emissive: 0xff2050, emissiveIntensity: 3.2, anim: [3.1, 0.3, 0, 0], clearcoat: 1, clearcoatRoughness: 0.02, normalScale: 0.1, microStrength: 0.02,
  },
};

const stoneDirt = (o: Partial<DirtSpec> = {}): DirtSpec => ({ cavity: 0.9, noise: 0.25, dust: 0.3, streak: 0.5, color: 0x2a251f, roughness: 0.95, ...o });

const ENV: Record<string, MatSpec> = {
  concrete: {
    set: 'concrete', color: 0xc6c3bc, metalness: 0, roughness: 1.0, scale: 0.42, space: 'world', antitile: true, cavityAO: 0.9,
    macroScale: 0.035, macroVar: [0.35, 0.15], grungeScale: 0.19, microStrength: 0.4,
    edge: { gain: 0.9, noise: 1.0, threshold: 0.25, softness: 0.15, color: 0xffffff, colorGain: 1.25, metalness: 0, roughness: 0.95, multiply: true, scratch: 0.1, primer: 0.3 },
    dirt: stoneDirt({ streak: 0.9, color: 0x241f19 }),
  },
  plate_floor: {
    set: 'deck', color: 0xb0a99c, metalness: 0.9, roughness: 1.0, scale: 1.0, space: 'world', cellvar: true, cavityAO: 0.9, cavityMetal: 0.7,
    macroScale: 0.031, macroVar: [0.4, 0.35], grungeScale: 0.17, microStrength: 0.3,
    edge: polishEdge({ colorGain: 1.7, threshold: 0.2, scratch: 0.5 }), dirt: grime({ color: 0x17130f, noise: 0.42, dust: 0.2, streak: 0.3 }),
  },
  plate_trim: {
    set: 'gunmetal', color: 0x7c786f, metalness: 1, roughness: 1.0, scale: 0.8, space: 'world', cellvar: true,
    macroScale: 0.04, macroVar: [0.35, 0.3], grungeScale: 0.21,
    edge: polishEdge({ colorGain: 1.9 }), dirt: grime({ color: 0x15120f, noise: 0.36, streak: 0.7 }),
  },
  grating: {
    set: 'grating', color: 0x9aa0aa, metalness: 0.95, roughness: 1.0, scale: 1.5, space: 'world', cavityAO: 1.0, cavityMetal: 1,
    macroScale: 0.04, macroVar: [0.3, 0.25], grungeScale: 0.2, normalScale: 1.2,
    edge: polishEdge({ colorGain: 1.5 }), dirt: grime({ color: 0x14110e, noise: 0.3, dust: 0.1 }),
  },
  pipe: {
    set: 'galvanised', color: 0xffffff, metalness: 1, roughness: 1.0, scale: 1.3, space: 'world',
    macroScale: 0.06, macroVar: [0.25, 0.3], grungeScale: 0.3,
    edge: polishEdge({ colorGain: 1.3 }), dirt: grime({ color: 0x3a2014, noise: 0.34, streak: 0.8, dust: 0.2 }),
  },
  rock: {
    set: 'rock', color: 0xd2cabd, metalness: 0, roughness: 1.0, scale: 0.3, space: 'world', antitile: true, cavityAO: 1.0,
    macroScale: 0.03, macroVar: [0.4, 0.1], grungeScale: 0.15, microStrength: 0.5, normalScale: 1.15,
    edge: { gain: 0.95, noise: 1.0, threshold: 0.15, softness: 0.4, color: 0xffffff, colorGain: 1.3, metalness: 0, roughness: 0.9, multiply: true, scratch: 0, primer: 0 },
    dirt: stoneDirt({ color: 0x231d16, streak: 0.4 }),
  },
  rock_dark: {
    set: 'rock', color: 0x6e665d, metalness: 0, roughness: 0.95, scale: 0.3, space: 'world', antitile: true, cavityAO: 1.0,
    macroScale: 0.03, macroVar: [0.4, 0.15], grungeScale: 0.15, microStrength: 0.5, normalScale: 1.15,
    edge: { gain: 0.95, noise: 1.0, threshold: 0.15, softness: 0.4, color: 0xffffff, colorGain: 1.4, metalness: 0, roughness: 0.85, multiply: true, scratch: 0, primer: 0 },
    dirt: stoneDirt({ color: 0x100d0a, streak: 0.4 }),
  },
  ice: {
    set: 'ice', color: 0xdff2ff, color2: 0x1f6296, metalness: 0, roughness: 1.0, scale: 0.35, space: 'world', antitile: true, feature: 'ice', cavityAO: 0,
    misc: [0.35, 0.8, 0, 0], sss: [0x7ad0ff, 0.7], clearcoat: 0.8, clearcoatRoughness: 0.08, ior: 1.31,
    macroScale: 0.04, macroVar: [0.15, 0.3], grungeScale: 0.2, microStrength: 0.15,
    dirt: { cavity: 0.5, noise: 0.12, dust: 0.0, streak: 0, color: 0xeef6ff, roughness: 0.85 },
  },
  sand_stone: {
    set: 'sandstone', color: 0xffffff, metalness: 0, roughness: 1.0, scale: 0.22, space: 'world', antitile: true, cavityAO: 1.0,
    macroScale: 0.03, macroVar: [0.3, 0.1], grungeScale: 0.15, microStrength: 0.5,
    edge: { gain: 0.95, noise: 1.0, threshold: 0.15, softness: 0.4, color: 0xffffff, colorGain: 1.25, metalness: 0, roughness: 0.9, multiply: true, scratch: 0, primer: 0 },
    dirt: stoneDirt({ color: 0x4a2c18, dust: 0.45, streak: 0.5 }),
  },
  basalt: {
    set: 'basalt', color: 0x7c7c84, metalness: 0, roughness: 1.0, scale: 0.4, space: 'world', antitile: true, cavityAO: 1.0,
    macroScale: 0.035, macroVar: [0.4, 0.2], grungeScale: 0.17, microStrength: 0.4, normalScale: 1.1,
    edge: { gain: 0.95, noise: 1.0, threshold: 0.15, softness: 0.4, color: 0xffffff, colorGain: 1.5, metalness: 0, roughness: 0.6, multiply: true, scratch: 0, primer: 0 },
    dirt: stoneDirt({ color: 0x0b0908, dust: 0.3, streak: 0.3 }),
  },
  lava_glow: {
    set: 'lava', color: 0xffffff, metalness: 0, roughness: 1.0, scale: 0.4, space: 'world', feature: 'lava', cavityAO: 0,
    emissive: 0xffffff, emissiveIntensity: 4.5, macroScale: 0.05, macroVar: [0.3, 0.1], grungeScale: 0.22, microStrength: 0.3,
  },
  foliage_a: {
    set: 'foliage', color: 0x2f8a5c, color2: 0x67a83c, metalness: 0, roughness: 1.0, scale: 1.4, space: 'object', feature: 'foliage', doubleSided: true,
    wind: { flex: 0.22, flutter: 0.035 }, sss: [0xb8ff5a, 1.3], cavityAO: 0.9, macroScale: 0.5, macroVar: [0.45, 0.2], microStrength: 0.2,
    clearcoat: 0.25, clearcoatRoughness: 0.3,
  },
  foliage_b: {
    set: 'foliage', color: 0x2f9e8c, color2: 0x4a6fc0, metalness: 0, roughness: 0.9, scale: 1.4, space: 'object', feature: 'foliage', doubleSided: true,
    wind: { flex: 0.22, flutter: 0.035 }, sss: [0x6affd8, 1.3], cavityAO: 0.9, macroScale: 0.5, macroVar: [0.45, 0.2], microStrength: 0.2,
    clearcoat: 0.3, clearcoatRoughness: 0.25,
  },
  /** Cap skin of the giant fungi: violet like the far canopy. */
  fungus: {
    set: 'foliage', color: 0x56348c, color2: 0x6e3f8c, metalness: 0, roughness: 0.95, scale: 0.9, space: 'object', feature: 'foliage', doubleSided: true,
    wind: { flex: 0.22, flutter: 0.02 }, sss: [0x8a5ae0, 0.5], cavityAO: 0.9, macroScale: 0.35, macroVar: [0.4, 0.2], microStrength: 0.2,
    clearcoat: 0.3, clearcoatRoughness: 0.35,
  },
  /** Cushions on rock: matte, dense, does not move. */
  moss: {
    set: 'foliage', color: 0x2e5324, color2: 0x4c5e26, metalness: 0, roughness: 1.6, roughAdd: 0.25, scale: 2.4, space: 'world', feature: 'foliage',
    sss: [0x7fae40, 0.2], cavityAO: 1.0, normalScale: 1.3, macroScale: 0.12, macroVar: [0.5, 0.05], grungeScale: 0.5, microStrength: 0.6,
  },
  bark: {
    set: 'bark', color: 0xb9a48e, metalness: 0, roughness: 1.0, scale: 0.8, space: 'object', wind: { flex: 0.22, flutter: 0 }, cavityAO: 1.0,
    macroScale: 0.4, macroVar: [0.3, 0.1], microStrength: 0.4, normalScale: 1.2,
    dirt: { cavity: 0.9, noise: 0.25, dust: 0, streak: 0.3, color: 0x1c2a16, roughness: 0.95 },
  },
  bio_glow: {
    set: 'foliage', color: 0x1c5a58, metalness: 0, roughness: 0.7, scale: 2.2, space: 'object', feature: 'bioglow', wind: { flex: 0.22, flutter: 0.02 },
    emissive: 0x30ffd0, emissiveIntensity: 3.2, anim: [1.2, 0.6, 0, 1.6], cavityAO: 0.6, clearcoat: 0.6, clearcoatRoughness: 0.15, sss: [0x30ffd0, 0.6],
  },
  snow: {
    set: 'snow', color: 0xf6f9fd, metalness: 0, roughness: 1.0, scale: 0.5, space: 'world', antitile: true, feature: 'snow', cavityAO: 0,
    misc: [1.0, 0, 0, 0], sss: [0xa8d4ff, 0.9], macroScale: 0.03, macroVar: [0.08, 0.15], grungeScale: 0.2, microStrength: 0.35,
    sheen: [0.6, 0.75, 1.0],
  },
  solar_cell: {
    set: 'solar', color: 0xa8c4ff, metalness: 0.15, roughness: 1.0, scale: 0.55, space: 'object', feature: 'solar', clearcoat: 1, clearcoatRoughness: 0.03,
    iridescence: 0.12, iridescenceIOR: 1.6, iridescenceThickness: [300, 420], macroScale: 0.2, macroVar: [0.15, 0.1], microStrength: 0.05,
    dirt: grime({ color: 0x1c2230, cavity: 0.6, noise: 0.12, dust: 0.06, streak: 0.25 }),
  },
  light_strip: {
    set: 'paint', color: 0x8a9096, color2: 0xff3410, metalness: 0, roughness: 0.6, scale: 1.5, space: 'world', feature: 'lightstrip',
    emissive: 0x7fe9ff, emissiveIntensity: 2.4, clearcoat: 1, clearcoatRoughness: 0.1,
    dirt: grime({ cavity: 0.6, noise: 0.12, dust: 0.15, streak: 0.1 }),
  },
  /** Work-light lens: steady warm white, dims with the base power like the strips. */
  lamp_warm: {
    set: 'paint', color: 0x968c7c, color2: 0xff3410, metalness: 0, roughness: 0.6, scale: 1.5, space: 'world', feature: 'lightstrip',
    emissive: 0xffc58a, emissiveIntensity: 5, clearcoat: 1, clearcoatRoughness: 0.1,
    dirt: grime({ cavity: 0.4, noise: 0.08, dust: 0.05, streak: 0.05 }),
  },
  ember: {
    set: 'lava', color: 0x000000, metalness: 0, roughness: 1.0, scale: 2.2, grungeScale: 1.7, space: 'object', feature: 'ember', cavityAO: 0,
    emissive: 0xffb030, emissiveIntensity: 7, castShadow: false,
  },
};

export const PALETTE: Readonly<Record<string, MatSpec>> = { ...TECH, ...CHORUS, ...ENV };
export const PALETTE_NAMES: readonly string[] = Object.keys(PALETTE);
/** Used for unknown material names (with a one-time console warning). */
export const FALLBACK_NAME = 'hull_secondary';
