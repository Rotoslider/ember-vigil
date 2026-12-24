/** Platform footprint → distance field, smoothed deck height and under-deck occlusion (1 m grid). */
import { CELL, LEVEL_H, levelAt, type MapDef } from '../../core/types';
import type { TerrainFootprint } from './types';

export interface FootprintField {
  readonly fp: TerrainFootprint;
  /** World centre of the footprint bounds. */
  readonly cx: number;
  readonly cz: number;
  /** Half-diagonal of the bounds. */
  readonly radius: number;
  readonly deckMin: number;
  readonly deckMax: number;
  /** Metres outside the deck (0 inside). Large beyond the sampled margin. */
  dist(x: number, z: number): number;
  /** Same, low-pass filtered (rounded corners) — for shaping the ground. */
  distSmooth(x: number, z: number): number;
  /** Smoothed deck height of the nearest covered cells. */
  deck(x: number, z: number): number;
  /** 0–1 sky occlusion by the deck (1 deep under it). */
  occl(x: number, z: number): number;
  covered(x: number, z: number): boolean;
}

/** Any non-'.' cell is deck. */
export function footprintFromMap(map: MapDef): TerrainFootprint {
  const cells = new Uint8Array(map.width * map.height);
  for (let z = 0; z < map.height; z++) {
    const row = map.cells[z] ?? '';
    for (let x = 0; x < map.width; x++) cells[z * map.width + x] = (row[x] ?? '.') !== '.' ? 1 : 0;
  }
  return { minX: 0, minZ: 0, maxX: map.width * CELL, maxZ: map.height * CELL, cells };
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    const o = y * w;
    for (let x = -r; x <= r; x++) acc += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc * inv;
      acc += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc * inv;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

export function buildFootprintField(map: MapDef, fpIn?: TerrainFootprint): FootprintField {
  const fp = fpIn ?? footprintFromMap(map);
  const cols = Math.max(1, Math.round((fp.maxX - fp.minX) / CELL));
  const rows = Math.max(1, Math.round((fp.maxZ - fp.minZ) / CELL));
  const M = 120;
  const gx0 = Math.floor(fp.minX - M), gz0 = Math.floor(fp.minZ - M);
  const W = Math.ceil(fp.maxX - fp.minX + 2 * M), H = Math.ceil(fp.maxZ - fp.minZ + 2 * M);
  const dist = new Float32Array(W * H).fill(1e6);
  const deck = new Float32Array(W * H);
  const inside = new Float32Array(W * H);
  let deckMin = Infinity, deckMax = -Infinity, any = false;
  for (let j = 0; j < H; j++) {
    const wz = gz0 + j + 0.5;
    const cz = Math.floor((wz - fp.minZ) / CELL);
    if (cz < 0 || cz >= rows) continue;
    for (let i = 0; i < W; i++) {
      const wx = gx0 + i + 0.5;
      const cxl = Math.floor((wx - fp.minX) / CELL);
      if (cxl < 0 || cxl >= cols) continue;
      if (!fp.cells[cz * cols + cxl]) continue;
      const y = levelAt(map, Math.floor(wx / CELL), Math.floor(wz / CELL)) * LEVEL_H;
      const k = j * W + i;
      dist[k] = 0; deck[k] = y; inside[k] = 1; any = true;
      if (y < deckMin) deckMin = y;
      if (y > deckMax) deckMax = y;
    }
  }
  if (!any) { deckMin = 0; deckMax = 0; }
  // two-pass chamfer distance transform, carrying the nearest deck height
  const D1 = 1, D2 = Math.SQRT2;
  const relax = (k: number, n: number, d: number): void => {
    const nd = dist[n] + d;
    if (nd < dist[k]) { dist[k] = nd; deck[k] = deck[n]; }
  };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    if (i > 0) relax(k, k - 1, D1);
    if (j > 0) relax(k, k - W, D1);
    if (i > 0 && j > 0) relax(k, k - W - 1, D2);
    if (i < W - 1 && j > 0) relax(k, k - W + 1, D2);
  }
  for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
    const k = j * W + i;
    if (i < W - 1) relax(k, k + 1, D1);
    if (j < H - 1) relax(k, k + W, D1);
    if (i < W - 1 && j < H - 1) relax(k, k + W + 1, D2);
    if (i > 0 && j < H - 1) relax(k, k + W - 1, D2);
  }
  const deckS = boxBlur(boxBlur(deck, W, H, 7), W, H, 7);
  // rounded distance (kills the 4 m staircase of diagonal deck edges) for terrain shaping
  const distS = boxBlur(boxBlur(dist, W, H, 4), W, H, 4);
  const occl = boxBlur(boxBlur(inside, W, H, 3), W, H, 3);

  const sample = (arr: Float32Array, x: number, z: number, outside: number): number => {
    const gx = x - gx0 - 0.5, gz = z - gz0 - 0.5;
    if (gx < 0 || gz < 0 || gx >= W - 1 || gz >= H - 1) return outside;
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const k = j * W + i;
    return (arr[k] * (1 - fx) + arr[k + 1] * fx) * (1 - fz) + (arr[k + W] * (1 - fx) + arr[k + W + 1] * fx) * fz;
  };
  const cx = (fp.minX + fp.maxX) / 2, cz = (fp.minZ + fp.maxZ) / 2;
  const mid = (deckMin + deckMax) / 2;
  return {
    fp, cx, cz, deckMin, deckMax,
    radius: Math.hypot(fp.maxX - fp.minX, fp.maxZ - fp.minZ) / 2,
    dist: (x, z) => sample(dist, x, z, 1e6),
    distSmooth: (x, z) => sample(distS, x, z, 1e6),
    deck: (x, z) => sample(deckS, x, z, mid),
    occl: (x, z) => sample(occl, x, z, 0),
    covered: (x, z) => {
      const cxl = Math.floor((x - fp.minX) / CELL), czl = Math.floor((z - fp.minZ) / CELL);
      return cxl >= 0 && czl >= 0 && cxl < cols && czl < rows && fp.cells[czl * cols + cxl] !== 0;
    },
  };
}
