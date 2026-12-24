/**
 * Map analysis: distance fields, ramps, per-entrance route lengths, coverage maps and choke points.
 * Everything honours walkability and the level rule (4-neighbour steps between walkable cells whose
 * levels differ by at most one) — the same rule the sim's flow field and the world builder use.
 *
 * All functions are pure and take a MapDef; the `*Grid` variants take the parsed Grid for callers
 * (validator, generator) that already hold one.
 */
import type { MapDef, Vec2 } from '../core/types';
import { CH, DX4, DZ4, bfs, gridFromMap, hearthIndices, isBuildCode, isWalkCode, toVec, type Grid } from './grid';

/** Default tower reach used for coverage, in cells (≈ 13 m: a short/mid-range tower). */
export const COVERAGE_RANGE = 3.25;
/** Reach of a long-range tower in cells (≈ 26 m: rail / javelin class). */
export const COVERAGE_RANGE_LONG = 6.5;
/** A buildable cell "really covers" the route when at least this many route cells are in reach. */
export const REAL_COVERAGE = 5;

// ───────────────────────────────────────────────────────────── distance fields
/** Steps to the nearest Hearth cell (−1 = unreachable / not walkable). */
export function distanceToHearth(map: MapDef): Int32Array {
  const g = gridFromMap(map);
  return bfs(g, hearthIndices(g));
}

/** Steps to the nearest exit portal (−1 = unreachable / not walkable). */
export function distanceToNearestExit(map: MapDef): Int32Array {
  const g = gridFromMap(map);
  return bfs(g, portalIndices(g, map.exits));
}

/** Steps from an arbitrary set of cells. */
export function distanceFrom(map: MapDef, cells: readonly Vec2[]): Int32Array {
  const g = gridFromMap(map);
  return bfs(g, cells.filter((c) => c.x >= 0 && c.z >= 0 && c.x < g.w && c.z < g.h).map((c) => c.z * g.w + c.x));
}

export function portalIndices(g: Grid, portals: readonly { x: number; z: number }[] | undefined): number[] {
  const out: number[] = [];
  for (const p of portals ?? []) {
    if (Number.isInteger(p.x) && Number.isInteger(p.z) && p.x >= 0 && p.z >= 0 && p.x < g.w && p.z < g.h) out.push(p.z * g.w + p.x);
  }
  return out;
}

// ───────────────────────────────────────────────────────────── ramps
export interface RampInfo {
  x: number;
  z: number;
  /** Unit vector towards the (first) uphill neighbour. */
  dir: Vec2;
  /** Level of the ramp cell and of the neighbour it climbs to. */
  from: number;
  to: number;
  /** The cell is '=' as the contract demands. */
  legal: boolean;
  /** More than one uphill neighbour: the surface is not well defined. */
  ambiguous: boolean;
}

export function findRampsGrid(g: Grid): RampInfo[] {
  const { w, h, cells, levels } = g;
  const out: RampInfo[] = [];
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const i = z * w + x;
      if (!isWalkCode(cells[i])) continue;
      let first = -1;
      let count = 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + DX4[k];
        const nz = z + DZ4[k];
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const j = nz * w + nx;
        if (isWalkCode(cells[j]) && levels[j] === levels[i] + 1) {
          if (first < 0) first = k;
          count++;
        }
      }
      if (first < 0) continue;
      out.push({
        x, z,
        dir: { x: DX4[first], z: DZ4[first] },
        from: levels[i],
        to: levels[i] + 1,
        legal: cells[i] === CH.PATH,
        ambiguous: count > 1,
      });
    }
  }
  return out;
}

/** Every ramp cell (walkable cell with a walkable 4-neighbour exactly one level higher). */
export function findRamps(map: MapDef): RampInfo[] {
  return findRampsGrid(gridFromMap(map));
}

