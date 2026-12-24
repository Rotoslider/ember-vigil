/**
 * The bot's picture of the map: where the Chorus walks and flies. Routes come from the sim's public
 * path previews; the small path-finder here only answers "what if I blocked these cells?" (mazing),
 * the way a player pictures it before placing a tower.
 */
import { CELL, cellAt, levelAt } from '../../core/types';
import type { MapDef } from '../../core/types';
import { ENEMIES } from '../../data';
import type { Sim } from '../sim';

/** Route samples on the way out count for less: only what already reached the Hearth walks them. */
const EXIT_WEIGHT = 0.45;

const burrow = ENEMIES.burrower.abilities.find((a) => a.type === 'burrow');
const SURFACE_CELLS = burrow?.type === 'burrow' ? burrow.surfaceCells : 5;

export interface Lane { id: string; air: boolean; }

/** Flat arrays of route samples of every lane (a road shared by two lanes appears once per lane). */
export interface Routes {
  lanes: Lane[];
  n: number;
  x: Float32Array;
  z: Float32Array;
  /** Metres of route this sample stands for × importance. */
  w: Float32Array;
  lane: Uint8Array;
  /** 1 where burrowers walk in the open: the last cells before the Hearth and the whole way out. */
  open: Uint8Array;
}

type Pt = { x: number; z: number };

export function buildRoutes(map: MapDef, ground: { id: string; path: Pt[] }[], exit: Pt[]): Routes {
  const lanes: Lane[] = [];
  const x: number[] = [];
  const z: number[] = [];
  const w: number[] = [];
  const lane: number[] = [];
  const open: number[] = [];
  const addPath = (path: Pt[], l: number, weight: number, out: boolean): void => {
    for (let i = 0; i < path.length; i++) {
      const a = path[Math.max(0, i - 1)];
      const b = path[Math.min(path.length - 1, i + 1)];
      x.push(path[i].x);
      z.push(path[i].z);
      w.push(weight * 0.5 * (Math.hypot(path[i].x - a.x, path[i].z - a.z) + Math.hypot(b.x - path[i].x, b.z - path[i].z)));
      lane.push(l);
      open.push(out || i >= path.length - 1 - SURFACE_CELLS ? 1 : 0);
    }
  };
  for (const g of ground) {
    lanes.push({ id: g.id, air: false });
    addPath(g.path, lanes.length - 1, 1, false);
    addPath(exit, lanes.length - 1, EXIT_WEIGHT, true);
  }
  const hx = (map.hearth.x + 0.5) * CELL;
  const hz = (map.hearth.z + 0.5) * CELL;
  for (const a of map.airLanes ?? []) {
    lanes.push({ id: a.id, air: true });
    // resample the polyline every CELL metres; everything after the closest pass to the Hearth is "out"
    const pts: Pt[] = [];
    for (let i = 0; i + 1 < a.points.length; i++) {
      const p = a.points[i];
      const q = a.points[i + 1];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const steps = Math.max(1, Math.round(len));
      for (let k = 0; k < steps; k++) pts.push({ x: (p.x + ((q.x - p.x) * k) / steps + 0.5) * CELL, z: (p.z + ((q.z - p.z) * k) / steps + 0.5) * CELL });
    }
    let near = 0;
    let nd = Infinity;
    pts.forEach((p, i) => {
      const d = Math.hypot(p.x - hx, p.z - hz);
      if (d < nd) { nd = d; near = i; }
    });
    addPath(pts.slice(0, near + 1), lanes.length - 1, 1, false);
    addPath(pts.slice(near), lanes.length - 1, EXIT_WEIGHT, true);
  }
  return { lanes, n: x.length, x: Float32Array.from(x), z: Float32Array.from(z), w: Float32Array.from(w), lane: Uint8Array.from(lane), open: Uint8Array.from(open) };
}

