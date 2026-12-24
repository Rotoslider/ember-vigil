/**
 * Art direction of the eight sky presets and the time-of-day model.
 *
 * A `SkyLook` is a flat bag of numbers and linear-RGB triples, so two looks blend by plain lerp —
 * that is what makes weather fronts and nightfall smooth. `resolveAtmosphere()` turns a (blended)
 * look plus the scalar EnvSettings into the concrete frame state every renderer subsystem reads.
 */
import type { SkyPreset } from '../core/types';
import { clamp, clamp01, lerp, smoothstep } from '../core/util';

export type RGB = [number, number, number];

export interface SkyLookNums {
  /** Blend of the sun elevation towards `elevTarget` (presets that own their time of day). */
  elevLock: number;
  elevTarget: number;
  /** Brightness of the time-of-day gradient. */
  skyMul: number;
  /** 0–1 blend from the clear-sky gradient to flatZenith/flatHorizon (overcast, storm, ash). */
  flat: number;
  /** 1 = no atmosphere at all (orbit). */
  space: number;
  cloudCover: number;
  cloudDensity: number;
  cloudScale: number;
  cloudSpeed: number;
  cloudSoft: number;
  cirrus: number;
  stars: number;
  /** Stars regardless of daylight (space). */
  starsAlways: number;
  milkyWay: number;
  aurora: number;
  nebula: number;
  planet: number;
  ash: number;
  lightning: number;
  sunDisc: number;
  sunGlow: number;
  /** Key light intensity multiplier and IBL multiplier. */
  sunLight: number;
  ambient: number;
  /** Shadow penumbra growth (light size). */
  shadowSoft: number;
  fogMul: number;
  fogFalloff: number;
  /** 0 = use EnvSettings.fogColor only, 1 = sky horizon colour only. */
  fogSky: number;
  /** Volumetric shaft strength and how much the sky's haze band rises. */
  shafts: number;
  haze: number;
  cloudShadow: number;
  cloudShadowCover: number;
  exposure: number;
  nightBoost: number;
  bloom: number;
  saturation: number;
  contrast: number;
  temperature: number;
  tint: number;
  vignette: number;
}

export interface SkyLookCols {
  tintZenith: RGB;
  tintHorizon: RGB;
  flatZenith: RGB;
  flatHorizon: RGB;
  cloudLit: RGB;
  cloudShade: RGB;
  lightTint: RGB;
  fogTint: RGB;
  lift: RGB;
  gamma: RGB;
  gain: RGB;
}

export interface SkyLook {
  n: SkyLookNums;
  c: SkyLookCols;
}

const BASE_N: SkyLookNums = {
  elevLock: 0, elevTarget: 40, skyMul: 1, flat: 0, space: 0,
  cloudCover: 0.34, cloudDensity: 0.9, cloudScale: 1, cloudSpeed: 1, cloudSoft: 0.2, cirrus: 0.55,
  stars: 1, starsAlways: 0, milkyWay: 0.5, aurora: 0, nebula: 0, planet: 0, ash: 0, lightning: 0,
  sunDisc: 1, sunGlow: 1, sunLight: 1, ambient: 1, shadowSoft: 0.028,
  fogMul: 1, fogFalloff: 0.02, fogSky: 0.6, shafts: 0.3, haze: 1, cloudShadow: 0.35, cloudShadowCover: 0.6,
  exposure: 1, nightBoost: 1.1, bloom: 1, saturation: 1.06, contrast: 1.04, temperature: 0, tint: 0, vignette: 0.32,
};
const BASE_C: SkyLookCols = {
  tintZenith: [1, 1, 1], tintHorizon: [1, 1, 1],
  flatZenith: [0.4, 0.44, 0.5], flatHorizon: [0.6, 0.63, 0.66],
  cloudLit: [1, 1, 1], cloudShade: [0.42, 0.47, 0.56],
  lightTint: [1, 1, 1], fogTint: [1, 1, 1],
  lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1],
};

function mk(n: Partial<SkyLookNums>, c: Partial<SkyLookCols> = {}): SkyLook {
  return { n: { ...BASE_N, ...n }, c: { ...BASE_C, ...c } };
}