// ───────────────────────────────────────────────────────────── route legs
export interface RouteLeg {
  /** 'A>H' for an entrance leg, 'H>X' for an exit leg. */
  id: string;
  kind: 'in' | 'out';
  portal: string;
  /** Steps (cells walked); −1 when the portal is cut off from the Hearth. */
  length: number;
  /** Cell indices of one canonical shortest path, in walking order (empty when unreachable). */
  cells: number[];
}

/**
 * Walk downhill on a distance field from `start` to distance 0. Ties prefer to keep going straight,
 * which matches how units cross open floor and keeps the canonical route free of needless zig-zags.
 */
function descend(g: Grid, dist: Int32Array, start: number): number[] {
  const path: number[] = [];
  if (start < 0 || dist[start] < 0) return path;
  let i = start;
  let lastK = -1;
  path.push(i);
  while (dist[i] > 0) {
    const x = i % g.w;
    const z = (i / g.w) | 0;
    let best = -1;
    let bestK = -1;
    for (let t = 0; t < 4; t++) {
      const k = lastK >= 0 ? (lastK + t) % 4 : t;
      const nx = x + DX4[k];
      const nz = z + DZ4[k];
      if (nx < 0 || nz < 0 || nx >= g.w || nz >= g.h) continue;
      const j = nz * g.w + nx;
      if (dist[j] !== dist[i] - 1) continue;
      const dl = g.levels[j] - g.levels[i];
      if (dl > 1 || dl < -1) continue;
      best = j;
      bestK = k;
      break;
    }
    if (best < 0) break;
    i = best;
    lastK = bestK;
    path.push(i);
  }
  return path;
}

export function routeLegsGrid(g: Grid, map: Pick<MapDef, 'entrances' | 'exits'>): RouteLeg[] {
  const dH = bfs(g, hearthIndices(g));
  const legs: RouteLeg[] = [];
  for (const e of map.entrances ?? []) {
    const idx = portalIndices(g, [e])[0] ?? -1;
    const len = idx >= 0 ? dH[idx] : -1;
    legs.push({ id: `${e.id}>H`, kind: 'in', portal: e.id, length: len, cells: len >= 0 ? descend(g, dH, idx) : [] });
  }
  for (const x of map.exits ?? []) {
    const idx = portalIndices(g, [x])[0] ?? -1;
    const len = idx >= 0 ? dH[idx] : -1;
    // descend() walks exit → hearth; carriers walk it the other way round.
    legs.push({ id: `H>${x.id}`, kind: 'out', portal: x.id, length: len, cells: len >= 0 ? descend(g, dH, idx).reverse() : [] });
  }
  return legs;
}

/** One leg per entrance (entrance → Hearth) and per exit (Hearth → exit). */
export function routeLegs(map: MapDef): RouteLeg[] {
  return routeLegsGrid(gridFromMap(map), map);
}

export interface EntrancePath {
  id: string;
  x: number;
  z: number;
  /** Steps from the entrance to the Hearth (−1 unreachable). */
  toHearth: number;
  /** Nearest exit from the Hearth and the steps to it (−1 / null when no exit is reachable). */
  exitId: string | null;
  hearthToExit: number;
  /** toHearth + hearthToExit: the full run a core thief has to survive. */
  total: number;
}

/** Path length per entrance, plus the shortest way out for a carrier. */
export function entrancePathLengths(map: MapDef): EntrancePath[] {
  const legs = routeLegs(map);
  let exitId: string | null = null;
  let out = -1;
  for (const l of legs) {
    if (l.kind === 'out' && l.length >= 0 && (out < 0 || l.length < out)) { out = l.length; exitId = l.portal; }
  }
  return (map.entrances ?? []).map((e) => {
    const leg = legs.find((l) => l.kind === 'in' && l.portal === e.id);
    const toHearth = leg ? leg.length : -1;
    return { id: e.id, x: e.x, z: e.z, toHearth, exitId, hearthToExit: out, total: toHearth >= 0 && out >= 0 ? toHearth + out : -1 };
  });
}

