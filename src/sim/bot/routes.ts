/**
 * The bot's picture of the map: where the Chorus walks and flies. Routes come from the sim's public
 * path previews; the small path-finder here only answers "what if I blocked these cells?" (mazing),
 * the way a player pictures it before placing a tower.
 */
import { CELL, cellAt, isWalkableChar, levelAt } from '../../core/types';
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

  /** Cells the entrances' routes use with `blocked` in place. */
  walkCells(blocked: Uint8Array): number[] {
    this.flood(this.hearth, blocked);
    const out: number[] = [];
    for (const e of this.map.entrances) {
      for (let c = e.z * this.w + e.x, guard = 0; c >= 0 && guard <= this.w * this.h; c = this.next[c], guard++) out.push(c);
    }
    return out;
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

const WALL_LENGTHS = [1, 2, 4, 6];

/**
 * Look for walls on the open floor that lengthen the walk. Greedy, like a player thinks: put a straight wall
 * across the current route, see where they would go now, put the next wall there. Every step keeps the wall
 * with the most added walk per tower; the plan ends when walls stop paying or `maxCells` are used.
 */
export function planMaze(map: MapDef, sketch: PathSketch, blockedNow: Uint8Array, maxCells: number): MazePlan | null {
  const w = map.width;
  const before = sketch.length(blockedNow);
  if (!(before < Infinity)) return null;
  const blocked = new Uint8Array(blockedNow);
  const isFloor = (x: number, z: number): boolean => cellAt(map, x, z) === 'o' && !blocked[z * w + x] && !isRampFoot(map, x, z);
  const cells: number[] = [];
  let now = before;
  while (cells.length < maxCells) {
    let best: number[] | null = null;
    let bestGain = 0;
    let bestAfter = 0;
    const tried = new Set<string>();
    for (const c of new Set(sketch.walkCells(blocked))) {
      const cx = c % w;
      const cz = (c / w) | 0;
      if (!isFloor(cx, cz)) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        for (const len of WALL_LENGTHS) {
          if (cells.length + len > maxCells) continue;
          for (let back = 0; back < len; back += len > 2 ? 2 : 1) {
            const x0 = cx - dx * back;
            const z0 = cz - dz * back;
            const key = `${x0},${z0},${dx},${len}`;
            if (tried.has(key)) continue;
            tried.add(key);
            const wall: number[] = [];
            for (let i = 0; i < len && isFloor(x0 + dx * i, z0 + dz * i); i++) wall.push((z0 + dz * i) * w + x0 + dx * i);
            if (wall.length < len) continue;
            for (const v of wall) blocked[v] = 1;
            const after = sketch.length(blocked);
            for (const v of wall) blocked[v] = 0;
            const gain = after < Infinity ? (after - now) / (len + 0.5) : 0;
            if (gain > bestGain) { bestGain = gain; best = wall; bestAfter = after; }
          }
        }
      }
    }
    if (!best || bestGain < 0.45) break;
    for (const v of best) blocked[v] = 1;
    cells.push(...best);
    now = bestAfter;
  }
  if (now - before < 3) return null;
  return prune({ cells, before, after: now }, sketch, blockedNow);
}

/** The sim refuses towers on the low cell of a ramp. */
function isRampFoot(map: MapDef, x: number, z: number): boolean {
  const l = levelAt(map, x, z);
  for (let k = 0; k < 4; k++) if (isWalkableChar(cellAt(map, x + DX[k], z + DZ[k])) && levelAt(map, x + DX[k], z + DZ[k]) === l + 1) return true;
  return false;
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
