/**
 * The surface evaluation, inserted after `#include <normal_fragment_maps>` (see patch.ts).
 * At that point three has declared diffuseColor, roughnessFactor, metalnessFactor, normal,
 * totalEmissiveRadiance; we overwrite them and let the stock physical lighting, shadows, fog and
 * tone mapping run unchanged.
 *
 * Stages: triplanar frame → macro variation → base PBR sample (+anti-tile, +micro normal) →
 * feature pre-pass → edge wear / chips / rust → cavity grime / dust → feature post-pass
 * (emissives, glass, crystal, …) → per-instance FX → outputs.
 */
export const FRAG_SURFACE_A = /* glsl */ `
vec3 evmP = vEvmPos;
vec3 evmN = normalize(vEvmNrm);
#ifdef DOUBLE_SIDED
  evmN *= faceDirection;
#endif
vec3 evmW = pow(abs(evmN), vec3(5.0));
// projections that add next to nothing get weight 0 and are not sampled at all: on flat decks that is two out of three,
// and exactly the two seen edge-on, which cost the most (anisotropic filtering)
evmW = max(evmW / (evmW.x + evmW.y + evmW.z) - 0.012, 0.0);
evmW /= (evmW.x + evmW.y + evmW.z);
vec3 evmVm = vEvmMask;
vec3 evmViewDir = normalize(vViewPosition);
#ifdef EVM_WORLD
  mat3 evmToView = mat3(viewMatrix);
#else
  mat3 evmToView = vEvmN2V;
#endif
vec3 evmVdP = normalize(evmViewDir * evmToView);          // view direction in projection space

// ── macro variation (two incommensurate low-frequency taps: never visibly repeats)
vec2 evmMuv = (evmP.xz + evmP.y * vec2(0.37, 0.61)) * evmScales.w;
vec4 evmM1 = texture2D(evmGrunge, evmMuv);
vec4 evmM2 = texture2D(evmGrunge, evmMuv.yx * 0.43 + vec2(0.31, 0.67));
float evmMacro = evmM1.b * 0.55 + evmM2.r * 0.45;
float evmMacro2 = evmM1.r * 0.5 + evmM2.b * 0.5;

// ── base PBR sample (triplanar, whiteout normal blend)
vec3 evmPm = evmP * evmScales.x;
#if EVM_FEATURE == 6
  evmPm += vec3(evmTime * 0.004, 0.0, evmTime * 0.003);    // lava crust creeps
#endif
vec3 evmPd = evmP * evmScales.y;
vec4 evmAx = vec4(0.0), evmAy = vec4(0.0), evmAz = vec4(0.0), evmBx = vec4(0.0), evmBy = vec4(0.0), evmBz = vec4(0.0);
vec4 evmDx = vec4(0.0), evmDy = vec4(0.0), evmDz = vec4(0.0);
if (evmW.x > 0.0) { evmAx = texture2D(evmTexA, evmPm.zy); evmBx = texture2D(evmTexB, evmPm.zy); evmDx = texture2D(evmMicro, evmPd.zy); }
if (evmW.y > 0.0) { evmAy = texture2D(evmTexA, evmPm.xz); evmBy = texture2D(evmTexB, evmPm.xz); evmDy = texture2D(evmMicro, evmPd.xz); }
if (evmW.z > 0.0) { evmAz = texture2D(evmTexA, evmPm.xy); evmBz = texture2D(evmTexB, evmPm.xy); evmDz = texture2D(evmMicro, evmPd.xy); }
#ifdef EVM_ANTITILE
{
  vec3 evmPm2 = evmP * evmScales.x * 0.37 + vec3(0.37, 0.11, 0.73);
  float evmK = smoothstep(0.38, 0.62, evmMacro2) * 0.6;
  if (evmK > 0.0) {
    if (evmW.x > 0.0) { evmAx = mix(evmAx, texture2D(evmTexA, evmPm2.zy), evmK); evmBx = mix(evmBx, texture2D(evmTexB, evmPm2.zy), evmK); }
    if (evmW.y > 0.0) { evmAy = mix(evmAy, texture2D(evmTexA, evmPm2.xz), evmK); evmBy = mix(evmBy, texture2D(evmTexB, evmPm2.xz), evmK); }
    if (evmW.z > 0.0) { evmAz = mix(evmAz, texture2D(evmTexA, evmPm2.xy), evmK); evmBz = mix(evmBz, texture2D(evmTexB, evmPm2.xy), evmK); }
  }
}
#endif
vec4 evmA = evmAx * evmW.x + evmAy * evmW.y + evmAz * evmW.z;
vec4 evmB = evmBx * evmW.x + evmBy * evmW.y + evmBz * evmW.z;
vec4 evmD = evmDx * evmW.x + evmDy * evmW.y + evmDz * evmW.z;
vec2 evmTx = (evmBx.xy * 2.0 - 1.0) * evmPbr.w + (evmDx.xy * 2.0 - 1.0) * evmVar.w;
vec2 evmTy = (evmBy.xy * 2.0 - 1.0) * evmPbr.w + (evmDy.xy * 2.0 - 1.0) * evmVar.w;
vec2 evmTz = (evmBz.xy * 2.0 - 1.0) * evmPbr.w + (evmDz.xy * 2.0 - 1.0) * evmVar.w;
vec4 evmG = evmTri(evmGrunge, evmP * evmScales.z, evmW);

vec3 evmAlbedo = evmA.rgb * diffuse;
float evmH = evmA.a;
float evmRough = clamp(evmB.z * roughness + evmPbr.z + (evmD.z - 0.5) * evmVar.w * 0.5, 0.03, 1.0);
float evmMetal = metalness * mix(1.0, evmB.w, evmPbr.x);
float evmCav = evmB.w;
float evmAlpha = 1.0;
vec3 evmEmis = vec3(0.0);
float evmCoat = 1.0;
float evmFilm = 0.5;
float evmThick = 1.0;
float evmSparkle = 0.0;
float evmNrmFlat = 0.0;

#ifdef USE_INSTANCING_COLOR
  evmAlbedo *= vEvmInstColor;
#endif
evmAlbedo *= 1.0 + (evmMacro - 0.5) * evmVar.x;
evmRough = clamp(evmRough + (evmMacro2 - 0.5) * evmVar.y, 0.03, 1.0);
#ifdef EVM_CELLVAR
{
  // each 4 m deck plate aged a little differently
  vec2 evmCell = floor(evmP.xz * 0.25);
  float evmCr = evmHash12(evmCell + 17.0), evmCr2 = evmHash12(evmCell + 71.0);
  evmAlbedo *= 0.92 + 0.16 * evmCr;
  evmRough = clamp(evmRough + (evmCr2 - 0.5) * 0.18, 0.03, 1.0);
}
#endif

// ── feature pre-pass (changes the base coat before wear)
#if EVM_FEATURE == 1
{
  // hazard chevrons, anti-aliased
  float evmSt = dot(evmP, vec3(0.7071, 0.7071, 0.31)) * evmMisc.x;
  float evmFw = fwidth(evmSt) * 0.75;
  float evmTri2 = abs(fract(evmSt) - 0.5);
  float evmStripe = smoothstep(0.25 - evmFw, 0.25 + evmFw, evmTri2);
  evmAlbedo = evmA.rgb * mix(diffuse, evmTint2, evmStripe) * (1.0 + (evmMacro - 0.5) * evmVar.x);
}
#elif EVM_FEATURE == 13
  evmFilm = clamp(evmH * 0.55 + evmG.b * 0.45 + (evmMacro - 0.5) * 0.5, 0.0, 1.0);
#elif EVM_FEATURE == 14
  evmFilm = 0.3 + 0.4 * evmMacro;
#elif EVM_FEATURE == 15
  evmAlbedo = mix(evmAlbedo, evmA.rgb * evmTint2, smoothstep(0.35, 0.7, evmMacro) * 0.6);
#elif EVM_FEATURE == 16
{
  // oxide film shifts hue with viewing angle
  float evmNv0 = saturate(dot(normal, evmViewDir));
  evmAlbedo = mix(evmAlbedo, evmAlbedo.gbr * vec3(1.0, 0.9, 1.25), (1.0 - evmNv0) * 0.35);
}
#endif

// ── edge wear: coat chips / polish on exposed edges, scratches, primer halo, rust
// chips appear where the noise beats (1 − edge·gain): even a fully exposed edge keeps flecks of paint
float evmChipField = evmG.r * evmEdge.y + (evmVm.g * evmEdge.x - 1.0) + (evmMacro - 0.5) * 0.22 + (evmH - 0.5) * 0.1;
float evmChip = smoothstep(evmEdge.z, evmEdge.z + evmEdge.w, evmChipField);
float evmScr = smoothstep(0.3, 0.75, evmG.g) * evmEdgeB.z * (0.35 + 1.3 * evmMacro2 + evmVm.g);
float evmBare = clamp(max(evmChip, evmScr), 0.0, 1.0);
float evmPrimer = smoothstep(evmEdge.z - 0.09, evmEdge.z, evmChipField) * (1.0 - evmChip) * evmEdgeB.w;
evmAlbedo = mix(evmAlbedo, evmAlbedo * 0.5 + vec3(0.015), evmPrimer);
vec3 evmBareCol = mix(evmEdgeColor.rgb * (0.7 + 0.6 * evmG.b), evmAlbedo * evmEdgeColor.rgb, evmEdgeB.y);
evmAlbedo = mix(evmAlbedo, evmBareCol, evmBare);
evmMetal = mix(evmMetal, evmEdgeColor.a, evmBare);
evmRough = mix(evmRough, clamp(evmEdgeB.x + (evmG.b - 0.5) * 0.25, 0.05, 1.0), evmBare);
evmCoat *= 1.0 - evmBare;
evmNrmFlat = evmBare * 0.5;
float evmRust = evmBare * evmEdgeColor.a * smoothstep(0.52, 0.8, evmG.b * 0.7 + evmVm.b * 0.6 + evmMacro * 0.25) * evmDirt.x;
evmAlbedo = mix(evmAlbedo, vec3(0.20, 0.075, 0.03) * (0.6 + 0.9 * evmG.r), evmRust * 0.8);
evmMetal *= 1.0 - evmRust * 0.9;
evmRough = mix(evmRough, 0.86, evmRust);

// ── cavity grime, run-off streaks, dust on up-facing surfaces
float evmDirtField = evmVm.b * evmDirt.x * (0.55 + 0.9 * evmMacro) + (evmG.b - 0.5) * evmDirt.y + (evmMacro2 - 0.5) * evmDirt.y * 0.8
  + evmG.a * evmDirt.w * (1.0 - abs(evmN.y)) + (1.0 - evmCav) * 0.25 * evmDirt.x;
float evmDirtM = smoothstep(0.28, 0.85, evmDirtField);
float evmDust = smoothstep(0.35, 0.95, evmN.y) * evmDirt.z * (0.35 + evmG.b);
evmAlbedo = mix(evmAlbedo, evmDirtColor.rgb * (0.55 + 0.9 * evmG.r), evmDirtM * 0.88);
evmRough = mix(evmRough, evmDirtColor.a, evmDirtM);
evmMetal *= 1.0 - evmDirtM * 0.85;
evmCoat *= 1.0 - evmDirtM * 0.7;
evmAlbedo = mix(evmAlbedo, vec3(0.42, 0.38, 0.33), evmDust * 0.5);
evmRough = mix(evmRough, 0.92, evmDust * 0.6);
evmMetal *= 1.0 - evmDust * 0.5;

// ── perturbed normal (projection space → view space)
evmTx *= 1.0 - evmNrmFlat; evmTy *= 1.0 - evmNrmFlat; evmTz *= 1.0 - evmNrmFlat;
vec3 evmNp = normalize(
  vec3(evmN.x, evmTx.y + evmN.y, evmTx.x + evmN.z) * evmW.x +
  vec3(evmTy.x + evmN.x, evmN.y, evmTy.y + evmN.z) * evmW.y +
  vec3(evmTz.x + evmN.x, evmTz.y + evmN.y, evmN.z) * evmW.z);
vec3 evmNv = normalize(evmToView * evmNp);
{
  // coat thickness: a small lip where paint breaks to bare metal (screen-space bump of the chip mask)
  float evmLipH = (1.0 - evmChip) * evmEdgeB.w * 0.0022;
  vec3 evmSx = dFdx(-vViewPosition), evmSy = dFdy(-vViewPosition);
  vec3 evmR1 = cross(evmSy, evmNv), evmR2 = cross(evmNv, evmSx);
  float evmDet = dot(evmSx, evmR1);
  vec3 evmGrad = sign(evmDet) * (dFdx(evmLipH) * evmR1 + dFdy(evmLipH) * evmR2);
  evmNv = normalize(abs(evmDet) * evmNv - evmGrad);
}
float evmNdV = saturate(dot(evmNv, evmViewDir));
float evmAO = clamp(evmVm.r * mix(1.0, evmCav, evmVar.z), 0.0, 1.0);
`;

