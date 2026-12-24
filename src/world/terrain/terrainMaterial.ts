/**
 * Terrain surface: MeshStandardMaterial (so it takes the engine's lights, shadows and fog) with a
 * procedural triplanar layer stack injected — rock / soil / cover blended by slope, height, baked
 * cavity and noise, detail normals, liquid-edge effects, and the ReactiveField responses
 * (burns with glowing edges, compacted trails, Chorus creep).
 */
import * as THREE from 'three';
import type { BiomeId } from '../../core/types';
import { REACTIVE_GLSL } from './reactiveField';
import { BIOME_INDEX, patchShader, SHARED_PARS, TRIPLANAR_GLSL, type SharedUniforms } from './shared';

const FRAG_PARS = /* glsl */ `
varying vec3 vTPos;
varying vec3 vTNrm;
varying vec4 vTMask;
${SHARED_PARS}
${REACTIVE_GLSL}
${TRIPLANAR_GLSL}
`;

/** Shared reactive response, also used by props/cover (expects albedo, rough, emis, Nw, P, dA, dB in scope). */
export const REACTIVE_SURFACE_GLSL = /* glsl */ `
{
  vec4 rf = reactiveSample(P.xz);
  // ── Chorus creep: violet veined crust
  float cr = rf.z;
  if (cr > 0.004) {
    float vein = pow(1.0 - smoothstep(0.0, 0.17, dB.b), 1.6);
    float veinFine = 1.0 - smoothstep(0.0, 0.16, dA.b);
    float crust = smoothstep(0.05, 0.34, cr + (dB.r - 0.5) * 0.3);
    vec3 crustCol = mix(vec3(0.035, 0.016, 0.06), vec3(0.12, 0.05, 0.17), dA.r) + vec3(0.02, 0.05, 0.06) * pow(1.0 - abs(dot(Nw, normalize(cameraPosition - P))), 3.0);
    albedo = mix(albedo, crustCol, crust * 0.96);
    rough = mix(rough, 0.3 + 0.25 * dA.a, crust);
    float pulse = 0.55 + 0.45 * sin(uReactiveTime * 1.9 - (P.x + P.z) * 0.22 + dB.r * 9.0);
    float grow = smoothstep(0.04, 0.45, cr);
    emis += vec3(0.55, 0.03, 0.85) * (vein * 0.85 + veinFine * 0.16) * grow * pulse;
    emis += vec3(0.4, 0.03, 0.7) * smoothstep(0.03, 0.14, cr) * (1.0 - smoothstep(0.14, 0.34, cr)) * 0.12;
    Nw = normalize(Nw + vec3(dFdx(dB.b), 0.0, dFdy(dB.b)) * crust * 3.0);
  }
  // ── trails: compacted, darker, with a pressed-in rim
  float tr = rf.y;
  if (tr > 0.004) {
    float e = 0.3;
    float tx = reactiveSample(P.xz + vec2(e, 0.0)).y, tz = reactiveSample(P.xz + vec2(0.0, e)).y;
    vec2 g = vec2(tx - tr, tz - tr) / e;
    Nw = normalize(Nw + vec3(g.x, 0.0, g.y) * uTrail.w);
    albedo = mix(albedo, albedo * uTrail.rgb, tr * 0.9);
    rough = mix(rough, min(1.0, rough + 0.12), tr);
  }
  // ── scorch: char, ash halo, embers along the edge and in cracks while hot
  float sc = rf.x;
  if (sc > 0.004) {
    float heat = rf.w;
    float burn = smoothstep(0.1, 0.5, sc + (dA.r * 0.6 + dB.g * 0.4 - 0.5) * 0.3);
    float halo = smoothstep(0.02, 0.2, sc) * (1.0 - smoothstep(0.22, 0.6, sc));
    albedo = mix(albedo, albedo * 0.45 + vec3(0.03, 0.028, 0.026), halo * 0.55);
    albedo = mix(albedo, vec3(0.017, 0.015, 0.014) + 0.03 * dA.a, burn * 0.95);
    rough = mix(rough, 0.96, burn);
    float flick = 0.62 + 0.38 * sin(uReactiveTime * 8.0 + dB.r * 37.0 + dA.g * 11.0);
    float crackE = 1.0 - smoothstep(0.02, 0.3, dA.b);
    float speck = 0.45 * smoothstep(0.7, 0.86, dA.a) * smoothstep(0.35, 0.75, dB.r);
    emis += vec3(1.0, 0.3, 0.04) * halo * (0.1 * speck + heat * (0.8 + 2.4 * speck + 1.6 * crackE)) * flick * 3.2;
    emis += vec3(1.0, 0.52, 0.14) * burn * heat * heat * (crackE * 2.6 + 0.25) * flick * 2.4;
  }
}
`;

