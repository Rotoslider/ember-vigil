/**
 * THE CANTOR — voice of the Chorus. A void ringed by crystal shards; when it speaks, the choir
 * multiplies: new shards crowd in, each voice a little out of step with the others.
 */
import { TAU, backdrop, bloom, clamp01, noise1, prng, rgba } from './common';
import type { PortraitFrame, PortraitPainter } from './common';

const C: [number, number, number] = [216, 97, 255];
const HI: [number, number, number] = [250, 214, 255];
const PINK: [number, number, number] = [255, 92, 190];
const BLUE: [number, number, number] = [124, 96, 255];
const IDLE_SHARDS = 7;
const MAX_SHARDS = 54;
const GOLDEN = 2.399963229728653;

interface Shard { angle: number; len: number; width: number; phase: number; layer: number }

export function createCantor(): PortraitPainter {
  const rnd = prng(0xc4a702);
  const shards: Shard[] = [];
  for (let i = 0; i < MAX_SHARDS; i++) {
    const idle = i < IDLE_SHARDS;
    shards.push({
      // the resting seven are spread unevenly; the choir fills in by golden angle
      angle: idle ? (i / IDLE_SHARDS) * TAU + (rnd() - 0.5) * 0.5 : i * GOLDEN + (rnd() - 0.5) * 0.2,
      len: idle ? 0.5 + rnd() * 0.28 : 0.3 + rnd() * 0.5,
      width: idle ? 0.06 + rnd() * 0.03 : 0.028 + rnd() * 0.04,
      phase: rnd() * TAU,
      layer: idle ? 0 : 1 + (i % 2),
    });
  }
  // short history of the level so each voice can lag the lead
  const hist = new Float32Array(48);
  let head = 0;
  let twitch = -1;
  let twitchT = 0;
  let nextTwitch = 2;

  function shard(ctx: CanvasRenderingContext2D, a: number, r0: number, len: number, w: number): void {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r1 = r0 + len;
    const rm = r0 + len * 0.22;
    ctx.beginPath();
    ctx.moveTo(ca * r0, sa * r0);
    ctx.lineTo(ca * rm - sa * w, sa * rm + ca * w);
    ctx.lineTo(ca * r1, sa * r1);
    ctx.lineTo(ca * rm + sa * w, sa * rm - ca * w);
    ctx.closePath();
  }

  return {
    draw(ctx: CanvasRenderingContext2D, f: PortraitFrame): void {
      const { t, dt, level, energy } = f;
      backdrop(ctx, C, energy);
      hist[head] = level;
      head = (head + 1) % hist.length;

      nextTwitch -= dt;
      if (nextTwitch <= 0) {
        twitch = Math.floor(Math.abs(noise1(t * 7.3, 9)) * IDLE_SHARDS) % IDLE_SHARDS;
        twitchT = 0;
        nextTwitch = 1.8 + Math.abs(noise1(t * 1.1, 3)) * 3.5;
      }
      twitchT += dt;

      ctx.globalCompositeOperation = 'lighter';
      bloom(ctx, 0, 0, 1.0, [120, 30, 190], 0.2 + energy * 0.3);
      bloom(ctx, 0, 0, 0.42 + level * 0.2, PINK, 0.12 + level * 0.25);

      const voices = IDLE_SHARDS + energy * (MAX_SHARDS - IDLE_SHARDS);
      const spin = t * 0.09;
      const core = 0.13 + level * 0.03 + Math.sin(t * 0.9) * 0.006;

      // three passes: blue echo, pink echo, true shards — an iridescent, many-voiced fringe
      const passes: [readonly [number, number, number], number, number, number][] = [
        [BLUE, 1.1 + level * 0.1, 0.03, 0.34],
        [PINK, 1.05 + level * 0.05, -0.022, 0.4],
        [C, 1, 0, 1],
      ];
      for (const [rgb, scale, twist, alpha] of passes) {
        for (let i = 0; i < MAX_SHARDS; i++) {
          const s = shards[i];
          const present = i < IDLE_SHARDS ? 1 : clamp01(voices - i);
          if (present <= 0) break;
          // each voice hears the lead a few frames late
          const lag = hist[(head - 1 - ((i * 3) % hist.length) + hist.length * 2) % hist.length];
          const breath = 0.5 + 0.5 * Math.sin(t * (0.7 + (i % 5) * 0.13) + s.phase);
          let len = s.len * (0.62 + breath * 0.1 + lag * (0.5 + 0.3 * Math.abs(noise1(t * 6 + i, 31))));
          if (i === twitch && twitchT < 0.5) len *= 1 + Math.sin((twitchT / 0.5) * Math.PI) * 0.35;
          len = Math.min(len, 0.82 - core) * present * scale;
          const dir = s.layer === 2 ? -1 : 1;
          const a = s.angle + spin * dir * (1 + s.layer * 0.6) + twist + Math.sin(t * 0.4 + s.phase) * 0.03;
          const w = s.width * (0.8 + lag * 0.5) * (rgb === C ? 1 : 1.25);
          shard(ctx, a, core + 0.025, len, w);
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const g = ctx.createLinearGradient(ca * core, sa * core, ca * (core + len), sa * (core + len));
          const base = alpha * present * (s.layer === 0 ? 1 : 0.72);
          if (rgb === C) {
            g.addColorStop(0, rgba(HI, 0.95 * base));
            g.addColorStop(0.25, rgba(C, 0.8 * base));
            g.addColorStop(1, rgba([110, 40, 200], 0.08 * base));
          } else {
            g.addColorStop(0, rgba(rgb, 0.5 * base));
            g.addColorStop(1, rgba(rgb, 0));
          }
          ctx.fillStyle = g;
          ctx.fill();
          if (rgb === C) {
            // lit leading edge
            ctx.beginPath();
            ctx.moveTo(ca * (core + 0.025), sa * (core + 0.025));
            ctx.lineTo(ca * (core + 0.025 + len), sa * (core + 0.025 + len));
            ctx.lineWidth = 0.006;
            ctx.strokeStyle = rgba(HI, 0.65 * base);
            ctx.stroke();
          }
        }
      }

      // resonance rings pushed out by the voice
      for (let k = 0; k < 3; k++) {
        const ph = (t * (0.35 + energy * 0.9) + k / 3) % 1;
        ctx.beginPath();
        ctx.arc(0, 0, core + ph * 0.78, 0, TAU);
        ctx.lineWidth = 0.006;
        ctx.strokeStyle = rgba(C, (1 - ph) * (0.1 + energy * 0.4));
        ctx.stroke();
      }

      // the void and its rim
      ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath();
      ctx.arc(0, 0, core, 0, TAU);
      ctx.fillStyle = 'rgba(4,0,8,0.97)';
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.arc(0, 0, core, 0, TAU);
      ctx.lineWidth = 0.016;
      ctx.strokeStyle = rgba(HI, 0.85);
      ctx.stroke();
      ctx.lineWidth = 0.05;
      ctx.strokeStyle = rgba(C, 0.25 + level * 0.3);
      ctx.stroke();
      // a slit of light inside the void that widens as it speaks
      ctx.beginPath();
      ctx.ellipse(0, 0, core * 0.16 + level * core * 0.5, core * 0.72, 0, 0, TAU);
      ctx.fillStyle = rgba(HI, 0.5 + level * 0.5);
      ctx.fill();
      bloom(ctx, 0, 0, core * 1.2, PINK, 0.3 + level * 0.5);

      // motes drifting inward
      for (let i = 0; i < 14; i++) {
        const ph = (t * 0.12 + i * 0.0714) % 1;
        const a = i * GOLDEN + t * 0.05;
        const r = 0.95 - ph * 0.8;
        const al = Math.sin(ph * Math.PI) * 0.6;
        ctx.fillStyle = rgba(HI, al);
        ctx.fillRect(Math.cos(a) * r - 0.006, Math.sin(a) * r - 0.006, 0.012, 0.012);
      }
    },
  };
}