export const SKY_LOOKS: Record<SkyPreset, SkyLook> = {
  clear: mk({ sunLight: 1.32, ambient: 0.72, shafts: 0.1, haze: 0.8, saturation: 1.14, contrast: 1.18, temperature: 0.02, exposure: 1.1 }, { lift: [0.0, 0.003, 0.008], gain: [1.02, 1.0, 0.98] }),
  overcast: mk(
    {
      flat: 0.88, cloudCover: 0.97, cloudDensity: 1.0, cloudSoft: 0.34, cloudScale: 0.8, cirrus: 0, stars: 0.05, milkyWay: 0,
      sunDisc: 0.015, sunGlow: 0.35, sunLight: 0.5, ambient: 1.1, shadowSoft: 0.16, fogMul: 1.25, fogFalloff: 0.012, fogSky: 0.8,
      shafts: 0.06, haze: 1.6, cloudShadow: 0, exposure: 1.16, saturation: 1.04, contrast: 1.2, temperature: -0.06, vignette: 0.36,
    },
    { flatZenith: [0.36, 0.4, 0.45], flatHorizon: [0.58, 0.61, 0.64], cloudLit: [0.62, 0.65, 0.69], cloudShade: [0.3, 0.33, 0.38], lightTint: [0.9, 0.95, 1.0], gamma: [0.99, 1.0, 1.02] },
  ),
  storm: mk(
    {
      flat: 0.96, cloudCover: 0.86, cloudDensity: 1.0, cloudSoft: 0.16, cloudScale: 0.72, cloudSpeed: 3.2, cirrus: 0, stars: 0, milkyWay: 0,
      lightning: 1, sunDisc: 0.25, sunGlow: 0.7, sunLight: 1.0, ambient: 1.2, shadowSoft: 0.05, fogMul: 1.2, fogFalloff: 0.014, fogSky: 0.85,
      shafts: 0.2, haze: 0.9, cloudShadow: 0.5, cloudShadowCover: 0.56, exposure: 1.36, bloom: 1.15,
      saturation: 0.96, contrast: 1.2, temperature: -0.1, tint: 0.01, vignette: 0.42,
    },
    {
      flatZenith: [0.07, 0.085, 0.11], flatHorizon: [0.14, 0.18, 0.225], cloudLit: [0.3, 0.35, 0.41], cloudShade: [0.12, 0.15, 0.2],
      lightTint: [1.0, 1.03, 1.08], fogTint: [0.82, 0.93, 1.0], lift: [0.0, 0.004, 0.012], gamma: [0.97, 1.0, 1.04], gain: [0.98, 1.0, 1.03],
    },
  ),
  aurora: mk(
    {
      elevLock: 0.92, elevTarget: -32, cloudCover: 0.14, cloudDensity: 0.6, cirrus: 0.25, stars: 1.25, milkyWay: 0.9, aurora: 1,
      ambient: 1.3, fogMul: 0.8, fogSky: 0.75, shafts: 0.35, haze: 0.8, cloudShadow: 0.15,
      exposure: 1.1, nightBoost: 1.35, bloom: 1.3, saturation: 0.98, contrast: 1.08, temperature: -0.06, tint: 0.0, vignette: 0.4,
    },
    { tintZenith: [0.9, 0.98, 1.15], tintHorizon: [0.8, 1.12, 1.1], fogTint: [0.85, 1.06, 1.05], lift: [0.0, 0.006, 0.01], gain: [0.97, 1.02, 1.03] },
  ),
  ashfall: mk(
    {
      flat: 0.93, ash: 1, cloudCover: 0.78, cloudDensity: 1.0, cloudSoft: 0.3, cloudScale: 0.62, cloudSpeed: 0.7, cirrus: 0, stars: 0, milkyWay: 0,
      sunDisc: 0.5, sunGlow: 1.1, sunLight: 0.74, ambient: 1.05, shadowSoft: 0.07, fogMul: 1.2, fogFalloff: 0.012, fogSky: 0.9,
      shafts: 0.3, haze: 1.2, cloudShadow: 0.4, cloudShadowCover: 0.6, exposure: 1.18, bloom: 1.25,
      saturation: 1.04, contrast: 1.18, temperature: -0.02, tint: 0.0, vignette: 0.42,
    },
    {
      flatZenith: [0.1, 0.08, 0.08], flatHorizon: [0.36, 0.14, 0.055], cloudLit: [0.5, 0.26, 0.15], cloudShade: [0.12, 0.08, 0.075],
      lightTint: [1.0, 0.86, 0.76], fogTint: [1.0, 0.72, 0.56], lift: [0.0, 0.0, 0.004], gamma: [1.0, 1.0, 1.0], gain: [1.02, 0.99, 0.97],
    },
  ),
  dusk: mk(
    {
      elevLock: 0.9, elevTarget: 5.5, cloudCover: 0.46, cloudDensity: 0.85, cloudSoft: 0.24, cirrus: 0.6, stars: 0.5, milkyWay: 0.2,
      sunGlow: 1.05, sunLight: 2.0, ambient: 1.0, shadowSoft: 0.04, fogMul: 0.95, fogSky: 0.75, shafts: 0.2, haze: 1.1,
      cloudShadow: 0.3, exposure: 1.3, bloom: 1.2, saturation: 1.04, contrast: 1.18, temperature: -0.04, tint: 0.0, vignette: 0.4,
    },
    {
      tintZenith: [1.25, 1.15, 1.5], tintHorizon: [0.72, 0.78, 1.1], lightTint: [1.0, 1.12, 1.25], cloudLit: [1.0, 0.5, 0.36], cloudShade: [0.3, 0.22, 0.4],
      lift: [0.006, 0.0, 0.016], gamma: [1.02, 0.99, 0.98], gain: [1.06, 0.99, 0.93],
    },
  ),
  night: mk(
    {
      elevLock: 0.92, elevTarget: -36, cloudCover: 0.28, cloudDensity: 0.75, cirrus: 0.4, stars: 1.1, milkyWay: 0.75,
      ambient: 1.35, fogMul: 1.2, fogSky: 0.7, shafts: 0.45, haze: 1.1, cloudShadow: 0.25,
      exposure: 1.05, nightBoost: 1.3, bloom: 1.15, saturation: 0.94, contrast: 1.06, temperature: -0.14, vignette: 0.44,
    },
    { tintZenith: [0.85, 0.95, 1.2], tintHorizon: [0.8, 0.95, 1.25], lift: [0.0, 0.003, 0.012], gain: [0.96, 1.0, 1.05] },
  ),
  space: mk(
    {
      space: 1, skyMul: 0, elevLock: 1, elevTarget: 30, cloudCover: 0, cloudDensity: 0, cirrus: 0, stars: 1.5, starsAlways: 1, milkyWay: 1.2, nebula: 0.8, planet: 1,
      sunDisc: 2.2, sunGlow: 0.55, sunLight: 1.45, ambient: 1.25, shadowSoft: 0.012, fogMul: 0.06, fogFalloff: 0.002, fogSky: 1,
      shafts: 0.12, haze: 0, cloudShadow: 0, exposure: 1.0, nightBoost: 0, bloom: 1.2, saturation: 1.05, contrast: 1.1, vignette: 0.42,
    },
    { lightTint: [1.0, 0.98, 0.95], fogTint: [0.4, 0.5, 0.8], lift: [0.0, 0.0, 0.004], gain: [1.0, 1.0, 1.02] },
  ),
};

