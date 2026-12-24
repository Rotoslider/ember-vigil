/**
 * One material for procedural props, creep crystals, beacons and ground cover: vertex-colour albedo
 * with triplanar detail, wind sway + blast bending in the vertex stage, settled biome cover (moss /
 * snow / sand / ash) on up-facing surfaces, emissive glow parts, and the ReactiveField responses.
 * MeshStandardMaterial underneath → engine lights, shadows and fog apply.
 */
import * as THREE from 'three';
import type { BiomeId } from '../../core/types';
import { REACTIVE_GLSL } from './reactiveField';
import { patchShader, SHARED_PARS, TRIPLANAR_GLSL, WIND_GLSL, type SharedUniforms } from './shared';
import { COVER_DENSITY_GLSL, type CoverFalloff } from './scatter';
import { REACTIVE_SURFACE_GLSL } from './terrainMaterial';

export interface PropMaterialOpts {
  key: string;
  /** Ground-cover mode: colours come from a root→tip ramp, normals lean up, flattens under trails/burns/creep. */
  cover?: { color: string; colorTip: string; radius: number; cx: number; cz: number; flatten: number; rough: number; falloff: CoverFalloff };
  /** Creep crystals: scale with the creep channel at the instance origin. */
  grow?: boolean;
  /** Glow follows base power (survey beacons). */
  powered?: boolean;
  doubleSide?: boolean;
  swayAmp?: number;
  impulseAmp?: number;
  glowGain?: number;
  /** 0–1 settled biome cover on up-facing surfaces. */
  topCover?: number;
  topRough?: number;
}

const VERT_PARS = /* glsl */ `#include <common>
attribute vec3 aFx;
varying vec3 vTPos;
varying vec3 vTNrm;
varying vec3 vFx;
varying vec4 vInst;
uniform vec4 uProp;
uniform vec4 uProp2;
uniform vec4 uCoverFade;
${SHARED_PARS}
${REACTIVE_GLSL}
${WIND_GLSL}
#ifdef PROP_COVER
${COVER_DENSITY_GLSL}
#endif
`;

const VERT_PROJECT = /* glsl */ `
mat4 instM = mat4(1.0);
#ifdef USE_INSTANCING
  instM = instanceMatrix;
#endif
vec3 origin = (modelMatrix * instM * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
float rnd = fract(sin(dot(origin.xz, vec2(12.9898, 78.233))) * 43758.5453);
float fade = 1.0;
#ifdef PROP_GROW
  float cr = reactiveSample(origin.xz).z;
  fade = smoothstep(0.12 + rnd * 0.5, 0.36 + rnd * 0.5, cr);
  transformed *= fade;
#endif
#ifdef PROP_COVER
  vec4 rfv = reactiveSample(origin.xz);
  fade = 1.0 - smoothstep(uCoverFade.z * 0.78, uCoverFade.z, distance(origin.xz, uCoverFade.xy));
  float flat_ = max(rfv.y * 0.8, max(smoothstep(0.1, 0.5, rfv.x) * 0.85, smoothstep(0.2, 0.6, rfv.z))) * uProp2.x;
  transformed.y *= 1.0 - flat_;
  transformed.xz *= 1.0 + flat_ * 0.4;
  // thin out with distance: the last instances before the cut shrink away, the others widen to keep the ground covered
  float dens = coverDensity(distance(origin, cameraPosition));
  fade *= 1.0 - smoothstep(dens * 0.8, dens, aRank * step(dens, 0.999));
  transformed.xz *= min(1.0 / sqrt(dens), 2.2);
  transformed *= fade;
#endif
vec4 wpos = modelMatrix * instM * vec4(transformed, 1.0);
float gust = windGust(origin.xz);
float ph = origin.x * 0.37 + origin.z * 0.23 + rnd * 6.0;
float flutter = sin(uTime * (1.5 + uWind.z * 2.5) + ph) * 0.6 + sin(uTime * 3.9 + ph * 1.7) * 0.3;
vec2 off = uWind.xy * (gust * 0.62 + flutter * 0.14 * (0.4 + gust) + 0.05) * uWind.z * uProp.x;
vec3 imp = reactiveWind(origin.xz);
off += imp.xy * uProp.y;
off *= aFx.y;
float ol = length(off);
wpos.xyz += vec3(off.x, -ol * ol * 0.3, off.y);
vTPos = wpos.xyz;
vTNrm = normalize(mat3(modelMatrix) * mat3(instM) * objectNormal);
#ifdef PROP_COVER
  vTNrm = normalize(mix(vTNrm, vec3(0.0, 1.0, 0.0), 0.62));
#endif
vFx = aFx;
vInst = vec4(gust + imp.z * 0.5, wpos.y - origin.y, rnd, fade);
vec4 mvPosition = viewMatrix * wpos;
gl_Position = projectionMatrix * mvPosition;
`;

