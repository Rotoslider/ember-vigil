/**
 * Elevation plateaus with proper ramps.
 *
 * Levels are assigned per connected piece of the walkable graph: the route is cut at "ramp sites"
 * (the middle of a straight four-cell run of '=' with nothing walkable alongside), the pieces get
 * levels that differ by at most one across each cut, and the lower cell of every cut becomes the
 * ramp. Because pieces only ever touch at cuts, the result is legal by construction: ramp cells are
 * '=', never ambiguous, and open fields / the Hearth stay flat. Everything else (pads, structures,
 * terrain) takes the level of the nearest walkable cell, which makes plateaus follow the lanes.
 */
import type { Rng } from '../core/util';
import { findRampsGrid } from './analysis';
import { CH, DX4, DZ4, DX8, DZ8, bfs, hearthIndices, isWalkCode, type Grid } from './grid';

export const ELEVATION_STYLES = ['flat', 'citadel', 'basin', 'shelf', 'mesa'] as const;
/**
 * flat — no elevation · citadel — the Hearth on the high ground, the road climbs to it ·
 * basin — the Hearth in a pit, the road descends · shelf — one side of the map is a raised shelf ·
 * mesa — a raised table in the middle of the map.
 */
export type ElevationStyle = (typeof ELEVATION_STYLES)[number];

interface Cut { a: number; b: number }

const isPath = (g: Grid, x: number, z: number): boolean => x >= 0 && z >= 0 && x < g.w && z < g.h && g.cells[z * g.w + x] === CH.PATH;
const isWalk = (g: Grid, x: number, z: number): boolean => x >= 0 && z >= 0 && x < g.w && z < g.h && isWalkCode(g.cells[z * g.w + x]);

/** Is the link between cell a and its neighbour in direction k (1 = E, 2 = S) a legal ramp site? */
function validCut(g: Grid, a: number, k: 1 | 2): boolean {
  const x = a % g.w;
  const z = (a / g.w) | 0;
  const dx = DX4[k];
  const dz = DZ4[k];
  for (let t = -1; t <= 2; t++) if (!isPath(g, x + dx * t, z + dz * t)) return false;
  // nothing walkable beside the two middle cells
  for (let t = 0; t <= 1; t++) {
    const cx = x + dx * t;
    const cz = z + dz * t;
    if (isWalk(g, cx + dz, cz + dx) || isWalk(g, cx - dz, cz - dx)) return false;
  }
  return true;
}

const cutKey = (g: Grid, a: number, b: number): number => Math.min(a, b) * g.w * g.h + Math.max(a, b);

function find(parent: Int32Array, i: number): number {
  while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
  return i;
}

/** Give every walkable cell a level from its piece; returns false (and leaves levels 0) when flat. */
function applyCuts(g: Grid, cuts: Cut[], wish: (cells: number[], depth: number, maxDepth: number) => number): boolean {
  const n = g.w * g.h;
  const cutSet = new Set(cuts.map((c) => cutKey(g, c.a, c.b)));
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  for (let i = 0; i < n; i++) {
    if (!isWalkCode(g.cells[i])) continue;
    const x = i % g.w;
    for (const j of [x + 1 < g.w ? i + 1 : -1, i + g.w < n ? i + g.w : -1]) {
      if (j < 0 || !isWalkCode(g.cells[j]) || cutSet.has(cutKey(g, i, j))) continue;
      parent[find(parent, i)] = find(parent, j);
    }
  }
  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    if (!isWalkCode(g.cells[i])) continue;
    const r = find(parent, i);
    const list = members.get(r);
    if (list) list.push(i); else members.set(r, [i]);
  }
  if (members.size < 2) return false;
  const edges = cuts.map((c) => [find(parent, c.a), find(parent, c.b)] as const).filter(([p, q]) => p !== q);
  // depth of every piece from the Hearth's piece
  const hearth = hearthIndices(g);
  if (!hearth.length) return false;
  const root = find(parent, hearth[0]);
  const depth = new Map<number, number>([[root, 0]]);
  const queue = [root];
  for (let h = 0; h < queue.length; h++) {
    const p = queue[h];
    for (const [u, v] of edges) {
      const q = u === p ? v : v === p ? u : -1;
      if (q >= 0 && !depth.has(q)) { depth.set(q, (depth.get(p) as number) + 1); queue.push(q); }
    }
  }
  let maxDepth = 0;
  for (const d of depth.values()) maxDepth = Math.max(maxDepth, d);
  const level = new Map<number, number>();
  for (const [r, cells] of members) level.set(r, Math.max(0, Math.round(wish(cells, depth.get(r) ?? 0, maxDepth))));
  // tiny pieces (a lane clipping the corner of a plateau) adopt their biggest neighbour's level
  for (const [r, cells] of members) {
    if (cells.length >= 6) continue;
    let best = -1;
    for (const [u, v] of edges) {
      const q = u === r ? v : v === r ? u : -1;
      if (q >= 0 && (best < 0 || (members.get(q) as number[]).length > (members.get(best) as number[]).length)) best = q;
    }
    if (best >= 0) level.set(r, level.get(best) as number);
  }
  // neighbours across a cut may differ by one level at most
  for (let pass = 0, changed = true; changed && pass < 64; pass++) {
    changed = false;
    for (const [u, v] of edges) {
      const lu = level.get(u) as number;
      const lv = level.get(v) as number;
      if (lu > lv + 1) { level.set(u, lv + 1); changed = true; }
      else if (lv > lu + 1) { level.set(v, lu + 1); changed = true; }
    }
  }
  let lo = 9;
  let hi = 0;
  for (const l of level.values()) { lo = Math.min(lo, l); hi = Math.max(hi, l); }
  if (hi === lo) return false;
  for (const [r, cells] of members) for (const c of cells) g.levels[c] = Math.min(9, (level.get(r) as number) - lo);
  return true;
}