export function cloneLook(l: SkyLook): SkyLook {
  const c = {} as SkyLookCols;
  for (const k of Object.keys(l.c) as (keyof SkyLookCols)[]) c[k] = [l.c[k][0], l.c[k][1], l.c[k][2]];
  return { n: { ...l.n }, c };
}

export function lerpLook(out: SkyLook, a: SkyLook, b: SkyLook, t: number): SkyLook {
  for (const k of Object.keys(a.n) as (keyof SkyLookNums)[]) out.n[k] = lerp(a.n[k], b.n[k], t);
  for (const k of Object.keys(a.c) as (keyof SkyLookCols)[]) {
    const o = out.c[k], x = a.c[k], y = b.c[k];
    o[0] = lerp(x[0], y[0], t);
    o[1] = lerp(x[1], y[1], t);
    o[2] = lerp(x[2], y[2], t);
  }
  return out;
}

// ───────────────────────────────────────────────────────────── time of day

type Key = [number, RGB];
function ramp(keys: Key[], x: number, out: RGB): RGB {
  if (x <= keys[0][0]) return set(out, keys[0][1]);
  for (let i = 1; i < keys.length; i++) {
    if (x <= keys[i][0]) {
      const t = (x - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]);
      const a = keys[i - 1][1], b = keys[i][1];
      out[0] = lerp(a[0], b[0], t);
      out[1] = lerp(a[1], b[1], t);
      out[2] = lerp(a[2], b[2], t);
      return out;
    }
  }
  return set(out, keys[keys.length - 1][1]);
}
const set = (o: RGB, v: RGB): RGB => {
  o[0] = v[0];
  o[1] = v[1];
  o[2] = v[2];
  return o;
};
const mul = (o: RGB, v: RGB): RGB => {
  o[0] *= v[0];
  o[1] *= v[1];
  o[2] *= v[2];
  return o;
};
const scale = (o: RGB, s: number): RGB => {
  o[0] *= s;
  o[1] *= s;
  o[2] *= s;
  return o;
};
const mix3 = (o: RGB, a: RGB, b: RGB, t: number): RGB => {
  o[0] = lerp(a[0], b[0], t);
  o[1] = lerp(a[1], b[1], t);
  o[2] = lerp(a[2], b[2], t);
  return o;
};

