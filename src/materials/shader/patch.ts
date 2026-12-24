/**
 * Splices the Ember Vigil surface shader into a stock MeshPhysicalMaterial via onBeforeCompile.
 * Lighting, shadows, fog, tone mapping, env maps, clearcoat/iridescence/sheen all stay three's own.
 */
import * as THREE from 'three';
import { EVM_FEATURES, VERT_MAIN, VERT_PARS, type FeatureName } from './vertex';
import { FRAG_AO, FRAG_MATERIAL, FRAG_PARS, FRAG_POSTLIGHT } from './fragmentPars';
import { FRAG_SURFACE_A, FRAG_SURFACE_B } from './fragmentSurface';

export interface ShaderFlags {
  feature: FeatureName;
  world: boolean;
  antitile: boolean;
  cellvar: boolean;
  wind: boolean;
  backlight: boolean;
  fx: boolean;
  /** Sticks to the object like object space, but keeps the pattern's size in metres (scaled, tumbling rocks). */
  rigid?: boolean;
  /** One of many materials per draw, chosen per vertex (composite.ts); `feature`, `antitile`, `cellvar` come from the table. */
  composite?: 'hard' | 'flora';
}

export type UniformMap = Record<string, THREE.IUniform>;

function replaceOnce(src: string, token: string, replacement: string, label: string): string {
  if (!src.includes(token)) {
    console.error(`[materials] shader patch: token ${token} not found (${label}) — three.js chunk layout changed?`);
    return src;
  }
  return src.replace(token, replacement);
}

export function flagsKey(f: ShaderFlags): string {
  return `evm1|${f.feature}|${f.world ? 'w' : 'o'}${f.antitile ? 'a' : ''}${f.cellvar ? 'c' : ''}${f.wind ? 'v' : ''}${f.backlight ? 'b' : ''}${f.fx ? 'x' : ''}${f.rigid ? 'r' : ''}${f.composite ? `m${f.composite}` : ''}`;
}

// ───────────────────────────────────────────────────────────── composite variant (see composite.ts)

/** Material numbers that live in the table instead of uniforms, in column order from 3 on. */
const TABLE_VEC4 = ['evmPbr', 'evmScales', 'evmEdge', 'evmEdgeColor', 'evmEdgeB', 'evmDirt', 'evmDirtColor', 'evmVar', 'evmAnim', 'evmMisc', 'evmSss'];
const FAMILY_FEATURES = {
  hard: ['hazard', 'heat', 'screen', 'lightstrip', 'emissive'], flora: ['foliage', 'bioglow'],
} as const satisfies Record<string, readonly FeatureName[]>;

function compositePars(): string {
  let s = FRAG_PARS.replace(/uniform sampler2D evmTex[AB];.*\n/g, '').replace(/uniform vec3 evmTint2;.*\n/, '');
  for (const n of TABLE_VEC4) s = s.replace(new RegExp(`uniform vec4 ${n};.*\\n`), '');
  return `${s}
uniform highp sampler2D evmTable;
uniform sampler2DArray evmArrA;
uniform sampler2DArray evmArrB;
flat varying int vEvmMat;
`;
}