const FRAG_PARS = /* glsl */ `#include <common>
varying vec3 vTPos;
varying vec3 vTNrm;
varying vec3 vFx;
varying vec4 vInst;
uniform vec4 uProp;
uniform vec4 uProp2;
uniform vec4 uTrail;
uniform vec3 uCovA;
uniform vec3 uCovB;
${SHARED_PARS}
${REACTIVE_GLSL}
${TRIPLANAR_GLSL}
`;

const FRAG_BODY = /* glsl */ `
vec3 P = vTPos;
vec3 Ng = normalize(vTNrm);
#ifndef PROP_COVER
  if (!gl_FrontFacing) Ng = -Ng;
#endif
vec3 tw = triWeights(Ng);
vec4 dA = triSample(uDetail, P * 0.43, tw);
vec4 dB = triSample(uDetail, P * 0.083, tw);
float glowA = vFx.x, gloss = vFx.z;
vec3 albedo; float rough; vec3 emis = vec3(0.0); vec3 Nw = Ng;
#ifdef PROP_COVER
  float ramp = vFx.z;
  albedo = mix(uCovA, uCovB, ramp * ramp) * vColor.rgb * (0.78 + 0.44 * dB.r);
  albedo *= mix(0.5, 1.0, ramp) * (1.0 + vInst.x * 0.3 * vFx.y);
  rough = uProp2.y;
  emis = uCovB * glowA * uProp.z * (0.65 + 0.35 * sin(uTime * 1.7 + vInst.z * 40.0)) * (1.0 + vInst.x * 0.6);
#else
  albedo = vColor.rgb * (0.72 + 0.56 * dA.r) * mix(0.78 + 0.44 * dB.a, 1.0, gloss);
  albedo *= mix(mix(0.6, 1.0, smoothstep(0.02, 0.22, dA.b)), 1.0, gloss);
  rough = clamp(mix(0.92, 0.14, gloss) + (dA.a - 0.5) * 0.16 * (1.0 - gloss), 0.05, 1.0);
  float topM = smoothstep(0.42, 0.8, Ng.y + (dB.r - 0.5) * 0.6 + (dA.g - 0.5) * 0.25) * uProp.w * (1.0 - step(0.01, glowA)) * (1.0 - step(0.01, vFx.y));
  vec3 topC = mix(uColCover, uColCoverAlt, dB.g) * (0.8 + 0.4 * dA.r);
  albedo = mix(albedo, topC, topM);
  rough = mix(rough, uProp2.z, topM);
  float baseM = smoothstep(0.8, 0.0, vInst.y) * (1.0 - glowA);
  albedo = mix(albedo, mix(albedo * 0.5, uColSoil, 0.3), baseM * 0.7);
  float pulse = 0.78 + 0.22 * sin(uTime * 1.3 + vInst.z * 30.0);
  #ifdef PROP_POWERED
    float flick = uPower < 0.55 ? step(0.3, fract(sin(floor(uTime * 9.0) + vInst.z * 7.0) * 43758.5)) : 1.0;
    pulse = mix(0.04, 1.0, uPower) * flick;
  #endif
  // glow 0.3–0.7 tags a "spotted" surface: crisp bioluminescent dots from the cell noise
  float spotTag = step(0.05, glowA) * step(glowA, 0.7);
  float cellS = triSample(uDetail, P * 0.11, tw).g;
  float spots = (1.0 - smoothstep(0.1, 0.3, cellS)) * smoothstep(0.3, 0.6, dB.r + 0.15);
  float glowM = mix(glowA, spots * 1.4, spotTag);
  emis = mix(vColor.rgb, uColGlow, spotTag) * glowM * uProp.z * pulse;
  albedo *= 1.0 - min(1.0, glowM) * 0.75;
  Nw = triNormal(P * 0.43, Nw, tw, mix(0.35, 1.0, topM), mix(0.75, 0.12, gloss) * (1.0 - min(1.0, glowM)));
#endif
${REACTIVE_SURFACE_GLSL}
diffuseColor.rgb = albedo;
float tRough = clamp(rough, 0.04, 1.0);
vec3 tNrmW = Nw;
vec3 tEmis = emis;
`;

