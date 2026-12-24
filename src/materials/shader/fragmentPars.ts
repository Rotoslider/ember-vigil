/** Fragment-stage declarations + helpers injected after the last `*_pars_fragment` include (see patch.ts). */
export const FRAG_PARS = /* glsl */ `
varying vec3 vEvmPos;
varying vec3 vEvmNrm;
varying vec3 vEvmMask;
varying float vEvmSeed;
#ifndef EVM_WORLD
  varying mat3 vEvmN2V;
#endif
#ifdef USE_INSTANCING_COLOR
  varying vec3 vEvmInstColor;
#endif
#ifdef EVM_FX
  varying vec4 vEvmFx;
  varying float vEvmGlow;
  uniform vec3 evmTintPalette[8];
  uniform vec3 evmDissolveColor;
  uniform vec3 evmFlashColor;
#endif
uniform sampler2D evmTexA;     // albedo.rgb + height
uniform sampler2D evmTexB;     // normal.xy + roughness + cavity
uniform sampler2D evmGrunge;   // chips, scratches, grime, streaks
uniform sampler2D evmMicro;    // micro normal.xy + roughness
uniform float evmTime;
uniform float evmPower;
uniform vec3 evmTint2;
uniform vec4 evmPbr;        // x = cavity→metal mask, y = unused, z = roughness add, w = normal scale
uniform vec4 evmScales;     // main, micro, grunge, macro (repeats per metre)
uniform vec4 evmEdge;       // gain, noise gain, threshold, softness
uniform vec4 evmEdgeColor;  // rgb, metalness of the exposed layer
uniform vec4 evmEdgeB;      // roughness, multiply-mode (0 replace / 1 multiply), scratch amount, primer ring
uniform vec4 evmDirt;       // cavity gain, noise gain, dust on up-faces, streaks
uniform vec4 evmDirtColor;  // rgb, roughness
uniform vec4 evmVar;        // macro albedo var, macro roughness var, cavity→AO strength, micro normal strength
uniform vec4 evmAnim;       // speed, depth, sharpness, spatial frequency
uniform vec4 evmMisc;       // per-feature parameters
uniform vec4 evmSss;        // rgb = back-light colour, a = strength

float evmHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float evmIGN(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

vec4 evmTri(sampler2D t, vec3 p, vec3 w) {
  vec4 c = vec4(0.0);
  if (w.x > 0.0) c += texture2D(t, p.zy) * w.x;
  if (w.y > 0.0) c += texture2D(t, p.xz) * w.y;
  if (w.z > 0.0) c += texture2D(t, p.xy) * w.z;
  return c;
}
vec3 evmEnv(vec3 dirView, float rough) {
  #ifdef ENVMAP_TYPE_PMREM
    vec3 d = transformDirectionByInverseViewMatrix(dirView, viewMatrix);
    return textureLod(envMap, envMapRotation * d, roughnessToMip(rough)).rgb * envMapIntensity;
  #else
    return vec3(0.0);
  #endif
}
/** Smooth black-body-ish ramp for molten surfaces, t in 0..1. */
vec3 evmHeatRamp(float t) {
  vec3 c = mix(vec3(0.35, 0.01, 0.0), vec3(1.0, 0.22, 0.02), smoothstep(0.0, 0.45, t));
  c = mix(c, vec3(1.0, 0.62, 0.14), smoothstep(0.4, 0.75, t));
  return mix(c, vec3(1.0, 0.93, 0.72), smoothstep(0.75, 1.0, t));
}
`;

/** Replaces `#include <aomap_fragment>`: baked vertex AO × texture cavity, incl. specular occlusion. */
export const FRAG_AO = /* glsl */ `
reflectedLight.indirectDiffuse *= evmAO;
reflectedLight.indirectSpecular *= computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), evmAO, material.roughness);
reflectedLight.directDiffuse *= mix(1.0, evmAO, 0.35);
reflectedLight.directSpecular *= mix(1.0, evmAO, 0.55);
#ifdef USE_CLEARCOAT
  clearcoatSpecularIndirect *= computeSpecularOcclusion(saturate(dot(geometryClearcoatNormal, geometryViewDir)), evmAO, material.clearcoatRoughness);
#endif
#ifdef USE_SHEEN
  sheenSpecularIndirect *= evmAO;
#endif
`;

/** Inserted after `#include <lights_physical_fragment>`: per-pixel coat / thin-film control. */
export const FRAG_MATERIAL = /* glsl */ `
#ifdef USE_CLEARCOAT
  material.clearcoat *= evmCoat;
  material.clearcoatRoughness = min(1.0, material.clearcoatRoughness + (1.0 - evmCoat) * 0.4);
#endif
#ifdef USE_IRIDESCENCE
  material.iridescence *= evmCoat;
  material.iridescenceThickness = mix(iridescenceThicknessMinimum, iridescenceThicknessMaximum, clamp(evmFilm, 0.0, 1.0));
#endif
`;

/** Inserted after `#include <lights_fragment_end>`: back-light translucency and glints. */
export const FRAG_POSTLIGHT = /* glsl */ `
#if defined( EVM_BACKLIGHT ) && NUM_DIR_LIGHTS > 0
  for (int evmI = 0; evmI < NUM_DIR_LIGHTS; evmI++) {
    vec3 evmL = directionalLights[evmI].direction;
    float evmWrap = saturate((dot(-normal, evmL) + 0.55) / 1.55);
    float evmThru = pow(saturate(dot(geometryViewDir, -evmL)), 3.0);
    reflectedLight.directDiffuse += directionalLights[evmI].color * evmSss.rgb * (evmSss.a * evmThick * RECIPROCAL_PI) * (evmWrap * 0.5 + evmWrap * evmThru * 1.5);
  }
#endif
#if EVM_FEATURE == 10
  // snow glints: only where the surface is actually lit
  float evmLit = saturate(dot(reflectedLight.directDiffuse, vec3(0.3333)) * 3.0);
  reflectedLight.directSpecular += vec3(1.0, 0.98, 0.95) * evmSparkle * evmLit * evmMisc.x;
#endif
`;
