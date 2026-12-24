/**
 * Procedural biome worlds, ray-shaded once on the CPU and cached (sphere normal → 3D fbm → biome ramp
 * → day/night light, emissive night side, atmosphere). The disc spans 64% of the square.
 *   <Planet biome="caldera" size={12} />
 */
import type { CSSProperties, VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { BiomeId } from '../../../core/types';
import { cx } from '../../lib';

const RES = 512;
type V3 = [number, number, number];
const cache = new Map<BiomeId, HTMLCanvasElement>();

function hash(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t: number): number => t * t * (3 - 2 * t);
  const u = f(x - xi), v = f(y - yi), w = f(z - zi);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  return l(
    l(l(hash(xi, yi, zi), hash(xi + 1, yi, zi), u), l(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u), v),
    l(l(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u), l(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u), v), w);
}
function fbm(x: number, y: number, z: number, oct: number): number {
  let a = 0.5, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x, y, z); n += a; a *= 0.52; x = x * 2.03 + 7.1; y = y * 2.03 + 3.7; z = z * 2.03 + 1.3; }
  return s / n;
}
const mix = (a: V3, b: V3, t: number): V3 => { const k = t < 0 ? 0 : t > 1 ? 1 : t; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };
const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

interface Surf { col: V3; emit: V3; spec: number }
const SURFACE: Record<BiomeId, (x: number, y: number, z: number) => Surf> = {
  verdant: (x, y, z) => {
    const h = fbm(x * 2.2 + 4, y * 2.2, z * 2.2, 6);
    const d = fbm(x * 9, y * 9, z * 9, 3);
    const land = ss(0.48, 0.52, h);
    const cloud = ss(0.55, 0.75, fbm(x * 2.6 + 20, y * 5.2, z * 2.6, 5));
    let col = mix([0.02, 0.13, 0.16], mix([0.05, 0.22, 0.1], [0.22, 0.36, 0.13], d * 1.4 - 0.2), land);
    col = mix(col, [0.78, 0.88, 0.86], cloud * 0.75);
    const glow = land * ss(0.6, 0.78, d) * (1 - cloud);
    return { col, emit: [0.05 * glow, 0.75 * glow, 0.55 * glow], spec: (1 - land) * (1 - cloud) };
  },
  glacier: (x, y, z) => {
    const h = fbm(x * 2.4 + 9, y * 2.4, z * 2.4, 6);
    const crack = 1 - Math.abs(fbm(x * 4.2, y * 4.2 + 5, z * 4.2, 5) * 2 - 1);
    const c = ss(0.9, 0.985, crack);
    let col = mix([0.3, 0.5, 0.64], [0.86, 0.94, 0.98], ss(0.35, 0.62, h));
    col = mix(col, [0.04, 0.26, 0.42], c * 0.8);
    return { col, emit: [0.02 * c, 0.2 * c, 0.34 * c], spec: 0.5 };
  },
  dunes: (x, y, z) => {
    const w = fbm(x * 2, y * 2, z * 2 + 3, 5);
    const rip = 0.5 + 0.5 * Math.sin((y * 13 + w * 9 + x * 2) * 2.1);
    const mesa = ss(0.57, 0.62, fbm(x * 3 + 5, y * 3, z * 3, 5));
    let col = mix([0.52, 0.27, 0.1], [0.95, 0.71, 0.38], w * 1.5 - 0.3 + rip * 0.16);
    col = mix(col, [0.3, 0.13, 0.07], mesa * 0.75);
    return { col, emit: [0, 0, 0], spec: 0 };
  },
  caldera: (x, y, z) => {
    const h = fbm(x * 2.7 + 2, y * 2.7, z * 2.7, 6);
    const crack = 1 - Math.abs(fbm(x * 3.1 + 11, y * 3.1, z * 3.1, 5) * 2 - 1);
    const lava = ss(0.93, 1, crack) + ss(0.36, 0.27, h) * 0.9;
    const col = mix([0.045, 0.04, 0.045], [0.24, 0.17, 0.15], h);
    return { col, emit: [1.9 * lava, 0.55 * lava, 0.1 * lava], spec: 0.05 };
  },
  orbital: (x, y, z) => {
    const w = fbm(x * 2, y * 4, z * 2, 4);
    const b = fbm(3, y * 7 + w * 1.7, 1, 4);
    const storm = Math.exp(-((x - 0.25) ** 2 * 22 + (y - 0.32) ** 2 * 90));
    let col = mix([0.13, 0.16, 0.36], [0.62, 0.68, 0.94], ss(0.3, 0.68, b));
    col = mix(col, [0.93, 0.88, 0.96], storm * 0.9 + ss(0.62, 0.75, b) * 0.4);
    return { col, emit: [0, 0, 0], spec: 0 };
  },
};
const AIR: Record<BiomeId, V3> = { verdant: [0.3, 0.95, 0.75], glacier: [0.5, 0.82, 1], dunes: [1, 0.74, 0.42], caldera: [1, 0.36, 0.16], orbital: [0.62, 0.7, 1] };