// Sky gradient vs. sun elevation (degrees). Linear RGB, scene-referred.
const ZENITH: Key[] = [
  [-18, [0.0022, 0.0038, 0.0105]],
  [-10, [0.0055, 0.0095, 0.03]],
  [-4, [0.022, 0.036, 0.12]],
  [2, [0.06, 0.1, 0.29]],
  [10, [0.075, 0.175, 0.47]],
  [30, [0.07, 0.2, 0.56]],
  [60, [0.06, 0.19, 0.58]],
];
const HORIZON: Key[] = [
  [-18, [0.006, 0.01, 0.024]],
  [-10, [0.02, 0.028, 0.065]],
  [-4, [0.2, 0.12, 0.16]],
  [2, [0.62, 0.36, 0.24]],
  [10, [0.62, 0.56, 0.52]],
  [30, [0.46, 0.62, 0.84]],
  [60, [0.42, 0.6, 0.86]],
];
/** Extra glow added to the horizon on the sun's side. */
const HORIZON_SUN: Key[] = [
  [-14, [0, 0, 0]],
  [-6, [0.28, 0.07, 0.02]],
  [0, [0.95, 0.34, 0.07]],
  [6, [0.85, 0.42, 0.14]],
  [16, [0.32, 0.26, 0.18]],
  [40, [0.12, 0.13, 0.13]],
];
const SUN_COLOR: Key[] = [
  [-4, [1.0, 0.22, 0.04]],
  [0, [1.0, 0.36, 0.1]],
  [5, [1.0, 0.56, 0.26]],
  [12, [1.0, 0.76, 0.5]],
  [25, [1.0, 0.9, 0.74]],
  [50, [1.0, 0.96, 0.88]],
];
const MOON_COLOR: RGB = [0.56, 0.7, 1.0];

export interface AtmoInput {
  look: SkyLook;
  timeOfDay: number;
  sunAzimuthDeg: number;
  fogDensity: number;
  fogColor: RGB;
  exposure: number;
}

/** Everything the renderer needs for one frame, derived from the blended environment. */
export interface AtmoFrame {
  sunElevDeg: number;
  /** 0 = day, 1 = night. */
  night: number;
  sunDir: RGB;
  moonDir: RGB;
  /** Direction to the key light (sun by day, moon by night) and whether it is the moon. */
  keyDir: RGB;
  keyIsMoon: number;
  keyColor: RGB;
  keyIntensity: number;
  /** Radiance tint of the sun disc/glow and moon. */
  sunColor: RGB;
  sunDisc: number;
  moonDisc: number;
  glowColor: RGB;
  zenith: RGB;
  horizon: RGB;
  horizonSun: RGB;
  ground: RGB;
  fogColor: RGB;
  fogZenith: RGB;
  fogSun: RGB;
  fogDensity: number;
  cloudLit: RGB;
  cloudShade: RGB;
  starVis: number;
  exposure: number;
  /** Scene-referred sun colour × intensity used for volumetric shafts. */
  shaftColor: RGB;
}