const FRAG_LAYERS = /* glsl */ `
vec3 P = vTPos;
vec3 Ng = normalize(vTNrm);
vec3 tw = triWeights(Ng);
float slope = 1.0 - Ng.y;
float camDist = distance(cameraPosition, P);
float nearF = 1.0 - smoothstep(40.0, 240.0, camDist);
vec4 dA = triSample(uDetail, P * 0.31, tw);
vec4 dB = triSample(uDetail, P * 0.067, tw);
vec4 dC = texture2D(uDetail, P.xz * 0.0117 + 0.13);
vec4 dD = texture2D(uDetail, P.xz * 0.0023 + 0.41);
float macro = dC.r * 0.6 + dD.r * 0.4;
float cav = vTMask.x;
float special = vTMask.z;
float basin = vTMask.w;
float above = P.y - uLiquidLevel;
vec3 albedo; float rough = 0.9; vec3 emis = vec3(0.0); vec3 Nw = Ng;
float nMixA = 1.0, nStr = 0.5;

#if BIOME == 0
  // ───────────── VERDANT: limestone + humus + moss, bioluminescent shoreline
  float rockM = smoothstep(0.2, 0.42, slope + (dB.r - 0.5) * 0.3 + special * 0.08);
  float mossRock = smoothstep(0.45, 0.8, Ng.y + (dB.g - 0.5) * 0.7 + (cav - 0.5) * 0.6) * 0.75;
  float coverM = smoothstep(0.32, 0.6, macro + (dB.r - 0.5) * 0.5 + (cav - 0.5) * 0.7 + 0.18) * (1.0 - smoothstep(-0.2, 1.1, -above + 0.9));
  vec3 rockC = mix(uColRock, uColRockAlt, smoothstep(0.3, 0.7, dB.r + (dA.r - 0.5) * 0.4));
  rockC *= mix(0.5, 1.0, smoothstep(0.02, 0.3, dA.b)) * (0.72 + 0.6 * dA.a);
  vec3 soilC = uColSoil * (0.6 + 0.8 * dA.r) * mix(vec3(1.0), vec3(0.8, 0.95, 0.7), dB.g * 0.5);
  vec3 coverC = mix(uColCover, uColCoverAlt, smoothstep(0.3, 0.75, dC.g * 0.6 + dB.r * 0.5 + (dA.r - 0.5) * 0.3));
  coverC = mix(coverC, uColAccent * 0.55, smoothstep(0.68, 0.8, dD.g * 0.5 + dC.r * 0.6) * 0.55);
  coverC *= 0.65 + 0.7 * dA.r * dA.a * 2.0;
  albedo = mix(soilC, coverC, coverM);
  rockC = mix(rockC, coverC * 0.85, mossRock);
  albedo = mix(albedo, rockC, rockM);
  rough = mix(mix(0.95, 0.82, coverM), 0.8, rockM);
  nMixA = 1.0 - rockM * (1.0 - mossRock) * 0.85; nStr = mix(0.55, 0.95, rockM);
  // wet banks + drowned bed
  float wet = 1.0 - smoothstep(0.05, 1.3, above + (dB.r - 0.5) * 0.5);
  albedo *= mix(1.0, 0.5, wet); rough = mix(rough, 0.35, wet * 0.8);
  float under = smoothstep(0.1, -1.6, above);
  albedo = mix(albedo, albedo * uColLiquidA * 1.4, under * 0.7);
  // glowing algae veins at the waterline, and faint glow-moss in deep shade
  float shore = smoothstep(0.34, 0.04, abs(above - 0.06)) * smoothstep(0.3, 0.6, dC.r + dB.r * 0.4);
  float algae = (1.0 - smoothstep(0.0, 0.2, dB.b + (dA.b - 0.5) * 0.2)) * shore;
  float gp = 0.6 + 0.4 * sin(uTime * 0.9 + dC.r * 12.0 + P.x * 0.05);
  emis += uColGlow * algae * gp * 1.2;
  emis += uColGlow * smoothstep(0.8, 0.9, dB.g * 0.6 + dA.g * 0.5) * coverM * smoothstep(0.5, 0.25, cav) * 0.5 * gp * nearF;
#elif BIOME == 1
  // ───────────── GLACIER: snow, wind-scoured firn, blue ice, dark rock
  float iceM = max(smoothstep(0.05, 0.5, special), smoothstep(0.3, 0.52, slope + (dB.r - 0.5) * 0.2));
  float rockM = smoothstep(0.5, 0.66, slope + (dB.g - 0.5) * 0.35 + (dC.r - 0.5) * 0.3) * smoothstep(18.0, 60.0, P.y + dC.g * 30.0);
  float firn = smoothstep(0.52, 0.75, macro + (cav - 0.5) * 0.9 + (dB.r - 0.5) * 0.4);
  vec3 snowC = mix(uColCover, uColCoverAlt, smoothstep(0.3, 0.8, dB.r) * 0.6 + (1.0 - cav) * 0.5);
  vec3 firnC = mix(uColSoil, uColCoverAlt, dA.r * 0.6);
  float band = sin(P.y * 0.9 + dC.r * 9.0 + dB.r * 2.0) * 0.5 + 0.5;
  vec3 iceC = mix(uColAccent, uColLiquidA, smoothstep(0.2, 0.8, band * 0.6 + dB.r * 0.5)) * (0.55 + 0.6 * dA.r);
  iceC = mix(iceC, uColLiquidB * 1.6, smoothstep(0.0, 0.9, special) * 0.75);
  vec3 rockC = mix(uColRock, uColRockAlt, dB.r) * (0.6 + 0.7 * dA.a) * mix(0.55, 1.0, smoothstep(0.02, 0.3, dA.b));
  albedo = mix(snowC, firnC, firn * 0.8);
  albedo = mix(albedo, iceC, iceM);
  albedo = mix(albedo, rockC, rockM);
  rough = mix(mix(0.78, 0.6, firn), 0.2, iceM * (1.0 - rockM));
  rough = mix(rough, 0.85, rockM);
  nMixA = 1.0 - max(iceM, rockM) * 0.8; nStr = mix(0.28, 0.8, max(iceM, rockM));
  // blue subsurface glow in crevasses and shaded ice
  emis += uColAccent * iceM * (1.0 - rockM) * (0.05 + 0.22 * special) ;
  // sparkle
  float sp = hash12(floor(P.xz * 34.0) + floor(dot(normalize(cameraPosition - P), vec3(7.0, 3.0, 5.0)) * 9.0));
  emis += vec3(0.9, 0.97, 1.0) * step(0.9965, sp) * (1.0 - iceM) * (1.0 - rockM) * nearF * 1.4 * max(0.0, dot(Ng, uSunDir));
#elif BIOME == 2
  // ───────────── DUNES: rippled sand, banded sandstone
  float rockM = smoothstep(0.16, 0.36, slope + (dB.r - 0.5) * 0.18) * max(smoothstep(0.02, 0.3, special), smoothstep(0.5, 0.7, slope));
  rockM = max(rockM, special * smoothstep(0.62, 0.42, macro + (dB.g - 0.5) * 0.3) * 0.85);
  float bc = P.y * 0.42 + dC.r * 2.6 + dB.r * 0.5 + dD.g * 4.0;
  float b1 = smoothstep(0.35, 0.65, sin(bc * 2.1) * 0.5 + 0.5);
  float b2 = smoothstep(0.82, 0.95, sin(bc * 5.3 + 1.7) * 0.5 + 0.5);
  float b3 = smoothstep(0.7, 0.9, sin(bc * 0.83 + 0.4) * 0.5 + 0.5);
  vec3 rockC = mix(uColRock, uColRockAlt, b1);
  rockC = mix(rockC, uColAccent, b2 * 0.7);
  rockC = mix(rockC, uColRockAlt * vec3(1.05, 0.96, 0.9), b3 * 0.5);
  rockC *= mix(0.55, 1.0, smoothstep(0.02, 0.26, dA.b)) * (0.72 + 0.55 * dA.a);
  vec3 sandC = mix(uColCover, uColCoverAlt, smoothstep(0.3, 0.75, macro + (cav - 0.5) * 0.8));
  sandC = mix(sandC, uColSoil, smoothstep(0.62, 0.85, dC.g + (dB.g - 0.5) * 0.4) * 0.5);
  sandC *= 0.86 + 0.28 * dA.a;
  albedo = mix(sandC, rockC, rockM);
  rough = mix(0.88, 0.8, rockM);
  nMixA = 1.0 - rockM * 0.9; nStr = mix(0.18, 0.95, rockM);
  // wind ripples on sand
  vec2 wd = uWind.xy;
  float rip = dot(P.xz, wd) * 5.2 + dB.r * 7.0 + dC.r * 14.0;
  float ripH = sin(rip) * 0.5 + 0.5;
  float ripM = (1.0 - rockM) * nearF * smoothstep(0.3, 0.05, slope);
  Nw = normalize(Nw + vec3(wd.x, 0.0, wd.y) * cos(rip) * 0.22 * ripM);
  albedo *= 1.0 - ripM * 0.1 * ripH;
#elif BIOME == 3
  // ───────────── CALDERA: basalt, ash, glowing cracks near lava
  float heat = clamp((1.0 - smoothstep(0.0, 0.9, above + (dB.r - 0.5) * 1.2)) * smoothstep(0.36, 0.62, dC.r * 0.55 + dD.g * 0.45) + special + smoothstep(0.7, 0.86, dD.g * 0.6 + dC.g * 0.5) * 0.6, 0.0, 1.0);
  float ashM = smoothstep(0.5, 0.75, macro + (cav - 0.5) * 0.4 + (dB.g - 0.5) * 0.4 + Ng.y * 0.25 - 0.2) * (1.0 - heat) * smoothstep(0.3, 0.1, slope);
  vec3 rockC = mix(uColRock, uColRockAlt, smoothstep(0.35, 0.75, dB.r + (dA.r - 0.5) * 0.4));
  rockC = mix(rockC, uColAccent * 0.6, smoothstep(0.66, 0.82, dC.r * 0.6 + dD.r * 0.5) * 0.6);
  float plate = smoothstep(0.0, 0.2, dB.b);
  rockC *= mix(0.4, 1.0, plate) * (0.65 + 0.7 * dA.a) * mix(0.7, 1.0, smoothstep(0.02, 0.25, dA.b));
  vec3 ashC = mix(uColCover, uColSoil, dB.r) * (0.75 + 0.5 * dA.r);
  albedo = mix(rockC, ashC, ashM);
  rough = mix(mix(0.42, 0.75, dA.r), 0.95, ashM);
  nMixA = ashM; nStr = mix(1.0, 0.4, ashM);
  float crackW = 0.07 + heat * 0.22;
  float crack = (1.0 - smoothstep(0.0, crackW, dB.b)) * 0.9 + (1.0 - smoothstep(0.0, crackW * 0.8, dA.b)) * 0.5 * heat;
  float fl = 0.7 + 0.3 * sin(uTime * 1.3 + dC.r * 20.0 + P.x * 0.13);
  float glowI = crack * heat * heat * fl;
  emis += mix(vec3(0.9, 0.08, 0.0), vec3(1.0, 0.62, 0.16), smoothstep(0.3, 1.1, glowI)) * glowI * 3.6;
  // lava light spilling onto the banks
  float spill = exp(-max(above, 0.0) * 0.9) * smoothstep(-0.5, 0.3, above);
  emis += albedo * uColGlow * spill * 2.0 + uColGlow * spill * 0.05;
  albedo = mix(albedo, vec3(0.02, 0.008, 0.005), smoothstep(0.3, -0.6, above));
#else
  albedo = uColRock;
#endif

// baked cavity + deck occlusion
albedo *= mix(0.5, 1.14, smoothstep(0.08, 0.92, cav));
float deckAo = 1.0 - vTMask.y * 0.62;
albedo *= deckAo;
emis *= mix(1.0, 0.8, vTMask.y);
// far-field: calm the detail, lift a touch of aerial tint
albedo = mix(albedo, albedo * (0.8 + 0.4 * dD.r), 1.0 - nearF);

// detail normals at two scales
Nw = triNormal(P * 0.31, Nw, tw, nMixA, nStr * (0.35 + 0.65 * nearF));
Nw = triNormal(P * 0.067, Nw, tw, nMixA, nStr * 0.6);

${REACTIVE_SURFACE_GLSL}

diffuseColor.rgb = albedo;
float tRough = clamp(rough, 0.04, 1.0);
vec3 tNrmW = Nw;
vec3 tEmis = emis;
`;

