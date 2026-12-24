/**
 * Vertex-stage GLSL injected into MeshPhysicalMaterial (see patch.ts).
 * Produces the triplanar projection frame (object- or world-space), the baked vertex masks,
 * per-instance seeds / FX attributes and the foliage wind displacement.
 */

/** Feature ids shared by vertex & fragment stages (`#define EVM_FEATURE n`). */
export const EVM_FEATURES = {
  none: 0, hazard: 1, screen: 2, glass: 3, crystal: 4, membrane: 5, lava: 6, ember: 7, bioglow: 8,
  ice: 9, snow: 10, lightstrip: 11, emissive: 12, chitin: 13, solar: 14, foliage: 15, heat: 16,
} as const;
export type FeatureName = keyof typeof EVM_FEATURES;

export const VERT_PARS = /* glsl */ `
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
uniform float evmTime;
#ifdef EVM_FX
  attribute vec4 aEvFx;
  attribute float aEvGlow;
  varying vec4 vEvmFx;
  varying float vEvmGlow;
#endif
#ifdef EVM_WIND
  uniform vec4 evmWind;        // xy = wind direction (world xz, unit), z = strength 0..1, w = turbulence
  #ifndef EVM_MIXED
  uniform vec4 evmWindParams;  // x = flex per metre of height, y = flutter amplitude (m)
  #endif
  uniform vec4 evmImpulse[4];  // x, z = world position, y = radius, w = signed amplitude (decays on CPU)
#endif
#ifdef EVM_MIXED
  attribute float aEvMat;      // row of the composite table (composite.ts)
  uniform highp sampler2D evmTable;
  flat varying int vEvmMat;
#endif
float evmHash11(float n) { return fract(sin(n * 127.1 + 1.7) * 43758.5453); }
`;