/** Contour cuts: every link from distance T−1 to T must be a legal ramp site, else null. */
function contour(g: Grid, dH: Int32Array, T: number): Cut[] | null {
  const out: Cut[] = [];
  for (let b = 0; b < dH.length; b++) {
    if (dH[b] !== T) continue;
    const x = b % g.w;
    const z = (b / g.w) | 0;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX4[k];
      const nz = z + DZ4[k];
      if (nx < 0 || nz < 0 || nx >= g.w || nz >= g.h) continue;
      const a = nz * g.w + nx;
      if (dH[a] !== T - 1) continue;
      // validCut wants the west / north cell of the pair and an E or S pointing link
      if (!validCut(g, Math.min(a, b), k === 1 || k === 3 ? 1 : 2)) return null;
      out.push({ a, b });
    }
  }
  return out.length ? out : null;
}

function distanceCuts(g: Grid, steps: number, rng: Rng): Cut[] {
  const dH = bfs(g, hearthIndices(g));
  let maxD = 0;
  for (let i = 0; i < dH.length; i++) maxD = Math.max(maxD, dH[i]);
  const cuts: Cut[] = [];
  const taken: number[] = [];
  for (let k = 1; k <= steps; k++) {
    const base = Math.round((maxD * k) / (steps + 1) * rng.range(0.85, 1.15));
    for (let off = 0; off <= 6; off++) {
      let done = false;
      for (const T of off === 0 ? [base] : [base + off, base - off]) {
        if (T < 5 || T > maxD - 3 || taken.some((t) => Math.abs(t - T) < 6)) continue;
        const c = contour(g, dH, T);
        if (!c) continue;
        cuts.push(...c);
        taken.push(T);
        done = true;
        break;
      }
      if (done) break;
    }
  }
  return cuts;
}

interface Plan { cuts: Cut[]; field: Float32Array; score: number }

/** Spatial plateaus: a level function over the map; the route is cut where it crosses a boundary. */
function spatialPlan(g: Grid, style: 'shelf' | 'mesa', steps: number, rng: Rng): Plan | null {
  const { w, h } = g;
  let best: Plan | null = null;
  let walkable = 0;
  for (let i = 0; i < g.cells.length; i++) if (isWalkCode(g.cells[i])) walkable++;
  for (let attempt = 0; attempt < 16; attempt++) {
    const field = new Float32Array(w * h);
    const phase = rng.range(0, 6.28);
    const freq = rng.range(0.25, 0.5);
    const amp = rng.range(0, 1.4);
    if (style === 'shelf') {
      const ang = (rng.int(0, 7) * Math.PI) / 4 + rng.range(-0.2, 0.2);
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      const reach = (Math.abs(nx) * w + Math.abs(nz) * h) / 2;
      const t1 = reach * rng.range(-0.3, 0.25);
      const t2 = t1 + reach * rng.range(0.35, 0.55);
      for (let z = 0; z < h; z++) {
        for (let x = 0; x < w; x++) {
          const p = (x - w / 2) * nx + (z - h / 2) * nz + amp * Math.sin(((x * -nz + z * nx) * freq) + phase);
          field[z * w + x] = (p > t1 ? 1 : 0) + (steps >= 2 && p > t2 ? 1 : 0);
        }
      }
    } else {
      const cx = w * rng.range(0.3, 0.7);
      const cz = h * rng.range(0.3, 0.7);
      const rx = w * rng.range(0.22, 0.36);
      const rz = h * rng.range(0.24, 0.4);
      for (let z = 0; z < h; z++) {
        for (let x = 0; x < w; x++) {
          const r = Math.hypot((x - cx) / rx, (z - cz) / rz) + (amp * 0.08) * Math.sin(Math.atan2(z - cz, x - cx) * 3 + phase);
          field[z * w + x] = (r < 1 ? 1 : 0) + (steps >= 2 && r < 0.5 ? 1 : 0);
        }
      }
    }
    const cuts: Cut[] = [];
    let invalid = 0;
    let high = 0;
    for (let i = 0; i < g.cells.length; i++) {
      if (!isWalkCode(g.cells[i])) continue;
      if (field[i] > 0) high++;
      const x = i % w;
      for (const [j, k] of [[x + 1 < w ? i + 1 : -1, 1], [i + w < w * h ? i + w : -1, 2]] as Array<[number, 1 | 2]>) {
        if (j < 0 || !isWalkCode(g.cells[j]) || field[i] === field[j]) continue;
        if (validCut(g, i, k)) cuts.push({ a: i, b: j }); else invalid++;
      }
    }
    if (!cuts.length) continue;
    const share = high / Math.max(1, walkable);
    const balance = Math.min(share, 1 - share);
    if (balance < 0.12) continue;
    const score = balance * 4 - invalid * 1.5 - Math.max(0, cuts.length - 4) * 0.4 + rng.next() * 0.3;
    if (!best || score > best.score) best = { cuts, field, score };
  }
  return best;
}