// ───────────────────────────────────────────────────────────── usage & coverage
/**
 * How many legs' canonical routes cross each cell (0 for cells no unit walks by default).
 * Open-floor cells that are reachable but off the default route are NOT counted here.
 */
export function routeUsageGrid(g: Grid, legs: readonly RouteLeg[]): Float32Array {
  const usage = new Float32Array(g.w * g.h);
  for (const leg of legs) for (const c of leg.cells) usage[c] += 1;
  return usage;
}

export function routeUsage(map: MapDef): Float32Array {
  const g = gridFromMap(map);
  return routeUsageGrid(g, routeLegsGrid(g, map));
}

export interface CoverageOptions {
  /** Reach in cells, centre to centre (default COVERAGE_RANGE). */
  range?: number;
  /** Weight shared trunks by traffic: a cell used by n legs counts 1 + 0.5·(n−1). Default false. */
  traffic?: boolean;
  /** Weight of open-floor cells that are off the default route (they become route once mazed). Default 0.35. */
  openWeight?: number;
}

/** Per-cell weights used by coverage: route cells 1 (or traffic-weighted), off-route open floor `openWeight`. */
export function coverageWeights(g: Grid, usage: Float32Array, opts: CoverageOptions = {}): Float32Array {
  const openWeight = opts.openWeight ?? 0.35;
  const wts = new Float32Array(g.w * g.h);
  for (let i = 0; i < wts.length; i++) {
    if (usage[i] > 0) wts[i] = opts.traffic ? 1 + 0.5 * (usage[i] - 1) : 1;
    else if (g.cells[i] === CH.OPEN) wts[i] = openWeight;
  }
  return wts;
}

/**
 * Sum of `weights` within `range` cells of every cell selected by `candidate` (others 0).
 * The generator calls this for cells that are not buildable yet.
 */
export function coverageField(g: Grid, weights: Float32Array, range: number, candidate: (i: number) => boolean): Float32Array {
  const { w, h } = g;
  const out = new Float32Array(w * h);
  const r = Math.ceil(range);
  const r2 = range * range;
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const i = z * w + x;
      if (!candidate(i)) continue;
      let sum = 0;
      for (let dz = -r; dz <= r; dz++) {
        const nz = z + dz;
        if (nz < 0 || nz >= h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w || dx * dx + dz * dz > r2) continue;
          sum += weights[nz * w + nx];
        }
      }
      out[i] = sum;
    }
  }
  return out;
}

/**
 * Coverage map: for every buildable cell ('B' or 'o'), how many route cells a tower standing there
 * can reach within `range`. Non-buildable cells are 0. Used for pad placement and auto-building.
 */
export function coverageMap(map: MapDef, opts: CoverageOptions = {}): Float32Array {
  const g = gridFromMap(map);
  const usage = routeUsageGrid(g, routeLegsGrid(g, map));
  return coverageField(g, coverageWeights(g, usage, opts), opts.range ?? COVERAGE_RANGE, (i) => isBuildCode(g.cells[i]));
}

// ───────────────────────────────────────────────────────────── chokes
export interface ChokeSegment {
  /** Cells of the segment in scan order. */
  cells: Vec2[];
  /** Middle cell — a good anchor for "build near the choke". */
  center: Vec2;
  /** Legs (RouteLeg.id) that cannot avoid this segment. */
  legs: string[];
  /** legs.length / total legs: 1 means every unit in and every carrier out must come through here. */
  traffic: number;
  length: number;
  /** Contains open floor (the choke can be reshaped by mazing around it, never built on). */
  open: boolean;
}

/**
 * Cells whose removal cuts a portal off from the Hearth, with the set of portals they cut, as a bit
 * mask over `legs` order. Only cells in `candidates` are tested (one BFS each).
 */
