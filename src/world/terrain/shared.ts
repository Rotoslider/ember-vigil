/** Uniforms + GLSL helpers shared by every terrain-side material. */
import * as THREE from 'three';
import type { BiomeId } from '../../core/types';
import type { BiomePreset, ReactiveUniforms } from './types';

export const BIOME_INDEX: Record<BiomeId, number> = { verdant: 0, glacier: 1, dunes: 2, caldera: 3, orbital: 4 };

export interface SharedUniforms extends ReactiveUniforms {
  uTime: { value: number };
  uDetail: { value: THREE.Texture };
  uDetailN: { value: THREE.Texture };
  /** dir.x, dir.z, strength 0–1, gust clock. */
  uWind: { value: THREE.Vector4 };
  uLiquidLevel: { value: number };
  uPower: { value: number };
  uColRock: { value: THREE.Color };
  uColRockAlt: { value: THREE.Color };
  uColSoil: { value: THREE.Color };
  uColCover: { value: THREE.Color };
  uColCoverAlt: { value: THREE.Color };
  uColAccent: { value: THREE.Color };
  uColGlow: { value: THREE.Color };
  uColLiquidA: { value: THREE.Color };
  uColLiquidB: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uFogColorLin: { value: THREE.Color };
  uFogDensity: { value: number };
  [key: string]: { value: unknown };
}

export function createSharedUniforms(preset: BiomePreset, reactive: ReactiveUniforms, detail: THREE.Texture, normal: THREE.Texture, liquid: number): SharedUniforms {
  const p = preset.palette;
  const c = (hex: string): { value: THREE.Color } => ({ value: new THREE.Color(hex) });
  return {
    ...reactive,
    uTime: { value: 0 },
    uDetail: { value: detail },
    uDetailN: { value: normal },
    uWind: { value: new THREE.Vector4(preset.env.windDir.x, preset.env.windDir.z, preset.env.windStrength, 0) },
    uLiquidLevel: { value: liquid },
    uPower: { value: 1 },
    uColRock: c(p.rock), uColRockAlt: c(p.rockAlt), uColSoil: c(p.soil), uColCover: c(p.cover), uColCoverAlt: c(p.coverAlt),
    uColAccent: c(p.accent), uColGlow: c(p.glow), uColLiquidA: c(p.liquidShallow), uColLiquidB: c(p.liquidDeep),
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
    uFogColorLin: { value: new THREE.Color(preset.env.fogColor) },
    uFogDensity: { value: preset.env.fogDensity },
  };
}

/** Declarations for the shared uniforms (fragment or vertex). */
export const SHARED_PARS = /* glsl */ `
uniform float uTime;
uniform sampler2D uDetail;
uniform sampler2D uDetailN;
uniform vec4 uWind;
uniform float uLiquidLevel;
uniform float uPower;
uniform vec3 uColRock, uColRockAlt, uColSoil, uColCover, uColCoverAlt, uColAccent, uColGlow, uColLiquidA, uColLiquidB;
uniform vec3 uSunDir, uSunColor, uFogColorLin;
uniform float uFogDensity;
`;

export const TRIPLANAR_GLSL = /* glsl */ `
vec3 triWeights(vec3 n) { vec3 w = pow(abs(n), vec3(6.0)); return w / (w.x + w.y + w.z); }
vec4 triSample(sampler2D t, vec3 p, vec3 w) {
  return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
}
/** World-space detail normal: mixA weights the soft-bump map (RG), 1−mixA the cracked-plate map (BA). */
vec3 triNormal(vec3 p, vec3 n, vec3 w, float mixA, float strength) {
  vec4 tx = texture2D(uDetailN, p.zy), ty = texture2D(uDetailN, p.xz), tz = texture2D(uDetailN, p.xy);
  vec2 nx = mix(tx.ba, tx.rg, mixA) * 2.0 - 1.0;
  vec2 ny = mix(ty.ba, ty.rg, mixA) * 2.0 - 1.0;
  vec2 nz = mix(tz.ba, tz.rg, mixA) * 2.0 - 1.0;
  vec3 d = vec3(0.0, nx.y, nx.x) * w.x + vec3(ny.x, 0.0, ny.y) * w.y + vec3(nz.x, nz.y, 0.0) * w.z;
  return normalize(n + d * strength);
}
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;

/** Rolling gusts: returns 0–1 gust intensity at a world position (shared by cover, props, fog). */
export const WIND_GLSL = /* glsl */ `
float windGust(vec2 xz) {
  vec2 d = uWind.xy;
  vec2 q = xz * 0.011 - d * uWind.w * 0.085;
  float g = texture2D(uDetail, q).r * 0.65 + texture2D(uDetail, q * 2.7 + 0.31 - d * uWind.w * 0.05).r * 0.35;
  return smoothstep(0.34, 0.78, g);
}
`;

export function patchShader(src: string, anchor: string, replacement: string): string {
  if (!src.includes(anchor)) throw new Error(`terrain shader patch: anchor not found: ${anchor}`);
  return src.replace(anchor, replacement);
}