export function createPropMaterial(shared: SharedUniforms, biome: BiomeId, trail: THREE.Vector4, o: PropMaterialOpts): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true,
    side: o.doubleSide || o.cover ? THREE.DoubleSide : THREE.FrontSide,
  });
  const defines: Record<string, unknown> = { ...(mat.defines ?? {}) };
  if (o.cover) defines.PROP_COVER = 1;
  if (o.grow) defines.PROP_GROW = 1;
  if (o.powered) defines.PROP_POWERED = 1;
  mat.defines = defines;
  const own = {
    uProp: { value: new THREE.Vector4(o.swayAmp ?? 0.5, o.impulseAmp ?? 0.6, o.glowGain ?? 3, o.topCover ?? 0) },
    uProp2: { value: new THREE.Vector4(o.cover?.flatten ?? 0, o.cover?.rough ?? 0.8, o.topRough ?? 0.9, 0) },
    uCoverFade: { value: new THREE.Vector4(o.cover?.cx ?? 0, o.cover?.cz ?? 0, o.cover?.radius ?? 1e6, 0) },
    uCovA: { value: new THREE.Color(o.cover?.color ?? '#ffffff') },
    uCovB: { value: new THREE.Color(o.cover?.colorTip ?? '#ffffff') },
    uTrail: { value: trail },
    uCoverLod: { value: new THREE.Vector2(o.cover?.falloff.full ?? 1e6, o.cover?.falloff.min ?? 1) },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    let v = shader.vertexShader;
    v = patchShader(v, '#include <common>', VERT_PARS);
    v = patchShader(v, '#include <project_vertex>', VERT_PROJECT);
    shader.vertexShader = v;
    let f = shader.fragmentShader;
    f = patchShader(f, '#include <common>', FRAG_PARS);
    f = patchShader(f, '#include <map_fragment>', FRAG_BODY);
    f = patchShader(f, '#include <color_fragment>', '');
    f = patchShader(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;');
    f = patchShader(f, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNrmW, 0.0)).xyz);');
    f = patchShader(f, '#include <emissivemap_fragment>', 'totalEmissiveRadiance = tEmis;');
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `ev-prop-${biome}-${o.cover ? 'c' : ''}${o.grow ? 'g' : ''}${o.powered ? 'p' : ''}`;
  mat.userData.key = o.key;
  return mat;
}

export const TOP_COVER: Record<BiomeId, { amount: number; rough: number }> = {
  verdant: { amount: 0.85, rough: 0.92 },
  glacier: { amount: 1, rough: 0.72 },
  dunes: { amount: 0.6, rough: 0.9 },
  caldera: { amount: 0.5, rough: 0.96 },
  orbital: { amount: 0, rough: 0.8 },
};