function paint(biome: BiomeId): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = RES;
  const g = c.getContext('2d');
  if (!g) return c;
  const img = g.createImageData(RES, RES);
  const R = RES * 0.32;
  const mid = RES / 2;
  const L: V3 = [-0.62, -0.5, 0.605];
  const air = AIR[biome];
  const surf = SURFACE[biome];
  const tone = (v: number): number => 255 * Math.pow(1 - Math.exp(-1.55 * Math.max(0, v)), 1 / 2.2);
  for (let py = 0; py < RES; py++) for (let px = 0; px < RES; px++) {
    const x = (px + 0.5 - mid) / R, y = (py + 0.5 - mid) / R;
    const rr = Math.hypot(x, y);
    const o = (py * RES + px) * 4;
    let r = 0, gg = 0, b = 0, a = 0;
    if (rr < 1.006) {
      const s = Math.min(rr, 0.9995) / Math.max(rr, 1e-6);
      const nx = x * s, ny = y * s, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      // tilt the axis a little so bands are not horizontal
      const tx = nx * 0.94 + ny * 0.34, ty = -nx * 0.34 + ny * 0.94;
      const m = surf(tx, ty, nz);
      const nl = nx * L[0] + ny * L[1] + nz * L[2];
      const day = ss(-0.12, 0.35, nl) * (0.25 + 0.95 * Math.max(0, nl));
      const spec = m.spec * Math.pow(Math.max(0, 2 * nl * nz - L[2]), 26) * 0.9;
      const fr = Math.pow(1 - nz, 3.2);
      const rim = fr * (0.12 + 1.5 * ss(-0.3, 0.5, nl));
      const night = 1 - ss(-0.05, 0.4, nl) * 0.75;
      r = m.col[0] * day + spec + air[0] * rim + m.emit[0] * night;
      gg = m.col[1] * day + spec + air[1] * rim + m.emit[1] * night;
      b = m.col[2] * day + spec + air[2] * rim + m.emit[2] * night;
      a = Math.min(1, (1.006 - rr) * R * 0.8);
      img.data[o] = tone(r); img.data[o + 1] = tone(gg); img.data[o + 2] = tone(b); img.data[o + 3] = 255 * a;
    }
    if (rr > 0.99 && a < 1) {
      const lit = 0.18 + 0.82 * ss(-0.5, 0.8, (x * L[0] + y * L[1]) / rr);
      const h = Math.exp(-(rr - 1) * 15) * 0.62 * lit + Math.exp(-(rr - 1) * 4.6) * 0.16 * lit;
      const fade = ss(1.56, 1.2, rr);
      const ha = h * fade * (1 - a);
      const ta = a + ha;
      if (ta > 0) {
        for (let k = 0; k < 3; k++) img.data[o + k] = (img.data[o + k] * a + air[k] * 255 * ha) / ta;
        img.data[o + 3] = 255 * ta;
      }
    }
  }
  g.putImageData(img, 0, 0);
  if (biome === 'orbital') {
    // rings: back half behind the disc, front half over it
    const ring = (front: boolean): void => {
      g.save();
      g.globalCompositeOperation = front ? 'source-over' : 'destination-over';
      g.translate(mid, mid);
      g.rotate(-0.36);
      for (let i = 0; i < 26; i++) {
        const rad = R * (1.22 + i * 0.0118);
        g.strokeStyle = `rgba(${200 + (i % 5) * 9},${206 + (i % 4) * 9},255,${(0.06 + hash(i, 7, 3) * 0.42) * (front ? 1 : 0.7)})`;
        g.lineWidth = R * 0.0125;
        g.beginPath();
        g.ellipse(0, 0, rad, rad * 0.2, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
        g.stroke();
      }
      g.restore();
    };
    ring(false);
    ring(true);
  }
  return c;
}

/** Paint jobs are spread over idle slices so a screen never hitches on entry. */
let queue: Promise<void> = Promise.resolve();
function planetCanvas(biome: BiomeId): Promise<HTMLCanvasElement> {
  const hit = cache.get(biome);
  if (hit) return Promise.resolve(hit);
  return new Promise((res) => {
    queue = queue.then(() => new Promise<void>((next) => setTimeout(() => {
      let c = cache.get(biome);
      if (!c) cache.set(biome, (c = paint(biome)));
      res(c);
      next();
    }, 0)));
  });
}

export function Planet({ biome, size = 10, class: cls, style }: { biome: BiomeId; size?: number; class?: string; style?: CSSProperties }): VNode {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    const draw = (src: HTMLCanvasElement): void => {
      const cv = ref.current;
      if (!live || !cv) return;
      cv.width = cv.height = RES;
      cv.getContext('2d')?.drawImage(src, 0, 0);
      cv.dataset.on = '1';
    };
    void planetCanvas(biome).then(draw);
    return () => { live = false; };
  }, [biome]);
  return <canvas ref={ref} width={1} height={1} class={cx('ev-planet', cls)} style={{ width: `${size}rem`, height: `${size}rem`, ...(style as Record<string, string> | undefined) } as CSSProperties} aria-hidden="true" />;
}