export function currentRoutes(sim: Sim): Routes {
  const map = sim.options.map;
  return buildRoutes(map, map.entrances.map((e) => ({ id: e.id, path: sim.pathPreview(e.id) })), sim.exitPreview());
}

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];

/** Shortest-path imagination over the walkable grid with a set of blocked cells. */
export class PathSketch {
  readonly w: number;
  readonly h: number;
  private readonly walk: Uint8Array;
  private readonly level: Uint8Array;
  private readonly hearth: number[] = [];
  private readonly dist: Float32Array;
  private readonly next: Int32Array;
  private readonly inQueue: Uint8Array;

  constructor(private readonly map: MapDef) {
    this.w = map.width;
    this.h = map.height;
    const n = this.w * this.h;
    this.walk = new Uint8Array(n);
    this.level = new Uint8Array(n);
    this.dist = new Float32Array(n);
    this.next = new Int32Array(n);
    this.inQueue = new Uint8Array(n);
    for (let z = 0; z < this.h; z++) {
      for (let x = 0; x < this.w; x++) {
        const c = cellAt(map, x, z);
        const i = z * this.w + x;
        this.walk[i] = c === '.' || c === '#' || c === 'B' ? 0 : 1;
        this.level[i] = levelAt(map, x, z);
        if (c === 'H') this.hearth.push(i);
      }
    }
    if (!this.hearth.length) this.hearth.push(map.hearth.z * this.w + map.hearth.x);
  }

  /** Total route length (cells) entrance → Hearth over all entrances; Infinity when one is cut off. */
  length(blocked: Uint8Array): number {
    this.flood(this.hearth, blocked);
    let sum = 0;
    for (const e of this.map.entrances) sum += this.dist[e.z * this.w + e.x];
    return sum;
  }

  /** Routes with `blocked` in place (call after a finite length()). */
  routes(blocked: Uint8Array): Routes {
    const { map, w } = this;
    this.flood(this.hearth, blocked);
    const ground = map.entrances.map((e) => ({ id: e.id, path: this.trace(e.z * w + e.x) }));
    this.flood(map.exits.map((e) => e.z * w + e.x), blocked);
    return buildRoutes(map, ground, this.trace(this.hearth[0]));
  }

  private trace(from: number): Pt[] {
    const out: Pt[] = [];
    if (!(this.dist[from] < Infinity)) return out;
    for (let c = from, guard = 0; c >= 0 && guard <= this.w * this.h; c = this.next[c], guard++) {
      out.push({ x: ((c % this.w) + 0.5) * CELL, z: (Math.floor(c / this.w) + 0.5) * CELL });
    }
    return out;
  }

  private flood(goals: number[], blocked: Uint8Array): void {
    const { dist, next, walk, level, inQueue, w, h } = this;
    dist.fill(Infinity);
    next.fill(-1);
    const pass = (c: number): boolean => walk[c] === 1 && blocked[c] === 0;
    const queue: number[] = [];
    for (const g of goals) if (pass(g)) { dist[g] = 0; queue.push(g); inQueue[g] = 1; }
    for (let head = 0; head < queue.length; head++) {
      const c = queue[head];
      inQueue[c] = 0;
      const x = c % w;
      const z = (c / w) | 0;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX[k];
        const nz = z + DZ[k];
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const j = nz * w + nx;
        if (!pass(j)) continue;
        if (k < 4) {
          if (Math.abs(level[j] - level[c]) > 1) continue;
        } else {
          const a = z * w + nx;
          const b = nz * w + x;
          if (!pass(a) || !pass(b) || level[j] !== level[c] || level[a] !== level[c] || level[b] !== level[c]) continue;
        }
        const nd = dist[c] + (k < 4 ? 1 : Math.SQRT2);
        if (nd < dist[j] - 1e-4) {
          dist[j] = nd;
          next[j] = c;
          if (!inQueue[j]) { inQueue[j] = 1; queue.push(j); }
        }
      }
    }
  }
}