export function mandatoryMasks(g: Grid, legs: readonly RouteLeg[], candidates: Iterable<number>): Map<number, number> {
  const hearth = hearthIndices(g);
  const hset = new Set(hearth);
  const ends = legs.map((l) => (l.cells.length ? (l.kind === 'in' ? l.cells[0] : l.cells[l.cells.length - 1]) : -1));
  const out = new Map<number, number>();
  for (const c of candidates) {
    if (out.has(c) || hset.has(c)) continue;
    const d = bfs(g, hearth, c);
    let mask = 0;
    for (let k = 0; k < legs.length; k++) {
      const e = ends[k];
      if (e >= 0 && (e === c || d[e] < 0)) mask |= 1 << k;
    }
    out.set(c, mask);
  }
  return out;
}

/**
 * Choke detection. A cell is a choke for a leg when that leg cannot avoid it (removing the cell cuts
 * the portal off from the Hearth). Adjacent chokes with the same leg set are merged into segments,
 * ordered by traffic (shared trunks first), then by shortness (tight chokes first).
 */
export function findChokes(map: MapDef): ChokeSegment[] {
  const g = gridFromMap(map);
  const legs = routeLegsGrid(g, map).filter((l) => l.length >= 0);
  if (!legs.length) return [];
  const candidates = new Set<number>();
  for (const l of legs) for (const c of l.cells) candidates.add(c);
  const masks = mandatoryMasks(g, legs, candidates);
  const seen = new Set<number>();
  const segments: ChokeSegment[] = [];
  for (const [start, mask] of masks) {
    if (!mask || seen.has(start)) continue;
    const group: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const i = stack.pop() as number;
      group.push(i);
      const x = i % g.w;
      const z = (i / g.w) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + DX4[k];
        const nz = z + DZ4[k];
        if (nx < 0 || nz < 0 || nx >= g.w || nz >= g.h) continue;
        const j = nz * g.w + nx;
        if (!seen.has(j) && masks.get(j) === mask) { seen.add(j); stack.push(j); }
      }
    }
    group.sort((a, b) => a - b);
    // order along the first leg that uses the segment so `center` is the walking midpoint
    const lead = legs.find((_, k) => mask & (1 << k)) as RouteLeg;
    const order = new Map<number, number>();
    lead.cells.forEach((c, n) => order.set(c, n));
    const along = group.slice().sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    segments.push({
      cells: group.map((i) => toVec(g, i)),
      center: toVec(g, along[along.length >> 1]),
      legs: legs.filter((_, k) => mask & (1 << k)).map((l) => l.id),
      traffic: legs.filter((_, k) => mask & (1 << k)).length / legs.length,
      length: group.length,
      open: group.some((i) => g.cells[i] === CH.OPEN),
    });
  }
  segments.sort((a, b) => b.traffic - a.traffic || a.length - b.length || a.center.z - b.center.z || a.center.x - b.center.x);
  return segments;
}

// ───────────────────────────────────────────────────────────── bundle
export interface MapAnalysis {
  distHearth: Int32Array;
  distExit: Int32Array;
  ramps: RampInfo[];
  legs: RouteLeg[];
  entrances: EntrancePath[];
  usage: Float32Array;
  coverage: Float32Array;
  coverageLong: Float32Array;
  chokes: ChokeSegment[];
}

/** Everything at once (the pieces are cheap; chokes cost one BFS per route cell). */
export function analyseMap(map: MapDef): MapAnalysis {
  const g = gridFromMap(map);
  const legs = routeLegsGrid(g, map);
  const usage = routeUsageGrid(g, legs);
  const wts = coverageWeights(g, usage);
  const buildable = (i: number): boolean => isBuildCode(g.cells[i]);
  return {
    distHearth: bfs(g, hearthIndices(g)),
    distExit: bfs(g, portalIndices(g, map.exits)),
    ramps: findRampsGrid(g),
    legs,
    entrances: entrancePathLengths(map),
    usage,
    coverage: coverageField(g, wts, COVERAGE_RANGE, buildable),
    coverageLong: coverageField(g, wts, COVERAGE_RANGE_LONG, buildable),
    chokes: findChokes(map),
  };
}
