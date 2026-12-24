/**
 * Liquid surfaces cut from the terrain grid (per-vertex depth → shoreline effects without a depth
 * texture): misty algae-lit WATER, thick cracked lake ICE, and emissive flowing LAVA with crust.
 * All are MeshStandardMaterials with injected shading so they take engine lights, shadows and fog.
 */
import * as THREE from 'three';
import { REACTIVE_GLSL } from './reactiveField';
import { patchShader, SHARED_PARS, TRIPLANAR_GLSL, type SharedUniforms } from './shared';
import { REACTIVE_SURFACE_GLSL } from './terrainMaterial';
import type { WaterKind } from './types';

const VERT_PARS = '#include <common>\nattribute float aDepth;\nvarying vec3 vTPos;\nvarying float vDepth;';
const VERT_MAIN = '#include <begin_vertex>\nvTPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvDepth = aDepth;';
const FRAG_PARS = /* glsl */ `#include <common>
varying vec3 vTPos;
varying float vDepth;
uniform vec4 uTrail;
${SHARED_PARS}
${REACTIVE_GLSL}
${TRIPLANAR_GLSL}
`;

const WATER = /* glsl */ `
vec3 P = vTPos;
vec3 V = normalize(cameraPosition - P);
float depth = vDepth;
vec2 flow = uWind.xy * 0.35 + vec2(0.11, 0.07);
vec2 uv1 = P.xz * 0.19 + flow * uTime * 0.07;
vec2 uv2 = P.xz * 0.47 - flow.yx * uTime * 0.11 + 0.37;
vec3 wv = reactiveWind(P.xz);
vec2 nn = (texture2D(uDetailN, uv1).rg * 2.0 - 1.0) * 0.55 + (texture2D(uDetailN, uv2).rg * 2.0 - 1.0) * 0.35;
// blast ripples: concentric push from the impulse field
nn += wv.xy * 0.5 * sin(uTime * 14.0 - length(P.xz) * 3.0);
vec3 Nw = normalize(vec3(nn.x * 0.22, 1.0, nn.y * 0.22));
float fres = pow(1.0 - max(dot(Nw, V), 0.0), 4.0);
float deepF = smoothstep(0.0, 2.3, depth);
vec3 albedo = mix(uColLiquidA * 0.55, uColLiquidB, deepF);
// glowing algae: slow swirling filaments, thick near the banks, flaring where the water is disturbed
vec2 swirl = (texture2D(uDetail, P.xz * 0.013 + flow * uTime * 0.004).rg - 0.5) * 9.0;
vec4 a1 = texture2D(uDetail, (P.xz + swirl) * 0.031 + flow * uTime * 0.009);
vec4 a2 = texture2D(uDetail, (P.xz + swirl * 0.6) * 0.11 - flow * uTime * 0.016 + nn * 0.03);
vec4 a3 = texture2D(uDetail, P.xz * 0.006 + 0.21);
float fil = (1.0 - smoothstep(0.0, 0.16, a1.b)) * 0.85 + (1.0 - smoothstep(0.0, 0.1, a2.b)) * 0.3;
float patchM = smoothstep(0.5, 0.78, a3.r * 0.7 + a1.r * 0.45 + (1.0 - deepF) * 0.22);
float algae = fil * patchM + smoothstep(0.4, 0.0, depth) * 0.35 * a2.g * smoothstep(0.4, 0.6, a3.g);
float pulse = 0.65 + 0.35 * sin(uTime * 0.8 + a1.g * 9.0);
vec3 emis = uColGlow * algae * pulse * (0.9 + wv.z * 6.0) + uColGlow * wv.z * 0.6 * a2.a;
// hazy sky/horizon reflection stand-in (the real env map, if the engine sets one, adds on top)
emis += mix(uFogColorLin, uColLiquidB, 0.55) * fres * 0.4;
float foam = smoothstep(0.16, 0.0, depth) * smoothstep(0.4, 0.7, a2.r + a2.a * 0.4);
albedo = mix(albedo, vec3(0.6, 0.8, 0.76), foam * 0.45);
float alpha = mix(0.42, 0.93, deepF) + fres * 0.25 + foam * 0.3;
alpha *= smoothstep(-0.04, 0.1, depth);
diffuseColor = vec4(albedo, clamp(alpha, 0.0, 1.0));
float tRough = 0.06 + foam * 0.4;
vec3 tNrmW = Nw;
vec3 tEmis = emis;
`;

