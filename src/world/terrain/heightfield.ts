/**
 * Seeded heightfield on a centre-dense warped grid: ~0.45 m cells under the platform growing to
 * ~10 m at the rim 900 m out, so one mesh carries both close-up detail and the horizon silhouettes.
 * Layered noise with erosion-like (derivative-damped) shaping, a basin/shelf carved under the deck,
 * liquid channels, and per-biome landmarks (karst towers, glacier walls, mesas, caldera rim).
 */
import type { BiomeId, MapDef } from '../../core/types';
import type { QualityLevel } from '../../core/engine';
import { hashString, Rng } from '../../core/util';
import type { FootprintField } from './footprint';
import { mix, Noise, smin, sstep, WV } from './noise';
import type { BiomePreset } from './types';

export const TERRAIN_HALF = 900;

export interface HeightField {
  readonly n: number;
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  readonly h: Float32Array;
  /** n·n·4: cavity (0.5 neutral) · deck occlusion · biome special · basin proximity. */
  readonly mask: Float32Array;
  readonly normals: Float32Array;
  readonly size: number;
  readonly liquidLevel: number | null;
  readonly seed: number;
  readonly noise: Noise;
  heightAt(x: number, z: number): number;
  /** 1 − normal.y (0 flat … 1 vertical). */
  slopeAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void;
  maskAt(x: number, z: number, channel: number): number;
}

interface Channel {
  cos: number; sin: number; off: number; amp: number; wave: number; phase: number;
  w: number; depth: number; valley: number; bank: number; s0: number; bound: number;
}

interface ShapeCtx {
  N: Noise;
  fp: FootprintField;
  L: number;
  depth: number;
  wx: number; wz: number;
  channels: Channel[];
  cones: { x: number; z: number; r: number; h: number }[];
  side: { x: number; z: number };
  o: number[];
}

const OUT = { h: 0, special: 0, micro: 0 };

function carve(h: number, X: number, Z: number, ch: Channel, L: number, N: Noise): number {
  const s = X * ch.cos + Z * ch.sin, t = -X * ch.sin + Z * ch.cos;
  let w = ch.w * (1 + 0.35 * N.n(s / 70, ch.phase));
  if (ch.bound > 0) {
    w *= 1 - sstep(ch.bound * 0.55, ch.bound, Math.abs(s - ch.s0));
    if (w < 0.6) return h;
  }
  const t0 = ch.off + ch.amp * Math.sin(s / ch.wave + ch.phase) + ch.amp * 0.8 * N.fbm(s / (ch.wave * 2.3) + ch.phase * 7, 0.5, 2);
  const dR = Math.abs(t - t0);
  const k = 1 - sstep(1.3 * w, 1.3 * w + ch.valley, dR);
  if (k <= 0) return h;
  const out = Math.max(0, dR - 1.3 * w);
  const target = L + 0.5 + Math.pow(out, 1.35) * ch.bank + N.fbm(X / 19 + 7.1, Z / 19 - 2.3, 3) * (0.5 + out * 0.07);
  h = mix(h, smin(h, target, 3.5), k * k * (3 - 2 * k));
  const bed = L + 0.5 - ch.depth * (1 - sstep(0.3 * w, 1.3 * w, dR)) + N.fbm(X / 9, Z / 9, 2) * 0.25;
  return smin(h, bed, 1.4);
}

function terrace(h: number, step: number, sharp: number): number {
  const q = h / step, f = Math.floor(q);
  return (f + sstep(0.5 - sharp, 0.5 + sharp, q - f)) * step;
}

type Shape = (X: number, Z: number, rr: number, basin: number, c: ShapeCtx) => void;

