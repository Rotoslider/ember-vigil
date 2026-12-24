/** HEARTH systems / the Warden — neutral steel sigils. */
import { TAU, backdrop, bloom, glowStroke, noise1, rgba } from './common';
import type { PortraitFrame, PortraitPainter } from './common';

const C: [number, number, number] = [190, 208, 222];
const HI: [number, number, number] = [240, 246, 250];

function hex(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * TAU - Math.PI / 2;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
}

/** Station systems: a hexagonal housing with a telemetry trace. */
export function createSystem(): PortraitPainter {
  return {
    draw(ctx: CanvasRenderingContext2D, f: PortraitFrame): void {
      const { t, level, energy } = f;
      backdrop(ctx, C, energy * 0.5);
      ctx.globalCompositeOperation = 'lighter';
      bloom(ctx, 0, 0, 0.9, [90, 110, 130], 0.14 + energy * 0.14);
      hex(ctx, 0.8);
      glowStroke(ctx, C, 0.016, 0.8, 3.5);
      hex(ctx, 0.66);
      ctx.lineWidth = 0.006;
      ctx.strokeStyle = rgba(C, 0.3);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const x = -0.52 + (i / 60) * 1.04;
        const env = Math.exp(-Math.pow((x - (((t * 0.5) % 1.4) - 0.7)) * 5, 2));
        const y = (noise1(i * 0.9 + t * 8, 2) * level * 0.26 + env * -0.3 * Math.sin(i * 0.9)) * (1 - Math.abs(x) * 0.6);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      glowStroke(ctx, HI, 0.016, 0.9, 4);
    },
  };
}

/** The Warden: command chevrons. */
export function createWarden(): PortraitPainter {
  return {
    draw(ctx: CanvasRenderingContext2D, f: PortraitFrame): void {
      const { t, level, energy } = f;
      backdrop(ctx, C, energy * 0.5);
      ctx.globalCompositeOperation = 'lighter';
      bloom(ctx, 0, 0, 0.9, [90, 110, 130], 0.14);
      hex(ctx, 0.8);
      glowStroke(ctx, C, 0.016, 0.7, 3.5);
      for (let i = 0; i < 3; i++) {
        const y = 0.3 - i * 0.26;
        const a = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.2 - i * 0.9)) + level * 0.3;
        ctx.beginPath();
        ctx.moveTo(-0.34, y);
        ctx.lineTo(0, y - 0.24);
        ctx.lineTo(0.34, y);
        glowStroke(ctx, HI, 0.045, Math.min(1, a), 2.4);
      }
    },
  };
}
