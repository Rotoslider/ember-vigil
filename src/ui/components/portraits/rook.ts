/** ROOK — engineering AI. An amber technical schematic: stepped gear, dimension lines, a blunt VU ladder. */
import { TAU, backdrop, bloom, clamp01, glowStroke, noise1, rgba } from './common';
import type { PortraitFrame, PortraitPainter } from './common';

const C: [number, number, number] = [255, 180, 60];
const HI: [number, number, number] = [255, 232, 180];
const DEEP: [number, number, number] = [200, 96, 16];

/** Stepper-motor rotation: holds, then snaps one step with a hard ease. */
function stepped(t: number, period: number, step: number): number {
  const k = Math.floor(t / period);
  const f = (t / period - k);
  const e = f < 0.78 ? 0 : 1 - Math.pow(1 - (f - 0.78) / 0.22, 3);
  return (k + e) * step;
}

function ngon(ctx: CanvasRenderingContext2D, n: number, r: number, rot: number): void {
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = rot + (i / n) * TAU;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

export function createRook(): PortraitPainter {
  const bars = new Float32Array(11);
  return {
    draw(ctx: CanvasRenderingContext2D, f: PortraitFrame): void {
      const { t, dt, level, energy } = f;
      backdrop(ctx, C, energy);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'butt';

      // blueprint grid
      ctx.beginPath();
      for (let i = -4; i <= 4; i++) {
        const p = i * 0.2;
        ctx.moveTo(p, -1);
        ctx.lineTo(p, 1);
        ctx.moveTo(-1, p);
        ctx.lineTo(1, p);
      }
      ctx.lineWidth = 0.004;
      ctx.strokeStyle = rgba(C, 0.1);
      ctx.stroke();
      bloom(ctx, 0, -0.12, 0.9, DEEP, 0.12 + energy * 0.16);

      const cy = -0.14;
      ctx.save();
      ctx.translate(0, cy);

      // crosshair with measurement ticks
      ctx.beginPath();
      ctx.moveTo(-0.9, 0); ctx.lineTo(-0.5, 0);
      ctx.moveTo(0.5, 0); ctx.lineTo(0.9, 0);
      ctx.moveTo(0, -0.78); ctx.lineTo(0, -0.5);
      for (let i = 0; i < 5; i++) {
        const x = 0.58 + i * 0.07;
        ctx.moveTo(x, -0.025); ctx.lineTo(x, 0.025);
        ctx.moveTo(-x, -0.025); ctx.lineTo(-x, 0.025);
      }
      ctx.lineWidth = 0.007;
      ctx.strokeStyle = rgba(C, 0.5);
      ctx.stroke();

      // gear: octagon with eight square teeth, stepping round
      const speed = 1 + energy * 2.2;
      const rot = stepped(t * speed, 1.5, TAU / 8);
      ngon(ctx, 8, 0.47, rot + TAU / 16);
      glowStroke(ctx, C, 0.02, 0.9, 3.5);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = rot + (i / 8) * TAU;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const w = 0.085;
        const r0 = 0.445;
        const r1 = 0.56 + level * 0.035;
        // tooth as a 3-sided bracket
        ctx.moveTo(ca * r0 - sa * w, sa * r0 + ca * w);
        ctx.lineTo(ca * r1 - sa * w, sa * r1 + ca * w);
        ctx.lineTo(ca * r1 + sa * w, sa * r1 - ca * w);
        ctx.lineTo(ca * r0 + sa * w, sa * r0 - ca * w);
      }
      glowStroke(ctx, C, 0.016, 0.8, 3);

      // counter-stepping inner diamond and bore
      const rot2 = -stepped(t * speed + 0.6, 1.5, TAU / 4);
      ngon(ctx, 4, 0.33, rot2);
      glowStroke(ctx, HI, 0.012, 0.75, 3);
      ngon(ctx, 4, 0.33, rot2 + TAU / 8);
      ctx.lineWidth = 0.006;
      ctx.strokeStyle = rgba(C, 0.4);
      ctx.stroke();
      const core = 0.1 + level * 0.07;
      ngon(ctx, 4, core, TAU / 8);
      ctx.fillStyle = rgba(HI, 0.55 + level * 0.45);
      ctx.fill();
      bloom(ctx, 0, 0, core * 2.6, C, 0.5 + level * 0.4);

      // dimension callout (top-right), re-measures every few seconds
      const m = clamp01((Math.sin(t * 0.7) + 0.4) * 2);
      ctx.beginPath();
      ctx.moveTo(0.34, -0.34);
      ctx.lineTo(0.34 + 0.26 * m, -0.34 - 0.26 * m);
      ctx.lineTo(0.34 + 0.26 * m + 0.2 * m, -0.34 - 0.26 * m);
      ctx.lineWidth = 0.007;
      ctx.strokeStyle = rgba(HI, 0.6 * m);
      ctx.stroke();
      ctx.fillStyle = rgba(HI, 0.75 * m);
      ctx.fillRect(0.325, -0.355, 0.03, 0.03);
      ctx.restore();

      // corner registration brackets
      ctx.beginPath();
      const b = 0.9;
      const l = 0.13;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        ctx.moveTo(sx * b, sy * (b - l));
        ctx.lineTo(sx * b, sy * b);
        ctx.lineTo(sx * (b - l), sy * b);
      }
      ctx.lineWidth = 0.012;
      ctx.strokeStyle = rgba(C, 0.6);
      ctx.stroke();

      // VU ladder — his "mouth": blunt segmented bars
      const n = bars.length;
      const bw = 0.105;
      const x0 = -((n - 1) * 0.13) / 2;
      for (let i = 0; i < n; i++) {
        const centre = 1 - Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);
        const target = level * (0.35 + 0.65 * centre) * (0.55 + 0.45 * Math.abs(noise1(t * 11 + i * 3.7, 21))) + 0.035 + 0.02 * Math.abs(noise1(t * 0.8 + i, 4));
        bars[i] += (target - bars[i]) * (1 - Math.exp(-dt * (target > bars[i] ? 30 : 9)));
        const segs = Math.max(1, Math.round(bars[i] * 7));
        for (let s = 0; s < 6; s++) {
          const on = s < segs;
          const y = 0.82 - s * 0.052;
          ctx.fillStyle = on ? rgba(s >= 4 ? HI : C, 0.55 + 0.4 * (s / 5)) : rgba(C, 0.07);
          ctx.fillRect(x0 + i * 0.13 - bw / 2, y, bw, 0.034);
        }
      }
      // baseline + blinking cursor
      ctx.fillStyle = rgba(C, 0.5);
      ctx.fillRect(-0.74, 0.875, 1.48, 0.008);
      if (Math.floor(t * 2) % 2 === 0) {
        ctx.fillStyle = rgba(HI, 0.9);
        ctx.fillRect(0.78, -0.88, 0.07, 0.045);
      }
      // slow scan line
      const sy = ((t * 0.22) % 1) * 2 - 1;
      const g = ctx.createLinearGradient(0, sy - 0.12, 0, sy);
      g.addColorStop(0, rgba(C, 0));
      g.addColorStop(1, rgba(C, 0.1));
      ctx.fillStyle = g;
      ctx.fillRect(-1, sy - 0.12, 2, 0.12);
    },
  };
}
