/**
 * Shadow-pass twin of a library material: keeps shadows in sync with vertex wind sway, dissolve and
 * cloak. Assign the result to `mesh.customDepthMaterial` (apply() and instancing.ts do it for you).
 */
import * as THREE from 'three';
import { VERT_MAIN, VERT_PARS } from './vertex';
import type { ShaderFlags, UniformMap } from './patch';

const PARS = /* glsl */ `
varying vec3 vEvmPos;
varying vec3 vEvmNrm;
#ifdef EVM_FX
  varying vec4 vEvmFx;
  uniform sampler2D evmGrunge;
  uniform vec4 evmScales;
  vec4 evmTri(sampler2D t, vec3 p, vec3 w) {
    return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
  }
#endif
`;
// same noise and threshold as the FX block in fragmentSurface.ts, so holes line up with their shadows
const MAIN = /* glsl */ `
#ifdef EVM_FX
  if (vEvmFx.y > 0.002) {
    vec3 evmW = pow(abs(normalize(vEvmNrm)), vec3(5.0));
    evmW = max(evmW / (evmW.x + evmW.y + evmW.z) - 0.012, 0.0);
    evmW /= (evmW.x + evmW.y + evmW.z);
    vec4 evmG = evmTri(evmGrunge, vEvmPos * evmScales.z, evmW);
    if (evmG.r * 0.55 + evmG.b * 0.45 < vEvmFx.y * 1.2 - 0.1) discard;
  }
  if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < vEvmFx.w * 0.85) discard;
#endif
`;

export function createShadowMaterial(flags: ShaderFlags, uniforms: UniformMap): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial();
  const defines: Record<string, string> = {};
  if (flags.world) defines.EVM_WORLD = '';
  if (flags.wind) defines.EVM_WIND = '';
  if (flags.fx) defines.EVM_FX = '';
  mat.defines = defines;
  mat.customProgramCacheKey = () => `evmShadow1|${flags.world ? 'w' : 'o'}${flags.wind ? 'v' : ''}${flags.fx ? 'x' : ''}`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifndef USE_DISPLACEMENTMAP\nvec3 objectNormal = normal;\n#endif\n${VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${MAIN}`);
  };
  return mat;
}