export function createTerrainMaterial(shared: SharedUniforms, biome: BiomeId, trail: THREE.Vector4): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  mat.defines = { ...(mat.defines ?? {}), BIOME: BIOME_INDEX[biome] };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uTrail: { value: trail } });
    let v = shader.vertexShader;
    v = patchShader(v, '#include <common>', '#include <common>\nattribute vec4 aMask;\nvarying vec3 vTPos;\nvarying vec3 vTNrm;\nvarying vec4 vTMask;');
    v = patchShader(v, '#include <begin_vertex>', '#include <begin_vertex>\nvTPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTNrm = normalize(mat3(modelMatrix) * objectNormal);\nvTMask = aMask;');
    shader.vertexShader = v;
    let f = shader.fragmentShader;
    f = patchShader(f, '#include <common>', `#include <common>\nuniform vec4 uTrail;\n${FRAG_PARS}`);
    f = patchShader(f, '#include <map_fragment>', FRAG_LAYERS);
    f = patchShader(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;');
    f = patchShader(f, '#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNrmW, 0.0)).xyz);');
    f = patchShader(f, '#include <emissivemap_fragment>', 'totalEmissiveRadiance = tEmis;');
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `ev-terrain-${biome}`;
  return mat;
}

/** Trail tint (rgb multiplier) + rim depth per biome. */
export function trailParams(biome: BiomeId): THREE.Vector4 {
  switch (biome) {
    case 'glacier': return new THREE.Vector4(0.42, 0.55, 0.78, 2.0);
    case 'dunes': return new THREE.Vector4(0.52, 0.44, 0.38, 1.7);
    case 'caldera': return new THREE.Vector4(0.62, 0.6, 0.6, 1.0);
    case 'verdant': return new THREE.Vector4(0.6, 0.52, 0.42, 0.8);
    default: return new THREE.Vector4(0.8, 0.8, 0.8, 0.5);
  }
}
