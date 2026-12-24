/**
 * Shared plumbing for the generative AI portraits. Painters draw in a normalised space:
 * origin at the centre, x/y in [-1, 1], so every stroke width is resolution independent.
 */
export interface PortraitFrame {
  /** Seconds since the portrait mounted. */
  t: number;
  dt: number;
  /** Smoothed voice level 0–1 (fast attack, medium release). */
  level: number;
  /** Slow-following level 0–1 (how "worked up" the speaker is). */
  energy: number;
  /** Pixel size of the (square) canvas, for snapping thin lines. */
  px: number;
}

export interface PortraitPainter {
  draw(ctx: CanvasRenderingContext2D, f: PortraitFrame): void;
}

export const TAU = Math.PI * 2;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Tiny deterministic PRNG for per-portrait structure. */
export function prng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 1-D value noise in [-1, 1]. */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number): number => {
    let v = Math.imul((n + seed * 131) | 0, 0x27d4eb2d);
    v ^= v >>> 15;
    v = Math.imul(v, 0x85ebca6b);
    v ^= v >>> 13;
    return ((v >>> 0) / 4294967295) * 2 - 1;
  };
  return mix(h(i), h(i + 1), smooth(f));
}

export const rgba = (rgb: readonly [number, number, number], a: number): string => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a < 0 ? 0 : a > 1 ? 1 : a})`;

/** Stroke the current path as a glowing line: soft wide pass + bright core. */
export function glowStroke(ctx: CanvasRenderingContext2D, rgb: readonly [number, number, number], width: number, alpha = 1, glow = 4): void {
  ctx.lineWidth = width * glow;
  ctx.strokeStyle = rgba(rgb, 0.13 * alpha);
  ctx.stroke();
  ctx.lineWidth = width * glow * 0.45;
  ctx.strokeStyle = rgba(rgb, 0.22 * alpha);
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = rgba(rgb, alpha);
  ctx.stroke();
}

/** Soft radial bloom at (x, y). */
export function bloom(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: readonly [number, number, number], alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(rgb, alpha));
  g.addColorStop(0.4, rgba(rgb, alpha * 0.35));
  g.addColorStop(1, rgba(rgb, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** Dark tinted backdrop shared by all portraits. */
export function backdrop(ctx: CanvasRenderingContext2D, rgb: readonly [number, number, number], lift: number): void {
  ctx.globalCompositeOperation = 'source-over';
  const g = ctx.createRadialGradient(0, -0.1, 0.05, 0, 0, 1.45);
  g.addColorStop(0, rgba([Math.round(rgb[0] * 0.2), Math.round(rgb[1] * 0.2), Math.round(rgb[2] * 0.22)], 0.9 + lift * 0.1));
  g.addColorStop(0.55, 'rgba(6,10,15,0.94)');
  g.addColorStop(1, 'rgba(2,4,7,0.98)');
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
}