const SHAPES: Record<Exclude<BiomeId, 'orbital'>, Shape> = {
  // ── jungle basin ringed by karst towers
  verdant(X, Z, rr, _b, c) {
    const N = c.N, o = c.o;
    const far = sstep(40, 440, rr);
    const e = N.eroded(X / 310 + o[0], Z / 310 + o[1], 7, 1.1);
    let h = (e - 0.36) * mix(30, 230, far) + 2.5;
    const t = N.fbm(X / 125 + o[2], Z / 125 + o[3], 3);
    const tower = sstep(0.16, 0.25, t) * sstep(62, 135, rr);
    const top = N.fbm(X / 44 + 3, Z / 44 - 8, 3);
    h += tower * (24 + 74 * far + 12 * top) + sstep(0.42, 0.5, t) * tower * (20 + 40 * far);
    const micro = N.fbm(X / 15, Z / 15, 3) * 0.8;
    OUT.h = h + micro; OUT.special = tower; OUT.micro = micro;
  },
  // ── ice shelf: sastrugi, crevasse fields, glacier walls, nunataks
  glacier(X, Z, rr, basin, c) {
    const N = c.N, o = c.o;
    const far = sstep(50, 460, rr);
    const a = X * c.wx + Z * c.wz, cr = -X * c.wz + Z * c.wx;
    let h = 1.2 + N.fbm(X / 350 + o[0], Z / 350 + o[1], 4) * (5 + 18 * far);
    const micro = N.ridged(a / 13 + o[2], cr / 44, 3) * 0.85 + N.fbm(X / 26, Z / 26, 3) * 0.9;
    h += micro;
    const g = N.fbm(X / 270 + o[2], Z / 270 + o[3], 4) + far * 0.62 + sstep(60, 150, rr) * 0.1 - 0.12;
    const wall = sstep(52, 120, rr);
    const w1 = sstep(0.2, 0.245, g), w2 = sstep(0.5, 0.56, g);
    h += wall * (w1 * (34 + 8 * N.fbm(X / 60, Z / 60, 3)) + w2 * 52);
    h += Math.pow(N.ridged(X / 230 + o[1], Z / 230 + o[0], 5), 2.1) * sstep(210, 540, rr) * 300;
    const cw = N.fbm(X / 82 + 0.9 * N.n(X / 37 + 5, Z / 37), Z / 82 + o[3], 3);
    const fieldM = sstep(-0.15, 0.3, N.fbm(X / 180 - o[0], Z / 180 + 4, 2));
    const crev = (1 - sstep(0.004, 0.034, Math.abs(cw))) * fieldM * (1 - w1 * 0.7);
    const cut = crev * 12 * (1 - 0.55 * basin);
    OUT.h = h - cut; OUT.special = crev; OUT.micro = micro - 0.6 - cut;
  },
  // ── canyon shelf opening onto a dune sea, stratified mesas
  dunes(X, Z, rr, _b, c) {
    const N = c.N, o = c.o;
    const far = sstep(40, 460, rr);
    const a = X * c.wx + Z * c.wz, cr = -X * c.wz + Z * c.wx;
    const bend = 0.7 * N.n(cr / 130 + o[0], a / 240);
    const big = N.ridged(a / 78 + bend + o[1], cr / 210, 3);
    let h = Math.pow(big, 1.5) * mix(6.5, 26, far) - 1.8;
    const micro = N.ridged(a / 15 + o[2], cr / 58, 2) * 0.7 + Math.pow(big, 1.5) * 1.6;
    h += micro - Math.pow(big, 1.5) * 1.6;
    h += N.fbm(X / 420 + o[2], Z / 420 + o[3], 3) * 16 * far;
    const sideD = X * c.side.x + Z * c.side.z;
    const mm = N.fbm(X / 215 + o[3], Z / 215 + o[0], 3) + 0.42 * sstep(-40, 190, sideD) + 0.2 * far - 0.12;
    const mesa = sstep(0.15, 0.2, mm) * sstep(44, 96, rr);
    let mh = 26 + 22 * sstep(0.3, 0.35, mm) + (30 + 50 * far) * sstep(0.47, 0.53, mm) + N.fbm(X / 48, Z / 48, 3) * 3.5;
    mh = mix(mh, terrace(mh * mesa, 6.5, 0.18), 0.75) * (0.25 + 0.75 * mesa);
    h = h * (1 - mesa * 0.85) + mesa * mh;
    OUT.h = h; OUT.special = mesa; OUT.micro = micro - 0.8;
  },
  // ── basalt plate field inside a caldera, cinder cones, lava rifts
  caldera(X, Z, rr, basin, c) {
    const N = c.N, o = c.o;
    const far = sstep(40, 420, rr);
    const flow = N.eroded(X / 180 + o[0], Z / 180 + o[1], 6, 0.9);
    let h = 0.5 + (flow - 0.3) * mix(14, 70, far);
    N.worley(X / 11 + o[2], Z / 11 + o[3]);
    const edge = sstep(0.03, 0.16, WV.f2 - WV.f1);
    const micro = (WV.id * 2.1 * edge - (1 - edge) * 0.7) * (1 - 0.6 * far) + N.fbm(X / 8, Z / 8, 3) * 0.3;
    h += micro;
    const r = Math.hypot(X, Z) + 80 * N.fbm(X / 280 + o[3], Z / 280 + o[2], 3);
    const rim = sstep(250, 440, r);
    h += rim * (90 + 150 * N.ridged(X / 160 + o[1], Z / 160 + o[0], 5)) - sstep(520, 880, r) * 60;
    let special = 0;
    for (const k of c.cones) {
      const dd = Math.hypot(X - k.x, Z - k.z) / k.r;
      if (dd >= 1) continue;
      const cone = Math.pow(1 - dd, 1.3) * k.h * (1 + 0.12 * N.fbm(X / 14, Z / 14, 3));
      const crater = (1 - sstep(0.0, 0.2, dd)) * k.h * 0.3;
      h += cone - crater;
      special = Math.max(special, 1 - sstep(0.03, 0.16, dd));
    }
    OUT.h = h; OUT.special = special; OUT.micro = micro - 0.9;
  },
};