/** A set of floor cells that, once all built on, force a long detour. */
export interface MazePlan { cells: number[]; before: number; after: number }

/**
 * Look for a wall pattern on the open floor: combs of parallel walls with alternating gaps, both
 * orientations, several spacings and offsets, per connected patch of floor. Returns the pattern with
 * the most added walk per tower, or null when the floor cannot lengthen the route worthwhile.
 */
export function planMaze(map: MapDef, sketch: PathSketch, blockedNow: Uint8Array, maxCells: number): MazePlan | null {
  const w = map.width;
  const before = sketch.length(blockedNow);
  if (!(before < Infinity)) return null;
  let best: MazePlan | null = null;
  let bestScore = 0;
  const blocked = new Uint8Array(blockedNow.length);
  for (const patch of floorPatches(map)) {
    let x0 = Infinity, x1 = -1, z0 = Infinity, z1 = -1;
    for (const c of patch) {
      const x = c % w;
      const z = (c / w) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    const inPatch = new Set(patch);
    for (const vertical of [true, false]) {
      const a0 = vertical ? x0 : z0;
      const a1 = vertical ? x1 : z1;
      for (const pitch of [2, 3]) {
        for (let off = 0; off < pitch; off++) {
          for (const flip of [0, 1]) {
            const cells: number[] = [];
            let row = 0;
            for (let a = a0 + off; a <= a1; a += pitch, row++) {
              const line = patch.filter((c) => (vertical ? c % w : (c / w) | 0) === a).sort((p, q) => p - q);
              if (line.length < 2) continue;
              const gapAtStart = (row + flip) % 2 === 0;
              // the gap is a cell of the patch at one end; the rest of the line is wall
              for (let i = 0; i < line.length; i++) {
                if (gapAtStart ? i === 0 : i === line.length - 1) continue;
                cells.push(line[i]);
              }
            }
            const todo = cells.filter((c) => inPatch.has(c) && !blockedNow[c]);
            if (!todo.length || todo.length > maxCells) continue;
            blocked.set(blockedNow);
            for (const c of todo) blocked[c] = 1;
            const after = sketch.length(blocked);
            if (!(after < Infinity)) continue;
            const score = (after - before) / (todo.length + 3);
            if (after - before >= 4 && score > bestScore) {
              bestScore = score;
              best = { cells: todo, before, after };
            }
          }
        }
      }
    }
  }
  return best && prune(best, sketch, blockedNow);
}

/** Drop walls that do not contribute to the detour. */
function prune(plan: MazePlan, sketch: PathSketch, blockedNow: Uint8Array): MazePlan {
  const blocked = new Uint8Array(blockedNow);
  for (const c of plan.cells) blocked[c] = 1;
  const keep: number[] = [];
  for (const c of plan.cells) {
    blocked[c] = 0;
    if (sketch.length(blocked) < plan.after - 1e-3) {
      blocked[c] = 1;
      keep.push(c);
    }
  }
  return { ...plan, cells: keep, after: sketch.length(blocked) };
}

function floorPatches(map: MapDef): number[][] {
  const w = map.width;
  const seen = new Set<number>();
  const out: number[][] = [];
  for (let z = 0; z < map.height; z++) {
    for (let x = 0; x < w; x++) {
      if (cellAt(map, x, z) !== 'o' || seen.has(z * w + x)) continue;
      const patch = [z * w + x];
      seen.add(patch[0]);
      for (let i = 0; i < patch.length; i++) {
        const cx = patch[i] % w;
        const cz = (patch[i] / w) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = cx + DX[k];
          const nz = cz + DZ[k];
          const j = nz * w + nx;
          if (cellAt(map, nx, nz) !== 'o' || seen.has(j)) continue;
          seen.add(j);
          patch.push(j);
        }
      }
      if (patch.length >= 6) out.push(patch);
    }
  }
  return out;
}
