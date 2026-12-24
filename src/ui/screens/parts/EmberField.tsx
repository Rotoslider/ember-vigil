/**
 * Drifting embers (2D canvas, additive). Purely decorative and click-through.
 *   <EmberField count={60} />     `burst` = one radial explosion of sparks from (ox, oy) first
 */
import type { VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { onFrame } from '../../lib';

interface P { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; seed: number; spark: boolean }
export interface EmberFieldProps {
  count?: number;
  /** "r,g,b" of the glow. */
  color?: string;
  hot?: string;
  burst?: number;
  /** Seconds before the burst fires. */
  burstDelay?: number;
  /** Burst origin / spawn band, 0–1. */
  ox?: number;
  oy?: number;
  class?: string;
}

function sprite(color: string, hot: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(${hot},1)`);
    gr.addColorStop(0.14, `rgba(${hot},0.95)`);
    gr.addColorStop(0.28, `rgba(${color},0.5)`);
    gr.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  return c;
}

export function EmberField({ count = 50, color = '255,120,36', hot = '255,226,160', burst = 0, burstDelay = 0, ox = 0.5, oy = 0.5, class: cls }: EmberFieldProps): VNode {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext('2d');
    if (!cv || !g) return;
    const img = sprite(color, hot);
    let w = 1;
    let h = 1;
    let u = 1;
    const size = (): void => {
      const dpr = window.devicePixelRatio || 1;
      w = cv.width = Math.max(1, Math.round(cv.clientWidth * dpr));
      h = cv.height = Math.max(1, Math.round(cv.clientHeight * dpr));
      u = (parseFloat(getComputedStyle(document.documentElement).fontSize) / 16) * dpr;
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(cv);
    const spawn = (p: P, first: boolean): P => {
      p.max = 5 + Math.random() * 8;
      p.life = first ? Math.random() * p.max : 0;
      p.x = Math.random() * w;
      p.y = first ? Math.random() * h : h * (0.75 + Math.random() * 0.3);
      p.vx = (Math.random() - 0.35) * 14 * u;
      p.vy = -(16 + Math.random() * 40) * u;
      p.r = (0.8 + Math.random() ** 3 * 3.4) * u;
      p.seed = Math.random() * 100;
      p.spark = false;
      return p;
    };
    const ps: P[] = Array.from({ length: count }, () => spawn({} as P, true));
    let t = 0;
    let fired = burst <= 0;
    const off = onFrame((dt) => {
      t += dt;
      if (!fired && t >= burstDelay) {
        fired = true;
        for (let i = 0; i < burst; i++) {
          const a = Math.random() * Math.PI * 2;
          const s = (60 + Math.random() ** 2 * 620) * u;
          ps.push({ x: ox * w, y: oy * h, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: (0.9 + Math.random() * 2.2) * u, life: 0, max: 0.7 + Math.random() * 1.6, seed: i, spark: true });
        }
      }
      g.clearRect(0, 0, w, h);
      g.globalCompositeOperation = 'lighter';
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.life += dt;
        if (p.life > p.max || p.y < -20) {
          if (p.spark) { ps.splice(i, 1); continue; }
          spawn(p, false);
        }
        if (p.spark) { p.vx *= 1 - 2.6 * dt; p.vy = p.vy * (1 - 2.6 * dt) + 70 * u * dt; }
        p.x += (p.vx + (p.spark ? 0 : Math.sin(t * 0.9 + p.seed) * 12 * u)) * dt;
        p.y += p.vy * dt;
        const k = p.life / p.max;
        g.globalAlpha = Math.min(1, k * 6) * (1 - k) * (0.65 + 0.35 * Math.sin(t * 9 + p.seed * 7));
        const s = p.r * 7;
        g.drawImage(img, p.x - s / 2, p.y - s / 2, s, s);
      }
      g.globalAlpha = 1;
    });
    return () => { off(); ro.disconnect(); };
  }, [count, color, hot, burst, burstDelay, ox, oy]);
  return <canvas ref={ref} class={`ev-embers ${cls ?? ''}`} aria-hidden="true" />;
}