/** Levels for every non-walkable cell: copy the nearest walkable cell, then soften stray corners. */
function spreadLevels(g: Grid): void {
  const { w, h } = g;
  const n = w * h;
  const dist = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let tail = 0;
  for (let i = 0; i < n; i++) if (isWalkCode(g.cells[i])) { dist[i] = 0; queue[tail++] = i; }
  if (!tail) return;
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    const x = i % w;
    const z = (i / w) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const nz = z + DZ8[k];
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const j = nz * w + nx;
      if (dist[j] >= 0) continue;
      dist[j] = dist[i] + 1;
      g.levels[j] = g.levels[i];
      queue[tail++] = j;
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const next = g.levels.slice();
    for (let z = 0; z < h; z++) {
      for (let x = 0; x < w; x++) {
        const i = z * w + x;
        if (dist[i] < 2) continue;
        const votes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        votes[g.levels[i]] += 1.5;
        for (let k = 0; k < 8; k++) {
          const nx = x + DX8[k];
          const nz = z + DZ8[k];
          if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
          votes[g.levels[nz * w + nx]]++;
        }
        let bestL = g.levels[i];
        for (let l = 0; l < 10; l++) if (votes[l] > votes[bestL]) bestL = l;
        next[i] = bestL;
      }
    }
    g.levels.set(next);
  }
}

export interface ElevationResult {
  style: ElevationStyle;
  maxLevel: number;
  ramps: number;
}

/**
 * Assign levels to the whole grid. Falls back style by style (spatial → citadel → flat) when the
 * route offers no legal ramp site where the style wants one.
 */
export function applyElevation(g: Grid, style: ElevationStyle, steps: number, rng: Rng): ElevationResult {
  g.levels.fill(0);
  const flat: ElevationResult = { style: 'flat', maxLevel: 0, ramps: 0 };
  if (style === 'flat' || steps <= 0) return flat;
  const order: ElevationStyle[] = style === 'shelf' || style === 'mesa' ? [style, rng.chance(0.5) ? 'citadel' : 'basin'] : [style];
  for (const st of order) {
    g.levels.fill(0);
    let ok = false;
    if (st === 'shelf' || st === 'mesa') {
      const plan = spatialPlan(g, st, Math.min(2, steps), rng);
      if (plan) {
        ok = applyCuts(g, plan.cuts, (cells) => {
          let sum = 0;
          for (const c of cells) sum += plan.field[c];
          return sum / cells.length;
        });
      }
    } else {
      const cuts = distanceCuts(g, steps, rng);
      if (cuts.length) ok = applyCuts(g, cuts, (_cells, depth, maxDepth) => (st === 'citadel' ? maxDepth - depth : depth));
    }
    if (!ok) continue;
    // belt and braces: the construction should be legal, but never ship a bad ramp
    const ramps = findRampsGrid(g);
    const dH = bfs(g, hearthIndices(g));
    let cutOff = false;
    for (let i = 0; i < dH.length; i++) if (isWalkCode(g.cells[i]) && dH[i] < 0) { cutOff = true; break; }
    if (cutOff || ramps.some((r) => !r.legal || r.ambiguous)) continue;
    spreadLevels(g);
    let maxLevel = 0;
    for (let i = 0; i < g.levels.length; i++) maxLevel = Math.max(maxLevel, g.levels[i]);
    return { style: st, maxLevel, ramps: ramps.length };
  }
  g.levels.fill(0);
  return flat;
}
