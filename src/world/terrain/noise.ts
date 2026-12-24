/** Seeded CPU noise for heightfields and scatter (value noise with analytic derivatives, fbm variants, worley). */
import { Rng } from '../../core/util';

/** Result slots for `noised` (avoid allocations in hot loops). */
export const NV = { v: 0, dx: 0, dz: 0 };

export class Noise {
  private perm = new Uint16Array(512);
  private val = new Float32Array(256);
  private ptx = new Float32Array(256);
  private ptz = new Float32Array(256);

  constructor(seed: number) {
    const rng = new Rng(seed ^ 0x51ed270b);
    const p = new Uint16Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) {
      this.val[i] = rng.next() * 2 - 1;
      this.ptx[i] = rng.next();
      this.ptz[i] = rng.next();
    }
  }

  private h(xi: number, zi: number): number {
    return this.perm[this.perm[xi & 255] + (zi & 255)];
  }

  /** Value noise in [−1, 1]. */
  n(x: number, z: number): number {
    const xi = Math.floor(x), zi = Math.floor(z);
    const fx = x - xi, fz = z - zi;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const a = this.val[this.h(xi, zi)], b = this.val[this.h(xi + 1, zi)];
    const c = this.val[this.h(xi, zi + 1)], d = this.val[this.h(xi + 1, zi + 1)];
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  }

  /** Value noise with derivatives → NV. */
  nd(x: number, z: number): void {
    const xi = Math.floor(x), zi = Math.floor(z);
    const fx = x - xi, fz = z - zi;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const du = 30 * fx * fx * (fx * (fx - 2) + 1);
    const dw = 30 * fz * fz * (fz * (fz - 2) + 1);
    const a = this.val[this.h(xi, zi)], b = this.val[this.h(xi + 1, zi)];
    const c = this.val[this.h(xi, zi + 1)], d = this.val[this.h(xi + 1, zi + 1)];
    const k1 = b - a, k2 = c - a, k3 = a - b - c + d;
    NV.v = a + k1 * u + k2 * w + k3 * u * w;
    NV.dx = du * (k1 + k3 * w);
    NV.dz = dw * (k2 + k3 * u);
  }

  /** Plain fbm, ≈[−1, 1]. */
  fbm(x: number, z: number, oct: number, gain = 0.5, lac = 2.03): number {
    let a = 0, amp = 0.5, norm = 0;
    for (let i = 0; i < oct; i++) {
      a += amp * this.n(x, z);
      norm += amp;
      const nx = 0.8 * x - 0.6 * z, nz = 0.6 * x + 0.8 * z;
      x = nx * lac + 17.3; z = nz * lac - 9.1;
      amp *= gain;
    }
    return a / norm;
  }

  /** Ridged multifractal, [0, 1], sharp crests. */
  ridged(x: number, z: number, oct: number, gain = 0.5, lac = 2.07): number {
    let a = 0, amp = 0.5, norm = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let r = 1 - Math.abs(this.n(x, z));
      r *= r;
      a += amp * r * w;
      norm += amp;
      w = Math.min(1, Math.max(0, r * 1.6));
      const nx = 0.8 * x - 0.6 * z, nz = 0.6 * x + 0.8 * z;
      x = nx * lac + 31.7; z = nz * lac + 5.3;
      amp *= gain;
    }
    return a / norm;
  }

  /**
   * Erosion-like fbm (derivative-damped, after I. Quilez): higher octaves are suppressed on steep
   * slopes, giving smooth valley floors and crisp branching ridgelines. ≈[0, 1].
   */
  eroded(x: number, z: number, oct: number, erosion = 1): number {
    let a = 0, amp = 0.5, dx = 0, dz = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      this.nd(x, z);
      dx += NV.dx * amp * 2; dz += NV.dz * amp * 2;
      a += (amp * (NV.v * 0.5 + 0.5)) / (1 + erosion * (dx * dx + dz * dz));
      norm += amp;
      const nx = 0.8 * x - 0.6 * z, nz = 0.6 * x + 0.8 * z;
      x = nx * 2.02 + 3.1; z = nz * 2.02 - 7.7;
      amp *= 0.5;
    }
    return a / norm;
  }

  /** Worley: returns F1 in `WV.f1`, F2 in `WV.f2`, cell hash 0–1 in `WV.id`. */
  worley(x: number, z: number): void {
    const xi = Math.floor(x), zi = Math.floor(z);
    let f1 = 9, f2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const hh = this.h(xi + i, zi + j);
        const px = xi + i + this.ptx[hh] - x, pz = zi + j + this.ptz[hh] - z;
        const d = px * px + pz * pz;
        if (d < f1) { f2 = f1; f1 = d; id = hh; } else if (d < f2) f2 = d;
      }
    }
    WV.f1 = Math.sqrt(f1); WV.f2 = Math.sqrt(f2); WV.id = this.val[id] * 0.5 + 0.5;
  }
}

export const WV = { f1: 0, f2: 0, id: 0 };

export const sstep = (a: number, b: number, v: number): number => {
  let t = (v - a) / (b - a);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Polynomial smooth min (k = blend width). */
export const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);