function warpTable(n: number, a: number, b: number, p: number, c: number): Float32Array {
  const t = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * 2 - 1, au = Math.abs(u);
    t[i] = c + Math.sign(u) * (a * au + b * Math.pow(au, p));
  }
  return t;
}

const LUT_N = 4096;
/** Uniform-bin → grid-index table so lookups are O(1) + a short walk instead of a binary search. */
function buildLut(t: Float32Array): Uint16Array {
  const lut = new Uint16Array(LUT_N + 1);
  const lo = t[0], span = t[t.length - 1] - lo;
  let i = 0;
  for (let b = 0; b <= LUT_N; b++) {
    const v = lo + (b / LUT_N) * span;
    while (i < t.length - 2 && t[i + 1] <= v) i++;
    lut[b] = i;
  }
  return lut;
}

function locate(t: Float32Array, lut: Uint16Array, v: number): number {
  const n = t.length;
  if (v <= t[0]) return 0;
  if (v >= t[n - 1]) return n - 1 - 1e-4;
  let i = lut[Math.floor(((v - t[0]) / (t[n - 1] - t[0])) * LUT_N)];
  while (t[i + 1] <= v) i++;
  return i + (v - t[i]) / (t[i + 1] - t[i]);
}

export function buildHeightField(map: MapDef, preset: BiomePreset, fp: FootprintField, quality: QualityLevel): HeightField {
  const biome = map.biome as Exclude<BiomeId, 'orbital'>;
  const seed = (map.seed ?? hashString(map.id)) >>> 0;
  const rng = new Rng(seed ^ hashString(biome));
  const N = new Noise(seed ^ hashString(biome));
  const n = quality === 'low' ? 384 : quality === 'medium' ? 512 : quality === 'high' ? 640 : 768;
  const a = Math.min(190, Math.max(150, fp.radius * 2.6));
  const xs = warpTable(n, a, TERRAIN_HALF - a, 4, fp.cx);
  const zs = warpTable(n, a, TERRAIN_HALF - a, 4, fp.cz);
  const L = fp.deckMin - preset.liquidDrop;
  const windA = rng.range(0, Math.PI * 2);
  const riverA = rng.range(0, Math.PI);
  const sideA = rng.range(0, Math.PI * 2);
  const ctx: ShapeCtx = {
    N, fp, L, depth: preset.basinDepth,
    wx: Math.cos(windA), wz: Math.sin(windA),
    channels: [], cones: [],
    side: { x: Math.cos(sideA), z: Math.sin(sideA) },
    o: [rng.range(-50, 50), rng.range(-50, 50), rng.range(-50, 50), rng.range(-50, 50)],
  };
  const mk = (ang: number, off: number, w: number, depth: number, amp: number, valley: number, bank: number, bound = 0, s0 = 0): Channel => ({
    cos: Math.cos(ang), sin: Math.sin(ang), off, amp, wave: rng.range(85, 130), phase: rng.range(0, 6.28), w, depth, valley, bank, s0, bound,
  });
  if (biome === 'verdant') {
    ctx.channels.push(mk(riverA, rng.range(-18, 18), 8.5, 2.6, 38, 30, 0.1));
    ctx.channels.push(mk(riverA + rng.range(0.9, 1.5), rng.range(40, 80) * (rng.chance(0.5) ? 1 : -1), 4.5, 1.8, 40, 18, 0.14, 260, rng.range(-60, 60)));
  } else if (biome === 'glacier') {
    ctx.channels.push(mk(riverA, rng.range(-20, 20), 30, 2.2, 16, 40, 0.08, 150, rng.range(-30, 30)));
  } else if (biome === 'caldera') {
    ctx.channels.push(mk(riverA, rng.range(-14, 14), 6.5, 2.4, 30, 34, 0.13, 330));
    ctx.channels.push(mk(riverA + rng.range(1.0, 1.9), rng.range(-70, 70), 4, 2.0, 26, 14, 0.25, 330, rng.range(-40, 40)));
    for (let i = 0; i < 4; i++) {
      const ang = rng.range(0, Math.PI * 2), d = fp.radius + rng.range(120, 230);
      ctx.cones.push({ x: Math.cos(ang) * d, z: Math.sin(ang) * d, r: rng.range(50, 85), h: rng.range(34, 62) });
    }
  } else if (biome === 'dunes') {
    ctx.channels.push(mk(Math.atan2(ctx.side.z, ctx.side.x) + Math.PI / 2, rng.range(-25, 25), 9, 1.4, 30, 36, 0.1));
  }

  const h = new Float32Array(n * n);
  const mask = new Float32Array(n * n * 4);
  const shape = SHAPES[biome];
  const depthBase = preset.basinDepth;
  for (let j = 0; j < n; j++) {
    const z = zs[j], Z = z - fp.cz;
    for (let i = 0; i < n; i++) {
      const x = xs[i], X = x - fp.cx;
      const rr = Math.hypot(X, Z) - fp.radius;
      let d = rr < 200 ? fp.distSmooth(x, z) : 1e6;
      // organic basin outline: perturb the (rectilinear) deck distance with noise
      if (d < 200) d = Math.max(0, d * (1 + 0.4 * N.fbm(X / 34 + 9.2, Z / 34 + 1.4, 3)) + (d > 2 ? 7 * N.fbm(X / 21 - 4.4, Z / 21 + 6.6, 2) * sstep(2, 14, d) : 0));
      const basin = 1 - sstep(2, 56, d);
      shape(X, Z, rr, basin, ctx);
      let hh = OUT.h;
      if (basin > 0) {
        const deck = fp.deck(x, z);
        let floor = deck - depthBase + N.fbm(X / 31 + 3.3, Z / 31 - 1.7, 4) * 2.6 + N.fbm(X / 6.5, Z / 6.5, 2) * 0.22;
        floor = Math.min(floor, deck - 3.3);
        // keep the biome's micro-relief (plates, sastrugi, ripples, crevasses) on the basin floor
        hh = mix(OUT.h, floor + OUT.micro * 0.75, basin);
        // never let the surrounding ground loom over the deck edge
        const cap = deck - 3.2 + Math.max(0, d - 2) * 0.55;
        hh = mix(hh, smin(hh, cap, 5), sstep(70, 24, d));
      }
      for (const ch of ctx.channels) hh = carve(hh, X, Z, ch, L, N);
      const k = j * n + i;
      h[k] = hh;
      mask[k * 4 + 1] = d < 100 ? fp.occl(x, z) : 0;
      mask[k * 4 + 2] = OUT.special;
      mask[k * 4 + 3] = basin;
    }
  }

  // cavity / convexity at two index-space scales (adapts to the warp: metres near, tens of metres far)
  const blur = (src: Float32Array, r: number): Float32Array => {
    const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
    const inv = 1 / (2 * r + 1);
    for (let y = 0; y < n; y++) {
      let acc = 0; const o = y * n;
      for (let x = -r; x <= r; x++) acc += src[o + Math.min(n - 1, Math.max(0, x))];
      for (let x = 0; x < n; x++) { tmp[o + x] = acc * inv; acc += src[o + Math.min(n - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < n; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(n - 1, Math.max(0, y)) * n + x];
      for (let y = 0; y < n; y++) { out[y * n + x] = acc * inv; acc += tmp[Math.min(n - 1, y + r + 1) * n + x] - tmp[Math.max(0, y - r) * n + x]; }
    }
    return out;
  };
  const b1 = blur(h, 3), b2 = blur(h, 14);
  const normals = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    const j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1);
    const dzs = zs[j1] - zs[j0];
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      const dxs = xs[i1] - xs[i0];
      const k = j * n + i;
      const sp = (dxs + dzs) * 0.25;
      const c1 = (h[k] - b1[k]) / (sp * 3), c2 = (h[k] - b2[k]) / (sp * 14);
      mask[k * 4] = Math.min(1, Math.max(0, 0.5 + c1 * 1.5 + c2 * 1.1));
      const nx = -(h[j * n + i1] - h[j * n + i0]) / dxs, nz = -(h[j1 * n + i] - h[j0 * n + i]) / dzs;
      const il = 1 / Math.hypot(nx, 1, nz);
      normals[k * 3] = nx * il; normals[k * 3 + 1] = il; normals[k * 3 + 2] = nz * il;
    }
  }

  const lutX = buildLut(xs), lutZ = buildLut(zs);
  const bil = (arr: Float32Array, stride: number, ch: number, x: number, z: number): number => {
    const gi = locate(xs, lutX, x), gj = locate(zs, lutZ, z);
    const i = Math.floor(gi), j = Math.floor(gj);
    const fx = gi - i, fz = gj - j;
    const k = (j * n + i) * stride + ch, kr = k + stride, kd = k + n * stride;
    return (arr[k] * (1 - fx) + arr[kr] * fx) * (1 - fz) + (arr[kd] * (1 - fx) + arr[kd + stride] * fx) * fz;
  };
  return {
    n, xs, zs, h, mask, normals, size: TERRAIN_HALF * 2, liquidLevel: preset.water === 'none' ? null : L, seed, noise: N,
    heightAt: (x, z) => bil(h, 1, 0, x, z),
    slopeAt: (x, z) => 1 - bil(normals, 3, 1, x, z),
    normalAt(x, z, out) {
      const nx = bil(normals, 3, 0, x, z), ny = bil(normals, 3, 1, x, z), nz = bil(normals, 3, 2, x, z);
      const il = 1 / Math.hypot(nx, ny, nz);
      out.x = nx * il; out.y = ny * il; out.z = nz * il;
    },
    maskAt: (x, z, channel) => bil(mask, 4, channel, x, z),
  };
}