export const FRAG_SURFACE_B = /* glsl */ `
// ── feature post-pass
#if EVM_FEATURE == 2
{
  // display: scanlines, glyph blocks, refresh bar — all in the dominant projection plane
  vec2 evmSuv = evmW.x > evmW.y && evmW.x > evmW.z ? evmP.zy : (evmW.y > evmW.z ? evmP.xz : evmP.xy);
  float evmLn = evmSuv.y * evmMisc.x;
  float evmScanAmt = 1.0 - smoothstep(0.15, 0.5, fwidth(evmLn));
  float evmScan = mix(1.0, 0.62 + 0.38 * sin(evmLn * 6.2832), evmScanAmt);
  vec2 evmGc = evmSuv * vec2(evmMisc.y, evmMisc.y * 2.0);
  vec2 evmCellI = floor(evmGc);
  float evmRate = 0.6 + 2.4 * evmHash12(evmCellI.yy + 3.0);
  float evmOn = step(0.52, evmHash12(evmCellI + floor(evmTime * evmRate + evmHash12(evmCellI) * 7.0) * 13.0));
  vec2 evmGf = fract(evmGc);
  float evmGlyph = evmOn * step(evmGf.x, 0.78) * step(0.2, evmGf.y) * step(evmGf.y, 0.8);
  evmGlyph *= 1.0 - smoothstep(0.2, 0.6, fwidth(evmGc.y));
  float evmBar = fract(evmSuv.y * 0.9 - evmTime * 0.22);
  evmBar = smoothstep(0.0, 0.04, evmBar) * (1.0 - smoothstep(0.04, 0.3, evmBar));
  float evmFlick = 0.93 + 0.07 * sin(evmTime * 47.0 + vEvmSeed * 40.0);
  float evmPw = mix(0.2, 1.0, smoothstep(0.05, 0.6, evmPower));
  evmEmis += emissive * (0.14 + 0.55 * evmGlyph + 0.3 * evmBar) * evmScan * evmFlick * evmPw * (1.0 - evmDirtM * 0.7);
  evmAlbedo = mix(vec3(0.008, 0.012, 0.016), evmAlbedo, evmDirtM);
  evmRough = mix(0.1, evmRough, evmDirtM);
  evmMetal = 0.0;
}
#elif EVM_FEATURE == 3
{
  // glass: fresnel-driven opacity, absorption toward grazing angles, env seen through refraction
  float evmFr = pow(1.0 - evmNdV, 4.0);
  float evmF = 0.04 + 0.96 * evmFr;
  vec3 evmAbs = pow(diffuse, vec3(1.0 + 2.5 * (1.0 - evmNdV)));
  evmAlbedo = mix(evmAbs * 0.12, evmAlbedo, evmDirtM);
  evmRough = mix(clamp(evmRough * 0.25, 0.02, 1.0), evmRough, max(evmDirtM, evmBare));
  evmMetal = 0.0;
  evmEmis += evmEnv(refract(-evmViewDir, evmNv, 0.67), 0.08 + evmRough) * evmAbs * (1.0 - evmF) * evmMisc.y * (1.0 - evmDirtM);
  evmAlpha = max(mix(evmMisc.x, 1.0, evmF), max(evmDirtM, evmDust) * 0.9);
  evmFilm = 0.35 + 0.3 * evmMacro;
}
#elif EVM_FEATURE == 4
{
  // resonant crystal: luminous fracture cells seen in parallax below the surface, pulsing, rim glow,
  // environment refracted through the body
  float evmPulse = 0.5 + 0.5 * sin(evmTime * evmAnim.x + vEvmSeed * 6.2832 + dot(evmP, vec3(1.3, 2.1, 1.7)) * evmAnim.w);
  evmPulse = mix(1.0 - evmAnim.y, 1.0, evmPulse * evmPulse);
  vec3 evmRf = refract(-evmVdP, evmN, 0.66);
  vec4 evmIn1 = evmTri(evmTexA, (evmP + evmRf * evmMisc.x) * evmScales.x * 1.7 + 0.31, evmW);
  vec4 evmIn2 = evmTri(evmTexA, (evmP + evmRf * evmMisc.x * 3.0) * evmScales.x * 0.75 + 0.67, evmW);
  vec4 evmInB = evmTri(evmTexB, (evmP + evmRf * evmMisc.x * 1.6) * evmScales.x * 1.2 + 0.13, evmW);
  float evmCells = smoothstep(0.3, 0.75, evmIn1.a) * 0.6 + smoothstep(0.35, 0.8, evmIn2.a) * 0.8;
  float evmVeins = 1.0 - evmInB.w;
  float evmFr = pow(1.0 - evmNdV, 3.0);
  float evmCore = evmNdV * evmNdV;
  float evmGlowAmt = 0.05 + evmCells * (0.3 + 0.7 * evmCore) * evmMisc.y + evmVeins * 0.3 + evmFr * evmMisc.z + evmCore * evmMisc.w;
  evmEmis += emissive * evmGlowAmt * evmPulse;
  evmAlbedo = diffuse * (0.25 + 0.5 * evmA.rgb) * (0.5 + 0.5 * evmIn2.a);
  evmEmis += evmEnv(refract(-evmViewDir, evmNv, 0.66), 0.12) * diffuse * 1.4 * (1.0 - evmFr);
  evmMetal = 0.0;
}
#elif EVM_FEATURE == 5
{
  // membrane: thin veined tissue; opacity rises on veins and at grazing angles
  float evmVein = 1.0 - smoothstep(0.25, 0.6, dot(evmA.rgb, vec3(0.3333)));
  float evmFr = pow(1.0 - evmNdV, 2.5);
  float evmPulse = 0.5 + 0.5 * sin(evmTime * evmAnim.x + vEvmSeed * 6.2832 + evmP.y * evmAnim.w);
  evmAlpha = clamp(evmMisc.x + evmVein * 0.45 + evmFr * 0.5 + (1.0 - evmCav) * 0.2, 0.0, 1.0);
  evmThick = 1.0 - evmVein * 0.6;
  evmEmis += emissive * evmVein * mix(1.0 - evmAnim.y, 1.0, evmPulse);
}
#elif EVM_FEATURE == 6
{
  // lava: molten light in the crust cracks, second drifting layer underneath, slow churn
  vec4 evmL2 = evmTri(evmTexB, (evmP + vec3(evmTime * 0.02, 0.0, -evmTime * 0.014)) * evmScales.x * 0.57 + 0.37, evmW);
  float evmHeat = 1.0 - evmCav;
  float evmChurn = 0.62 + 0.38 * sin(evmTime * 0.9 + evmG.b * 14.0 + vEvmSeed * 6.0);
  float evmT = clamp(evmHeat * (0.7 + 0.55 * evmChurn) + (1.0 - evmL2.w) * 0.3 * evmG.r, 0.0, 1.0);
  evmEmis += evmHeatRamp(evmT) * evmT * evmT * emissive;
  evmRough = mix(evmRough, 0.35, evmT);
}
#elif EVM_FEATURE == 7
{
  // ember core: convecting plasma — counter-drifting noise fields form bright granules and darker
  // lanes; white-hot filaments; limb glow
  vec3 evmD1 = vec3(evmTime * 0.11, evmTime * 0.07, -evmTime * 0.09);
  vec4 evmN1 = evmTri(evmGrunge, (evmP + evmD1) * evmScales.z, evmW);
  vec4 evmN2 = evmTri(evmGrunge, (evmP - evmD1.zxy * 1.3) * evmScales.z * 1.9 + 0.43, evmW);
  vec4 evmN3 = evmTri(evmTexB, (evmP + evmD1.yzx * 0.6) * evmScales.x, evmW);
  float evmPlasma = smoothstep(0.18, 0.62, evmN1.b * evmN2.r * 1.7 + evmN1.r * evmN2.b * 0.9);
  float evmFil = pow(1.0 - evmN3.w, 2.0);
  float evmFr = pow(1.0 - evmNdV, 2.5);
  float evmHeat = clamp(evmPlasma * 0.8 + evmFil * 0.5 + evmFr * 0.25, 0.0, 1.0);
  float evmFlick = 0.92 + 0.08 * sin(evmTime * 9.0 + vEvmSeed * 20.0) * sin(evmTime * 13.7);
  float evmLum = dot(emissive, vec3(0.3333));
  vec3 evmHue = mix(vec3(1.0), emissive / max(evmLum, 1e-4), 0.35);
  evmEmis += evmHeatRamp(0.25 + 0.75 * evmHeat) * evmHue * evmLum * mix(0.12, 1.0, evmHeat * evmHeat) * evmFlick;
  evmAlbedo = vec3(0.02);
  evmRough = 0.6;
  evmMetal = 0.0;
}
#elif EVM_FEATURE == 8
{
  // bioluminescence: cell centres glow, slow travelling breath
  float evmWave = 0.5 + 0.5 * sin(evmTime * evmAnim.x + dot(evmP, vec3(0.9, 1.3, 0.7)) * evmAnim.w + vEvmSeed * 6.2832);
  float evmSpot = evmH * evmH;
  evmEmis += emissive * (0.12 + 0.88 * evmSpot) * mix(1.0 - evmAnim.y, 1.0, evmWave) * (0.5 + 0.5 * evmAO);
}
#elif EVM_FEATURE == 9
{
  // ice: fracture planes at two depths (parallax), deep-blue body, frosty rim
  vec3 evmRf = refract(-evmVdP, evmN, 0.75);
  vec4 evmI1 = evmTri(evmTexB, (evmP + evmRf * evmMisc.x) * evmScales.x * 1.3 + 0.21, evmW);
  vec4 evmI2 = evmTri(evmTexB, (evmP + evmRf * evmMisc.x * 2.8) * evmScales.x * 0.8 + 0.57, evmW);
  float evmC1 = 1.0 - evmI1.w, evmC2 = 1.0 - evmI2.w;
  float evmFrost = smoothstep(0.25, 0.6, evmB.z);
  float evmFr = pow(1.0 - evmNdV, 2.0);
  vec3 evmBody = mix(evmTint2, evmAlbedo, clamp(0.08 + evmFrost * 0.6 + evmFr * 0.55 + (1.0 - evmCav) * 0.5, 0.0, 1.0));
  evmBody += vec3(0.6, 0.85, 1.0) * (evmC1 * 0.3 + evmC2 * 0.16) * (1.0 - evmFrost);
  evmAlbedo = mix(evmBody, evmAlbedo, evmDirtM);
  evmEmis += evmEnv(refract(-evmViewDir, evmNv, 0.75), 0.25) * evmTint2 * 1.6 * (1.0 - evmFr) * (1.0 - evmFrost) * evmMisc.y;
  evmThick = 0.6 + 0.4 * evmFrost;
}
#elif EVM_FEATURE == 10
{
  // snow: per-crystal glints that flash as the view moves
  float evmSeedS = 1.0 - evmCav;
  float evmPhase = fract(evmSeedS * 41.0 + dot(evmVdP, vec3(7.0, 5.0, 3.0)) * 2.5 + dot(evmP, vec3(0.37, 0.53, 0.29)));
  evmSparkle = step(0.3, evmSeedS) * smoothstep(0.86, 1.0, 1.0 - abs(evmPhase * 2.0 - 1.0)) * 8.0;
  evmSparkle *= 1.0 - smoothstep(0.02, 0.2, fwidth(evmPm.x) + fwidth(evmPm.z) + fwidth(evmPm.y));
  evmAlbedo = mix(evmAlbedo, evmAlbedo * vec3(0.86, 0.93, 1.0), (1.0 - evmAO) * 0.6 + (1.0 - evmH) * 0.25);
}
#elif EVM_FEATURE == 11
{
  // base light strips: driven by the Hearth's power level — dim, flicker, fall back to emergency red
  float evmPw = clamp(evmPower, 0.0, 1.0);
  #ifdef EVM_WORLD
    float evmSd = vEvmSeed + evmHash12(floor(evmP.xz * 0.25));
  #else
    float evmSd = vEvmSeed;
  #endif
  float evmRate = mix(17.0, 5.0, evmPw);
  float evmRnd = evmHash12(vec2(floor(evmTime * evmRate), floor(evmSd * 251.0)));
  float evmDrop = mix(step(0.42, evmRnd) * (0.55 + 0.45 * evmRnd), 1.0, smoothstep(0.3, 0.72, evmPw));
  float evmBuzz = 1.0 - (1.0 - smoothstep(0.55, 0.95, evmPw)) * 0.12 * (0.5 + 0.5 * sin(evmTime * 61.0 + evmSd * 50.0));
  float evmLevel = mix(0.06, 1.0, smoothstep(0.0, 0.85, evmPw));
  vec3 evmCol = mix(evmTint2, emissive, smoothstep(0.18, 0.5, evmPw));
  float evmFlow = 0.86 + 0.14 * sin(dot(evmP, vec3(1.0, 0.0, 1.0)) * 1.4 - evmTime * 2.4);
  evmEmis += evmCol * evmLevel * evmDrop * evmBuzz * evmFlow * (0.75 + 0.25 * evmNdV);
  evmAlbedo = mix(vec3(0.05), evmAlbedo, evmDirtM);   // smoked diffuser: reads as dead when unpowered
  evmMetal = 0.0;
}
#elif EVM_FEATURE == 12
{
  // generic emitter (signature glow, warning lights, eyes): hot centre, optional pulse / blink
  float evmPulse = 0.5 + 0.5 * sin(evmTime * evmAnim.x + vEvmSeed * 6.2832 + dot(evmP, vec3(1.0)) * evmAnim.w);
  evmPulse = mix(evmPulse, smoothstep(0.5 - 0.5 / max(evmAnim.z, 1.0), 0.5 + 0.5 / max(evmAnim.z, 1.0), evmPulse), step(1.5, evmAnim.z));
  float evmHot = 0.6 + 0.4 * pow(evmNdV, 1.5);
  evmEmis += emissive * mix(1.0 - evmAnim.y, 1.0, evmPulse) * evmHot * (0.4 + 0.6 * evmVm.r) * (1.0 - evmDirtM * 0.8);
  evmAlbedo = mix(clamp(emissive, 0.0, 1.0) * 0.08 + 0.02, evmAlbedo, evmDirtM);
  evmMetal = 0.0;
}
#elif EVM_FEATURE == 13
{
  // chitin: view-dependent thin-film hue in the base colour (on top of physical iridescence)
  vec3 evmFilmC = 0.5 + 0.5 * cos(6.2832 * (evmNdV * evmMisc.x + evmFilm * 0.8 + vec3(0.0, 0.33, 0.67)));
  float evmSheen = pow(1.0 - evmNdV, 1.5) * evmMisc.y * evmCoat;
  evmAlbedo = mix(evmAlbedo, evmAlbedo * (0.4 + 1.6 * evmFilmC) + evmFilmC * 0.03, evmSheen);
#ifdef EVM_FX
  // the overview: a pale rim cuts units a few pixels tall out of the dark deck; gone up close, where the film does the work
  evmEmis += vec3(0.62, 0.40, 0.78) * pow(1.0 - evmNdV, 1.6) * evmCav * 0.9 * smoothstep(38.0, 105.0, length(vViewPosition));
#endif
}
#elif EVM_FEATURE == 14
{
  // photovoltaic glass: blue-violet anti-reflective sheen at grazing angles
  evmAlbedo += vec3(0.008, 0.03, 0.16) * pow(1.0 - evmNdV, 2.0) * evmCoat;
}
#elif EVM_FEATURE == 15
  evmThick = 0.55 + 0.45 * evmCav;
#endif

// ── per-instance / per-object FX (flash, dissolve, status tint, cloak, glow gain)
#ifdef EVM_FX
{
  evmEmis *= vEvmGlow;
  float evmDis = vEvmFx.y;
  if (evmDis > 0.002) {
    float evmDn = evmG.r * 0.55 + evmG.b * 0.45;
    float evmTh = evmDis * 1.2 - 0.1;
    if (evmDn < evmTh) discard;
    float evmEdgeG = 1.0 - smoothstep(evmTh, evmTh + 0.07, evmDn);
    evmEmis += evmDissolveColor * evmEdgeG * evmEdgeG * 9.0;
    evmAlbedo = mix(evmAlbedo, vec3(0.01), smoothstep(evmTh + 0.16, evmTh, evmDn));
  }
  float evmTi = floor(vEvmFx.z);
  float evmTa = fract(vEvmFx.z) * 1.0101;
  vec3 evmTc = evmTintPalette[int(clamp(evmTi, 0.0, 7.0))];
  evmAlbedo = mix(evmAlbedo, evmAlbedo * (0.3 + evmTc * 1.6) + evmTc * 0.04, evmTa * 0.75);
  evmEmis += evmTc * evmTa * (0.12 + 0.9 * pow(1.0 - evmNdV, 2.0));
  evmAlbedo = mix(evmAlbedo, vec3(1.0), vEvmFx.x * 0.5);
  evmEmis += evmFlashColor * vEvmFx.x * 3.0;
  float evmCl = vEvmFx.w;
  if (evmCl > 0.002) {
    float evmFrC = pow(1.0 - evmNdV, 2.0);
    float evmShim = 0.5 + 0.5 * sin(dot(evmP, vec3(9.0, 13.0, 7.0)) + evmTime * 3.0 + evmG.b * 12.0);
    float evmKeep = mix(1.0, evmFrC * 0.6 * (0.35 + 0.65 * evmShim) + 0.02, evmCl);
    if (evmIGN(gl_FragCoord.xy + fract(evmTime * 7.31) * 64.0) > evmKeep) discard;
    evmEmis = evmEmis * (1.0 - evmCl) + vec3(0.45, 0.8, 1.0) * evmCl * (evmFrC * 1.4 + evmShim * 0.25);
    evmAlbedo *= 1.0 - evmCl * 0.85;
  }
}
#endif

// ── outputs to the stock physical pipeline
diffuseColor = vec4(evmAlbedo, opacity * evmAlpha);
roughnessFactor = clamp(evmRough, 0.03, 1.0);
metalnessFactor = clamp(evmMetal, 0.0, 1.0);
normal = evmNv;
totalEmissiveRadiance = evmEmis;
`;
