/** VESTA — tactical AI. A calm cyan iris: concentric sigil rings around a pupil that dilates with her voice. */
import { TAU, backdrop, bloom, glowStroke, mix, noise1, rgba } from './common';
import type { PortraitFrame, PortraitPainter } from './common';

const C: [number, number, number] = [82, 220, 255];
const HI: [number, number, number] = [205, 247, 255];
const DEEP: [number, number, number] = [24, 150, 200];

export function createVesta(): PortraitPainter {
  let blink = 0; // 1 → closed
  let nextBlink = 2.5;
  let gazeX = 0;
  let gazeY = 0;
  return {
    draw(ctx: CanvasRenderingContext2D, f: PortraitFrame): void {
      const { t, dt, level, energy } = f;
      backdrop(ctx, C, energy);
      // blink scheduling (only when idle — she holds your gaze while speaking)
      nextBlink -= dt;
      if (nextBlink <= 0) {
        blink = 1;
        nextBlink = 3.5 + Math.abs(noise1(t * 3.1, 7)) * 4;
      }
      blink = Math.max(0, blink - dt * 5.5);
      const lid = Math.sin(Math.min(1, blink) * Math.PI); // 0..1..0
      // slow gaze drift
      gazeX = mix(gazeX, noise1(t * 0.23, 1) * 0.05, 1 - Math.exp(-dt * 2));
      gazeY = mix(gazeY, noise1(t * 0.19, 2) * 0.035, 1 - Math.exp(-dt * 2));

      ctx.globalCompositeOperation = 'lighter';
      const breathe = 0.5 + 0.5 * Math.sin(t * 1.3);
      bloom(ctx, gazeX, gazeY, 0.95, DEEP, 0.16 + energy * 0.2);

      // outer graduated ring
      ctx.save();
      ctx.rotate(t * 0.07);
      ctx.beginPath();
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * TAU;
        const major = i % 6 === 0;
        const r0 = major ? 0.83 : 0.865;
        ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * 0.9, Math.sin(a) * 0.9);
      }
      ctx.lineWidth = 0.008;
      ctx.strokeStyle = rgba(C, 0.42);
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(0, 0, 0.93, 0, TAU);
      ctx.lineWidth = 0.006;
      ctx.strokeStyle = rgba(C, 0.3);
      ctx.stroke();

      // counter-rotating segmented sigil rings
      const rings: [number, number, number, number, number][] = [
        // radius, segments, gap, speed, width
        [0.76, 3, 0.22, -0.32, 0.022],
        [0.68, 5, 0.3, 0.21, 0.01],
      ];
      for (const [r, n, gap, sp, w] of rings) {
        ctx.save();
        ctx.rotate(t * sp * (1 + energy * 1.8) + r * 3);
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * TAU + gap / 2;
          const a1 = ((i + 1) / n) * TAU - gap / 2;
          ctx.beginPath();
          ctx.arc(0, 0, r, a0, a1);
          glowStroke(ctx, C, w, 0.55 + energy * 0.4, 3);
        }
        ctx.restore();
      }
      // orbiting markers
      for (let i = 0; i < 2; i++) {
        const a = t * (0.5 + i * 0.27) + i * 2.4;
        const r = 0.76 - i * 0.08;
        bloom(ctx, Math.cos(a) * r, Math.sin(a) * r, 0.05, HI, 0.9);
      }

      // voice ring: a circular waveform that swells with level
      if (level > 0.01) {
        ctx.beginPath();
        for (let i = 0; i <= 120; i++) {
          const a = (i / 120) * TAU;
          const wob = noise1(a * 5 + t * 9, 3) * 0.6 + Math.sin(a * 9 - t * 14) * 0.4;
          const r = 0.615 + wob * level * 0.06;
          const x = gazeX * 0.4 + Math.cos(a) * r;
          const y = gazeY * 0.4 + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        glowStroke(ctx, HI, 0.012, level * 0.9, 4);
      }

      // iris fibres
      const pupil = (0.15 + breathe * 0.012 + level * 0.11) * (1 - lid * 0.75);
      const irisR = 0.56 * (1 - lid * 0.12);
      ctx.save();
      ctx.translate(gazeX, gazeY);
      ctx.scale(1, 1 - lid * 0.86);
      const fibres = 96;
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        for (let i = 0; i < fibres; i++) {
          if ((i + pass) % 2) continue;
          const a = (i / fibres) * TAU + Math.sin(t * 0.2) * 0.1;
          const n = noise1(i * 0.9 + t * (0.35 + level * 3), 11 + pass);
          const r0 = pupil + 0.03 + Math.max(0, n) * 0.03;
          const r1 = irisR * (0.78 + 0.22 * Math.abs(noise1(i * 1.7, 5))) + n * 0.03 + level * 0.05 * Math.abs(n);
          ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
          ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        }
        ctx.lineWidth = pass ? 0.007 : 0.013;
        ctx.strokeStyle = rgba(pass ? HI : C, (pass ? 0.5 : 0.34) + level * 0.3);
        ctx.stroke();
      }
      // iris boundary + collarette
      ctx.beginPath();
      ctx.arc(0, 0, irisR + 0.035, 0, TAU);
      glowStroke(ctx, C, 0.014, 0.85, 4);
      ctx.beginPath();
      ctx.arc(0, 0, mix(pupil, irisR, 0.42), 0, TAU);
      ctx.lineWidth = 0.006;
      ctx.strokeStyle = rgba(HI, 0.35);
      ctx.stroke();
      // pupil
      ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath();
      ctx.arc(0, 0, pupil, 0, TAU);
      ctx.fillStyle = 'rgba(1,6,10,0.96)';
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.arc(0, 0, pupil, 0, TAU);
      glowStroke(ctx, HI, 0.012, 0.95, 5);
      // core spark
      bloom(ctx, 0, 0, pupil * (0.9 + level * 0.8), HI, 0.5 + level * 0.5);
      bloom(ctx, 0, 0, pupil * 0.3, [255, 255, 255], 0.95);
      ctx.restore();

      // eyelid scan line while blinking
      if (lid > 0.02) {
        ctx.beginPath();
        ctx.moveTo(-0.6, gazeY);
        ctx.lineTo(0.6, gazeY);
        glowStroke(ctx, HI, 0.01, lid * 0.8, 5);
      }
    },
  };
}
