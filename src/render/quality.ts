/** Quality tiers. Everything a tier changes lives here so the rest of the engine just reads numbers. */
import type { QualityLevel } from '../core/engine';

export interface QualityTier {
  /** MSAA samples of the HDR scene target (0 = off). */
  msaa: number;
  /** Shadow map resolution per cascade and cascade count. */
  shadowMapSize: number;
  cascades: number;
  /** Largest cascade radius growth: fewer cascades are drawn while the visible depth range allows it (see Csm.ts). */
  cascadeRatio: number;
  /** Screen error allowed for simplified meshes, pixels (see lod/). */
  lodPixels: number;
  /** PCSS blocker-search taps (0 = fixed-radius PCF) and filter taps. */
  shadowBlockerTaps: number;
  shadowPcfTaps: number;
  /** Ambient occlusion: resolution scale (0 = off), horizon slices and steps per side. */
  aoScale: number;
  aoSlices: number;
  aoSteps: number;
  /** Bloom mip count. */
  bloomMips: number;
  /** Volumetric light shafts: resolution scale (0 = off) and march steps. */
  volScale: number;
  volSteps: number;
  /** Depth of field / tilt-shift pass. */
  dof: boolean;
  /** 'smaa' | 'fxaa' post AA on the tone-mapped image. */
  aa: 'smaa' | 'fxaa';
  /** Sky: cloud noise octaves, aurora march steps. */
  skyOctaves: number;
  auroraSteps: number;
  /** IBL cube size. */
  envSize: number;
  /** Cap on devicePixelRatio and base internal render scale. */
  maxPixelRatio: number;
  renderScale: number;
  /** Final-pass contrast-adaptive sharpening amount. */
  sharpen: number;
}

export const QUALITY_TIERS: Record<QualityLevel, QualityTier> = {
  low: {
    msaa: 0, shadowMapSize: 1024, cascades: 2, shadowBlockerTaps: 0, shadowPcfTaps: 8,
    cascadeRatio: 4, lodPixels: 4,
    aoScale: 0, aoSlices: 2, aoSteps: 3, bloomMips: 5, volScale: 0, volSteps: 12, dof: false, aa: 'fxaa',
    skyOctaves: 4, auroraSteps: 16, envSize: 64, maxPixelRatio: 1, renderScale: 0.8, sharpen: 0.35,
  },
  medium: {
    msaa: 2, shadowMapSize: 2048, cascades: 3, shadowBlockerTaps: 6, shadowPcfTaps: 12,
    cascadeRatio: 3.2, lodPixels: 3,
    aoScale: 0.5, aoSlices: 2, aoSteps: 4, bloomMips: 6, volScale: 0.5, volSteps: 20, dof: true, aa: 'smaa',
    skyOctaves: 5, auroraSteps: 24, envSize: 128, maxPixelRatio: 1.5, renderScale: 1, sharpen: 0.25,
  },
  high: {
    msaa: 4, shadowMapSize: 2048, cascades: 4, shadowBlockerTaps: 10, shadowPcfTaps: 18,
    cascadeRatio: 2.4, lodPixels: 2.2,
    aoScale: 1, aoSlices: 3, aoSteps: 5, bloomMips: 7, volScale: 0.5, volSteps: 32, dof: true, aa: 'smaa',
    skyOctaves: 6, auroraSteps: 36, envSize: 128, maxPixelRatio: 2, renderScale: 1, sharpen: 0.2,
  },
  ultra: {
    msaa: 4, shadowMapSize: 4096, cascades: 4, shadowBlockerTaps: 14, shadowPcfTaps: 28,
    cascadeRatio: 1.95, lodPixels: 1.0,
    aoScale: 1, aoSlices: 4, aoSteps: 6, bloomMips: 8, volScale: 0.5, volSteps: 48, dof: true, aa: 'smaa',
    skyOctaves: 7, auroraSteps: 48, envSize: 256, maxPixelRatio: 2, renderScale: 1, sharpen: 0.2,
  },
};

/** Pictures with more lines than this have pixels small enough for the savings of `finePixels`. */
export const FINE_LINES = 1800;

/**
 * A tier on a 4K target. Soft shadow edges are dithered per pixel; with twice the lines the dither is half the size, and fewer
 * filter taps give the same picture. Not so the search for blockers (10 taps instead of 14: thin shadows get white dots) and
 * ambient occlusion (3x5 instead of 4x6 samples: contacts and grass come out 5-10% lighter), so those stay as the tier says.
 */
export function finePixels(t: QualityTier): QualityTier {
  return { ...t, shadowPcfTaps: Math.min(t.shadowPcfTaps, 20) };
}