export function makeAtmoFrame(): AtmoFrame {
  const z = (): RGB => [0, 0, 0];
  return {
    sunElevDeg: 40, night: 0, sunDir: [0, 1, 0], moonDir: [0, 1, 0], keyDir: [0, 1, 0], keyIsMoon: 0, keyColor: [1, 1, 1], keyIntensity: 3,
    sunColor: z(), sunDisc: 1, moonDisc: 0, glowColor: z(), zenith: z(), horizon: z(), horizonSun: z(), ground: z(),
    fogColor: z(), fogZenith: z(), fogSun: z(), fogDensity: 0.004, cloudLit: z(), cloudShade: z(), starVis: 0, exposure: 1, shaftColor: z(),
  };
}

const DEG = Math.PI / 180;
function dirFrom(azDeg: number, elDeg: number, out: RGB): RGB {
  const az = azDeg * DEG, el = elDeg * DEG;
  out[0] = Math.cos(az) * Math.cos(el);
  out[1] = Math.sin(el);
  out[2] = Math.sin(az) * Math.cos(el);
  return out;
}
const luma = (c: RGB): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

/** Density the distance fog saturates towards (exp2, 1/m). */
const FOG_SOFT = 0.011;

const _t1: RGB = [0, 0, 0];
const _t2: RGB = [0, 0, 0];

/** Sun elevation (deg) from clock time: 6h/18h on the horizon, noon at +66°, midnight at −66°. */
export function sunElevationFromTime(timeOfDay: number): number {
  return Math.sin(((timeOfDay - 6) / 12) * Math.PI) * 66;
}