/** Inserted right after `#include <begin_vertex>` (so `transformed` and `objectNormal` exist). */
export const VERT_MAIN = /* glsl */ `
mat4 evmModel = modelMatrix;
#ifdef USE_INSTANCING
  evmModel = modelMatrix * instanceMatrix;
  #if defined( EVM_WORLD ) || defined( EVM_PLACED ) || ( defined( EVM_MIXED ) && ! defined( EVM_FX ) )
    // static scenery: seeded by place, because culled sets reorder their instances
    float evmIid = floor(dot(instanceMatrix[3].xyz, vec3(3.17, 1.31, 7.73)) * 4.0);
  #else
    float evmIid = float(gl_InstanceID);
  #endif
  vEvmSeed = evmHash11(evmIid + 1.0);
#else
  // continuous (no fract) so moving objects never pop; static objects get a stable phase
  vEvmSeed = dot(modelMatrix[3].xyz, vec3(0.1731, 0.2917, 0.2313));
#endif

#if defined( USE_COLOR_ALPHA )
  vEvmMask = color.rgb;                 // baked AO, edge wear, cavity dirt
#else
  vEvmMask = vec3(1.0, 0.0, 0.0);       // geometry without the baked COLOR_0 set
#endif
#ifdef USE_INSTANCING_COLOR
  vEvmInstColor = instanceColor.rgb;
#endif
#ifdef EVM_FX
  vEvmFx = aEvFx;
  vEvmGlow = aEvGlow;
#endif

#ifdef EVM_MIXED
  vEvmMat = int( aEvMat + 0.5 );
  vec4 evmRow = texelFetch( evmTable, ivec2( 14, vEvmMat ), 0 );
  vec4 evmWindParams = vec4( evmRow.xy, 0.0, 0.0 );
  // parts that turn about an axis of the model
  mat3 evmTurn = mat3( 1.0 );
  vec4 evmPivot = texelFetch( evmTable, ivec2( 16, vEvmMat ), 0 );
  if ( evmPivot.w != 0.0 ) {
    vec4 evmAxis = texelFetch( evmTable, ivec2( 17, vEvmMat ), 0 );
    float evmAng = evmAxis.w > 0.0 ? evmAxis.w * sin( evmTime * evmPivot.w / evmAxis.w ) : evmTime * evmPivot.w;
    float evmC = cos( evmAng ), evmS = sin( evmAng );
    vec3 evmK = evmAxis.xyz;
    evmTurn = mat3( evmC ) + ( 1.0 - evmC ) * outerProduct( evmK, evmK ) + evmS * mat3( 0.0, evmK.z, -evmK.y, -evmK.z, 0.0, evmK.x, evmK.y, -evmK.x, 0.0 );
    transformed = evmPivot.xyz + evmTurn * ( transformed - evmPivot.xyz );
  }
#endif

#ifdef EVM_WIND
{
  vec3 evmWp = (evmModel * vec4(position, 1.0)).xyz;
  float evmS2 = max(dot(evmModel[0].xyz, evmModel[0].xyz), 1e-6);
  float evmHt = max(position.y, 0.0);
  float evmFlex = evmHt * evmWindParams.x;
  float evmBend = evmFlex * (0.35 + 0.65 * evmFlex);
  float evmPh = dot(evmWp.xz, evmWind.xy) * 0.21 - evmTime * (1.0 + 1.4 * evmWind.z);
  float evmGust = sin(evmPh) * 0.6 + sin(evmPh * 2.31 + 1.7 + evmWp.x * 0.13) * 0.4;
  float evmLean = evmWind.z * (0.55 + 0.45 * evmGust) + evmWind.w * 0.15 * sin(evmPh * 5.3 + evmWp.z);
  vec3 evmDisp = vec3(evmWind.x, 0.0, evmWind.y) * evmLean * evmBend;
  float evmFl = sin(evmTime * (4.3 + 3.0 * evmWind.z) + evmWp.x * 2.9 + evmWp.z * 3.7 + evmWp.y * 4.1);
  evmFl *= evmWindParams.y * (0.25 + evmWind.z) * smoothstep(0.0, 1.0, evmHt);
  evmDisp += normalize(mat3(evmModel) * objectNormal) * evmFl;
  for (int i = 0; i < 4; i++) {
    vec2 evmD = evmWp.xz - evmImpulse[i].xz;
    float evmR2 = dot(evmD, evmD);
    float evmFall = exp(-evmR2 / max(evmImpulse[i].y * evmImpulse[i].y, 0.01));
    evmDisp.xz += evmD * inversesqrt(evmR2 + 0.01) * evmImpulse[i].w * evmFall * min(evmBend, 2.0);
  }
  evmDisp.y -= dot(evmDisp.xz, evmDisp.xz) * 0.3 / max(evmHt, 0.4);
  transformed += (vec4(evmDisp, 0.0) * evmModel).xyz / evmS2;
}
#endif

#ifdef EVM_WORLD
  vEvmPos = (evmModel * vec4(position, 1.0)).xyz;
  vEvmNrm = normalize(mat3(evmModel) * objectNormal);
#else
  #if defined( EVM_RIGID ) || defined( EVM_PLACED ) || defined( EVM_MIXED )
    // the pattern sticks to the object but keeps its size in metres, however much the instance is scaled
    vec3 evmSc = max(vec3(length(evmModel[0].xyz), length(evmModel[1].xyz), length(evmModel[2].xyz)), 1e-5);
    vEvmPos = position * evmSc;
    vEvmNrm = objectNormal / evmSc;
    mat3 evmNM = mat3(viewMatrix) * mat3(evmModel[0].xyz / evmSc.x, evmModel[1].xyz / evmSc.y, evmModel[2].xyz / evmSc.z);
    #ifdef USE_INSTANCING
      vEvmPos += (vec3(evmHash11(evmIid + 3.0), evmHash11(evmIid + 7.0), evmHash11(evmIid + 11.0)) - 0.5) * 9.0;
    #endif
    #ifdef EVM_MIXED
      if (mod(evmRow.z, 2.0) > 0.5) {
        vEvmPos = (evmModel * vec4(position, 1.0)).xyz;
        vEvmNrm = mat3(evmModel[0].xyz / evmSc.x, evmModel[1].xyz / evmSc.y, evmModel[2].xyz / evmSc.z) * vEvmNrm;
        evmNM = mat3(viewMatrix);
      } else evmNM = evmNM * evmTurn; // the pattern turns with the part
    #endif
  #else
  vEvmPos = position;
  vEvmNrm = objectNormal;
  mat3 evmNM = normalMatrix;
  #ifdef USE_INSTANCING
    mat3 evmIm = mat3(instanceMatrix);
    evmIm[0] /= dot(evmIm[0], evmIm[0]);
    evmIm[1] /= dot(evmIm[1], evmIm[1]);
    evmIm[2] /= dot(evmIm[2], evmIm[2]);
    evmNM = normalMatrix * evmIm;
    // decorrelate the projection per instance so 300 skitters do not share one scratch pattern
    vEvmPos += (vec3(evmHash11(evmIid + 3.0), evmHash11(evmIid + 7.0), evmHash11(evmIid + 11.0)) - 0.5) * 9.0;
  #endif
  #endif
  vEvmN2V = evmNM;
#endif
`;
