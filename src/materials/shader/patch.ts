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
  return `evm1|${f.feature}|${f.world ? 'w' : 'o'}${f.antitile ? 'a' : ''}${f.cellvar ? 'c' : ''}${f.wind ? 'v' : ''}${f.backlight ? 'b' : ''}${f.fx ? 'x' : ''}`;
}

/** Install the patch. `uniforms` are merged into the program's uniforms (shared objects stay shared). */
export function patchMaterial(mat: THREE.MeshPhysicalMaterial, flags: ShaderFlags, uniforms: UniformMap): void {
  const defines: Record<string, string | number> = { ...(mat.defines ?? {}), EVM_FEATURE: EVM_FEATURES[flags.feature] };
  if (flags.world) defines.EVM_WORLD = '';
  if (flags.antitile) defines.EVM_ANTITILE = '';
  if (flags.cellvar && flags.world) defines.EVM_CELLVAR = '';
  if (flags.wind) defines.EVM_WIND = '';
  if (flags.backlight) defines.EVM_BACKLIGHT = '';
  if (flags.fx) defines.EVM_FX = '';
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
    fs = replaceOnce(fs, '#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${FRAG_PARS}`, 'fs pars');
    fs = replaceOnce(fs, '#include <color_fragment>', '', 'fs color');
    fs = replaceOnce(fs, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_SURFACE_A}\n${FRAG_SURFACE_B}`, 'fs surface');
    fs = replaceOnce(fs, '#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${FRAG_MATERIAL}`, 'fs material');
    fs = replaceOnce(fs, '#include <lights_fragment_end>', `#include <lights_fragment_end>\n${FRAG_POSTLIGHT}`, 'fs postlight');
    fs = replaceOnce(fs, '#include <aomap_fragment>', FRAG_AO, 'fs ao');
    shader.fragmentShader = fs;
  };
}