export function resolveAtmosphere(inp: AtmoInput, out: AtmoFrame): AtmoFrame {
  const n = inp.look.n, c = inp.look.c;
  const elev = lerp(sunElevationFromTime(inp.timeOfDay), n.elevTarget, clamp01(n.elevLock));
  out.sunElevDeg = elev;
  const night = smoothstep(1, -9, elev);
  out.night = night;
  const atm = 1 - clamp01(n.space);

  dirFrom(inp.sunAzimuthDeg, elev, out.sunDir);
  const moonEl = clamp(-elev * 0.85, 24, 58);
  dirFrom(inp.sunAzimuthDeg + 155, moonEl, out.moonDir);

  // key light
  const sunUp = elev > -3.5;
  out.keyIsMoon = sunUp ? 0 : 1;
  ramp(SUN_COLOR, elev, out.sunColor);
  mix3(out.sunColor, out.sunColor, [1, 0.97, 0.93], 1 - atm);
  if (sunUp) {
    dirFrom(inp.sunAzimuthDeg, Math.max(elev, 14), out.keyDir); // low suns still rake across the deck instead of missing it
    const day = Math.pow(clamp01((elev + 3.5) / 25), 0.6);
    out.keyIntensity = lerp(5.2 * day, elev > 0 ? 5.6 : 5.6 * day, 1 - atm) * n.sunLight;
    mul(set(out.keyColor, out.sunColor), c.lightTint);
  } else {
    set(out.keyDir, out.moonDir);
    out.keyIntensity = 0.62 * smoothstep(-3.5, -10, elev) * n.sunLight;
    mul(set(out.keyColor, MOON_COLOR), mix3(_t1, c.lightTint, [1, 1, 1], 0.5));
  }

  // sky gradient
  const flat = clamp01(n.flat);
  const dayLum = clamp01(0.03 + 0.97 * smoothstep(-8, 22, elev));
  ramp(ZENITH, elev, out.zenith);
  mul(scale(out.zenith, n.skyMul), c.tintZenith);
  mix3(out.zenith, out.zenith, scale(set(_t1, c.flatZenith), dayLum), flat);
  ramp(HORIZON, elev, out.horizon);
  mul(scale(out.horizon, n.skyMul), c.tintHorizon);
  mix3(out.horizon, out.horizon, scale(set(_t1, c.flatHorizon), dayLum), flat);
  ramp(HORIZON_SUN, elev, out.horizonSun);
  scale(out.horizonSun, n.skyMul * n.sunGlow * (1 - flat * 0.55));
  if (n.ash > 0) {
    // lava-lit murk glows on its own, even at night
    const glow: RGB = [0.5 * n.ash, 0.16 * n.ash, 0.035 * n.ash];
    out.horizon[0] = Math.max(out.horizon[0], glow[0] * 0.5);
    out.horizon[1] = Math.max(out.horizon[1], glow[1] * 0.5);
    out.horizon[2] = Math.max(out.horizon[2], glow[2] * 0.5);
    out.horizonSun[0] += glow[0] * 0.5 * dayLum;
    out.horizonSun[1] += glow[1] * 0.5 * dayLum;
    out.horizonSun[2] += glow[2] * 0.5 * dayLum;
  }
  scale(out.zenith, atm);
  scale(out.horizon, atm);
  scale(out.horizonSun, atm);

  // discs and halo
  out.sunDisc = n.sunDisc * (sunUp || atm < 0.5 ? 1 : 0) * smoothstep(-4, 0, elev + (1 - atm) * 90);
  out.moonDisc = night * atm;
  set(out.glowColor, out.sunColor);
  scale(out.glowColor, n.sunGlow * (0.25 + 0.75 * smoothstep(-6, 8, elev)) * (sunUp || atm < 0.5 ? 1 : 0));

  // fog: map colour scaled by daylight, blended with the sky's own horizon
  const amb = luma(out.horizon) / 0.6;
  scale(set(_t1, inp.fogColor), clamp(amb, 0.012, 1.3));
  mix3(out.fogColor, _t1, out.horizon, clamp01(n.fogSky));
  mul(out.fogColor, c.fogTint);
  mix3(out.fogZenith, out.fogColor, out.zenith, 0.55);
  set(out.fogSun, out.horizonSun);
  mul(out.fogSun, c.fogTint);
  const fd = inp.fogDensity * n.fogMul;
  out.fogDensity = fd / (1 + fd / FOG_SOFT); // authored densities span 0.002–0.02: thick weather stays thick, never a wall
  // the sky's horizon IS the fog colour, so distant terrain melts into it
  set(out.horizon, out.fogColor);
  set(out.horizonSun, out.fogSun);

  // ground bounce for the lower hemisphere of the IBL
  mix3(out.ground, out.fogColor, out.zenith, 0.25);
  scale(out.ground, 0.45);
  const keyL = out.keyIntensity * 0.035;
  out.ground[0] += out.keyColor[0] * keyL;
  out.ground[1] += out.keyColor[1] * keyL * 0.92;
  out.ground[2] += out.keyColor[2] * keyL * 0.82;

  // clouds: lit by key light + sky, shaded by sky ambient
  const keyRad = out.keyIntensity * 0.26;
  set(_t1, out.keyColor);
  scale(_t1, keyRad);
  set(_t2, out.zenith);
  _t1[0] += _t2[0] * 0.9 + out.horizon[0] * 0.35;
  _t1[1] += _t2[1] * 0.9 + out.horizon[1] * 0.35;
  _t1[2] += _t2[2] * 0.9 + out.horizon[2] * 0.35;
  mul(set(out.cloudLit, _t1), c.cloudLit);
  mix3(_t1, out.zenith, out.horizon, 0.5);
  scale(_t1, 1.5);
  _t1[0] += out.keyColor[0] * keyRad * 0.1;
  _t1[1] += out.keyColor[1] * keyRad * 0.1;
  _t1[2] += out.keyColor[2] * keyRad * 0.1;
  mul(set(out.cloudShade, _t1), c.cloudShade);

  out.starVis = Math.max(n.stars * night, n.starsAlways * n.stars);
  out.exposure = inp.exposure * n.exposure * (1 + night * n.nightBoost);
  set(out.shaftColor, out.keyColor);
  scale(out.shaftColor, out.keyIntensity);
  return out;
}