/** `#if EVM_FEATURE == a … #elif … #endif` chains become `if (evcFeature == a) { … }` for the features in `keep`. */
function runtimeFeatures(src: string, keep: readonly number[]): string {
  const out: string[] = [];
  let inside = false, depth = 0, live = false;
  for (const line of src.split('\n')) {
    const m = /^#(if|elif) EVM_FEATURE == (\d+)/.exec(line);
    if (m && (m[1] === 'if' || (inside && depth === 0))) {
      if (live) out.push('}');
      inside = true; depth = 0; live = keep.includes(Number(m[2]));
      if (live) out.push(`if (evcFeature == ${m[2]}) {`);
      continue;
    }
    if (!inside) { out.push(line); continue; }
    if (/^\s*#if/.test(line)) depth++;
    else if (/^\s*#endif/.test(line)) {
      if (depth === 0) { if (live) out.push('}'); inside = live = false; continue; }
      depth--;
    }
    if (live) out.push(line);
  }
  return out.join('\n');
}

function compositeSurface(family: 'hard' | 'flora'): string {
  const row = (i: number): string => `texelFetch(evmTable, ivec2(${i}, vEvmMat), 0)`;
  const head = `
vec4 evcA = ${row(0)}, evcB = ${row(1)}, evcC = ${row(2)}, evcF = ${row(14)}, evcG = ${row(15)};
vec3 evcDiffuse = evcA.rgb, evcEmissive = evcB.rgb, evmTint2 = evcC.rgb;
float evcMetalness = evcA.a, evcRoughness = evcB.a, evcLayer = evcF.a;
int evcFeature = int(evcC.a + 0.5), evcFlags = int(evcF.z + 0.5);
#ifdef EVM_FX
  if (evcG.x > 0.5) evcRoughness /= 0.55; // this version has the clear coat the table makes up for (Composite.row)
#endif
${TABLE_VEC4.map((n, i) => `vec4 ${n} = ${row(3 + i)};`).join('\n')}
`;
  let s = `${FRAG_SURFACE_A}\n${FRAG_SURFACE_B}`;
  s = s.replace(/#ifdef EVM_ANTITILE\n\{([\s\S]*?)\n\}\n#endif/, 'if ((evcFlags & 4) != 0) {$1\n}');
  s = s.replace(/#ifdef EVM_CELLVAR\n\{([\s\S]*?)\n\}\n#endif/, 'if ((evcFlags & 2) != 0) {$1\n}');
  s = s.replace(/texture2D\(evmTex([AB]), ([\w.]+)\)/g, 'texture(evmArr$1, vec3($2, evcLayer))');
  s = s.replace(/\bdiffuse\b/g, 'evcDiffuse').replace(/\bemissive\b/g, 'evcEmissive').replace(/\bmetalness\b/g, 'evcMetalness').replace(/\broughness\b/g, 'evcRoughness');
  s = runtimeFeatures(s, FAMILY_FEATURES[family].map((f) => EVM_FEATURES[f]));
  if (s.includes('evmTexA') || s.includes('evmTexB')) console.error('[materials] composite shader still samples a single texture set');
  return `${head}${s}`;
}

const COMPOSITE_MATERIAL = /* glsl */ `
#ifdef USE_CLEARCOAT
  material.clearcoat = evcG.x * evmCoat;
  material.clearcoatRoughness = clamp(evcG.y + (1.0 - evmCoat) * 0.4, 0.05, 1.0);
#endif
`;

/** Install the patch. `uniforms` are merged into the program's uniforms (shared objects stay shared). */
export function patchMaterial(mat: THREE.MeshPhysicalMaterial, flags: ShaderFlags, uniforms: UniformMap): void {
  const defines: Record<string, string | number> = { ...(mat.defines ?? {}), EVM_FEATURE: EVM_FEATURES[flags.feature] };
  if (flags.world) defines.EVM_WORLD = '';
  if (flags.antitile) defines.EVM_ANTITILE = '';
  if (flags.cellvar && flags.world) defines.EVM_CELLVAR = '';
  if (flags.wind) defines.EVM_WIND = '';
  if (flags.backlight) defines.EVM_BACKLIGHT = '';
  if (flags.fx) defines.EVM_FX = '';
  if (flags.rigid) defines.EVM_RIGID = '';
  if (flags.composite) defines.EVM_MIXED = '';
  mat.defines = defines;
  // USE_COLOR_ALPHA is then defined by three exactly when the geometry carries a vec4 COLOR_0,
  // which is how the shader knows whether baked AO / wear / dirt masks exist for this mesh.
  mat.vertexColors = true;
  const key = flagsKey(flags);
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let vs = shader.vertexShader;
    vs = replaceOnce(vs, '#include <common>', `#include <common>\n${VERT_PARS}`, 'vs common');
    vs = replaceOnce(vs, '#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN}`, 'vs begin');
    shader.vertexShader = vs;
    let fs = shader.fragmentShader;
    // after the last *_pars include so env-map helpers (envMap, roughnessToMip…) are already declared
    fs = replaceOnce(fs, '#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${flags.composite ? compositePars() : FRAG_PARS}`, 'fs pars');
    fs = replaceOnce(fs, '#include <color_fragment>', '', 'fs color');
    fs = replaceOnce(fs, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${flags.composite ? compositeSurface(flags.composite) : `${FRAG_SURFACE_A}\n${FRAG_SURFACE_B}`}`, 'fs surface');
    fs = replaceOnce(fs, '#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${flags.composite ? COMPOSITE_MATERIAL : FRAG_MATERIAL}`, 'fs material');
    fs = replaceOnce(fs, '#include <lights_fragment_end>', `#include <lights_fragment_end>\n${FRAG_POSTLIGHT}`, 'fs postlight');
    fs = replaceOnce(fs, '#include <aomap_fragment>', FRAG_AO, 'fs ao');
    shader.fragmentShader = fs;
  };
}