const ICE = /* glsl */ `
vec3 P = vTPos;
vec3 V = normalize(cameraPosition - P);
float depth = vDepth;
vec3 Nw = vec3(0.0, 1.0, 0.0);
vec4 dA = texture2D(uDetail, P.xz * 0.31);
vec4 dB = texture2D(uDetail, P.xz * 0.067);
vec4 dC = texture2D(uDetail, P.xz * 0.0117 + 0.13);
// parallax-stacked crack sheets inside the ice
vec2 par = V.xz / max(V.y, 0.25);
float cracks = 0.0;
for (int i = 0; i < 4; i++) {
  float fi = float(i);
  vec2 q = P.xz - par * (0.12 + fi * 0.3);
  float c = 1.0 - smoothstep(0.0, 0.05 + fi * 0.025, texture2D(uDetail, q * 0.052 + fi * 0.13).b);
  cracks += c * (1.0 - fi * 0.22);
}
float hair = 1.0 - smoothstep(0.0, 0.07, dA.b);
float bubbles = smoothstep(0.8, 0.95, 1.0 - texture2D(uDetail, (P.xz - par * 0.5) * 0.9).g);
float deepF = smoothstep(0.0, 2.4, depth);
vec3 albedo = mix(uColLiquidA, uColLiquidB, deepF * 0.92);
albedo += vec3(0.75, 0.9, 1.0) * (cracks * 0.2 + hair * 0.12 + bubbles * 0.2);
// wind-blown snow lying on the ice
float snow = smoothstep(0.5, 0.72, dC.r * 0.7 + dB.r * 0.5 + (1.0 - deepF) * 0.35);
snow = max(snow, smoothstep(0.35, 0.0, depth));
albedo = mix(albedo, uColCover * (0.86 + 0.2 * dA.r), snow);
float rough = mix(0.07 + hair * 0.2, 0.8, snow);
vec3 emis = uColAccent * (cracks * 0.1 + 0.035) * (1.0 - snow) * deepF;
vec2 sn = (texture2D(uDetailN, P.xz * 0.12).rg * 2.0 - 1.0) * 0.3 + (texture2D(uDetailN, P.xz * 0.45).rg * 2.0 - 1.0) * 0.15;
Nw = normalize(Nw + vec3(sn.x, 0.0, sn.y) * snow);
${REACTIVE_SURFACE_GLSL}
float fres = pow(1.0 - max(dot(Nw, V), 0.0), 5.0);
emis += uFogColorLin * fres * 0.4 * (1.0 - snow);
diffuseColor = vec4(albedo, smoothstep(-0.06, 0.05, depth));
float tRough = clamp(rough, 0.04, 1.0);
vec3 tNrmW = Nw;
vec3 tEmis = emis;
`;

const LAVA = /* glsl */ `
vec3 P = vTPos;
float depth = vDepth;
vec3 wv = reactiveWind(P.xz);
vec2 flow = normalize(uWind.xy + vec2(0.3, 0.2)) * 0.6;
// two-phase flow so the crust slides without visible stretching
float ph = fract(uTime * 0.045), ph2 = fract(uTime * 0.045 + 0.5);
float wgt = abs(ph * 2.0 - 1.0);
vec2 warp = (texture2D(uDetail, P.xz * 0.021 + uTime * 0.004).rg - 0.5) * 2.2;
vec2 q1 = (P.xz + warp) * 0.058 - flow * ph * 0.9, q2 = (P.xz + warp) * 0.058 - flow * ph2 * 0.9 + 0.43;
vec4 c1 = texture2D(uDetail, q1), c2 = texture2D(uDetail, q2);
vec4 cc = mix(c1, c2, wgt);
vec4 f1 = texture2D(uDetail, q1 * 3.7), f2 = texture2D(uDetail, q2 * 3.7);
vec4 ff = mix(f1, f2, wgt);
float hotCore = smoothstep(0.15, 1.9, depth);
float crustN = smoothstep(0.0, 0.34, cc.b) * 0.75 + smoothstep(0.05, 0.4, ff.b) * 0.25;
float temp = (1.0 - crustN) * 1.25 + hotCore * 0.5 + (cc.r - 0.5) * 0.7 + (texture2D(uDetail, P.xz * 0.009 + 0.3).r - 0.5) * 1.1 + wv.z * 0.8 - 0.52;
temp += 0.1 * sin(uTime * 0.7 + cc.g * 14.0);
temp = clamp(temp, 0.0, 1.5);
vec3 glow = mix(vec3(0.5, 0.02, 0.0), vec3(1.0, 0.2, 0.01), smoothstep(0.15, 0.55, temp));
glow = mix(glow, vec3(1.0, 0.62, 0.13), smoothstep(0.5, 0.95, temp));
glow = mix(glow, vec3(1.0, 0.92, 0.6), smoothstep(0.95, 1.4, temp));
float lum = smoothstep(0.1, 0.5, temp) * (0.6 + 2.6 * temp * temp);
vec3 albedo = mix(vec3(0.02, 0.016, 0.016), vec3(0.07, 0.05, 0.045), ff.a) * (1.0 - smoothstep(0.3, 0.7, temp));
vec3 Nw = normalize(vec3((c1.b - cc.g) * 0.0, 1.0, 0.0) + vec3(dFdx(crustN), 0.0, dFdy(crustN)) * 2.5);
diffuseColor = vec4(albedo, smoothstep(-0.05, 0.06, depth));
float tRough = mix(0.5, 0.85, ff.a);
vec3 tNrmW = Nw;
vec3 tEmis = glow * lum * 2.1;
`;

export function createLiquidMaterial(kind: WaterKind, shared: SharedUniforms, trail: THREE.Vector4): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.1, metalness: 0,
    transparent: true, depthWrite: kind !== 'water',
  });
  const body = kind === 'water' ? WATER : kind === 'ice' ? ICE : LAVA;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uTrail: { value: trail } });
    shader.vertexShader = patchShader(patchShader(shader.vertexShader, '#include <common>', VERT_PARS), '#include <begin_vertex>', VERT_MAIN);
    let f = shader.fragmentShader;
    f = patchShader(f, '#include <common>', FRAG_PARS);
    f = patchShader(f, '#include <map_fragment>', body);
    f = patchShader(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;');
    f = patchShader(f, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNrmW, 0.0)).xyz);');
    f = patchShader(f, '#include <emissivemap_fragment>', 'totalEmissiveRadiance = tEmis;');
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `ev-liquid-${kind}`;
  return mat;
}
