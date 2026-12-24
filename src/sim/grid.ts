/**
 * Grid, elevation and flow-field pathing.
 *
 * Connectivity (ARCHITECTURE.md): 8-neighbour moves over passable cells. Orthogonal neighbours are
 * linked when their levels differ by at most one (the lower one is then a ramp cell). Diagonal
 * moves never cut corners: both orthogonal cells must be passable and all four cells level.
 * Fields are Dijkstra distance maps (in cells) from a goal set, with a `next` pointer per cell.
 */
import { CELL, LEVEL_H } from '../core/types';
import type { CellChar, MapDef } from '../core/types';

export interface FlowField {
  /** Distance to the goal in cells (Infinity = unreachable). */
  dist: Float32Array;
  /** Cell index to step to (−1 at a goal or when unreachable). */
  next: Int32Array;
}

export interface Portal {
  id: string;
  cell: number;
  cx: number;
  cz: number;
  /** World centre of the portal cell. */
  x: number;
  z: number;
  /** Unit vector pointing outward (where enemies come from / leave to). */
  dirX: number;
  dirZ: number;
}

export interface LanePath {
  id: string;
  /** World-space polyline. */
  xs: number[];
  zs: number[];
  /** Cumulative length at each vertex. */
  cum: number[];
  length: number;
  /** Arc length of the point where flyers reach the Hearth. */
  hearthS: number;
}

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const SQRT2 = Math.SQRT2;

const isWalk = (c: string): boolean => c === '=' || c === 'o' || c === 'H' || c === 'E' || c === 'X' || c === 'G';

export class Grid {
  readonly w: number;
  readonly h: number;
  readonly n: number;
  readonly walk: Uint8Array;
  readonly buildable: Uint8Array;
  readonly level: Uint8Array;
  /** Direction index (0:+x 1:−x 2:+z 3:−z) of the higher neighbour for ramp cells, −1 otherwise. */
  readonly ramp: Int8Array;
  /** 1 where a tower stands on a walkable cell. */
  readonly blocked: Uint8Array;
  /** Tower id standing on the cell (0 = none), pads included. */
  readonly towerAt: Int32Array;
  readonly isHearth: Uint8Array;
  readonly hearthCells: number[] = [];
  readonly exitCells: number[] = [];
  readonly entrances: Portal[] = [];
  readonly exits: Portal[] = [];
  readonly lanes: LanePath[] = [];
  readonly hearthX: number;
  readonly hearthY: number;
  readonly hearthZ: number;

  readonly toHearth: FlowField;
  readonly toExit: FlowField;
  /** Fields ignoring towers (burrowers, cores stranded in a walled-off pocket). */
  readonly toHearthStatic: FlowField;
  readonly toExitStatic: FlowField;
  private readonly scratch: FlowField;
  private readonly heap: Int32Array;
  private readonly heapPos: Int32Array;
  private heapSize = 0;

  constructor(readonly map: MapDef) {
    const w = (this.w = map.width);
    const h = (this.h = map.height);
    const n = (this.n = w * h);
    this.walk = new Uint8Array(n);
    this.buildable = new Uint8Array(n);
    this.level = new Uint8Array(n);
    this.ramp = new Int8Array(n).fill(-1);
    this.blocked = new Uint8Array(n);
    this.towerAt = new Int32Array(n);
    this.isHearth = new Uint8Array(n);
    this.heap = new Int32Array(n + 1);
    this.heapPos = new Int32Array(n);

    for (let z = 0; z < h; z++) {
      const row = map.cells[z] ?? '';
      const lrow = map.levels?.[z] ?? '';
      for (let x = 0; x < w; x++) {
        const i = z * w + x;
        const c = (row[x] ?? '.') as CellChar;
        this.walk[i] = isWalk(c) ? 1 : 0;
        this.buildable[i] = c === 'o' || c === 'B' ? 1 : 0;
        const lc = lrow.charCodeAt(x);
        this.level[i] = lc >= 48 && lc <= 57 ? lc - 48 : 0;
        if (c === 'H') {
          this.isHearth[i] = 1;
          this.hearthCells.push(i);
        }
      }
    }
    if (!this.hearthCells.length) {
      const i = this.clampCell(map.hearth.x, map.hearth.z);
      this.walk[i] = 1;
      this.isHearth[i] = 1;
      this.hearthCells.push(i);
    }
    // ramps
    for (let i = 0; i < n; i++) {
      if (!this.walk[i]) continue;
      const x = i % w;
      const z = (i / w) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + DX[k];
        const nz = z + DZ[k];
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const j = nz * w + nx;
        if (this.walk[j] && this.level[j] === this.level[i] + 1) {
          this.ramp[i] = k;
          this.buildable[i] = 0;
          break;
        }
      }
    }
    // portals
    const portal = (p: MapDef['entrances'][number]): Portal => {
      const cell = this.clampCell(p.x, p.z);
      const len = Math.hypot(p.dir?.x ?? 0, p.dir?.z ?? 0) || 1;
      return {
        id: p.id, cell, cx: cell % w, cz: (cell / w) | 0,
        x: ((cell % w) + 0.5) * CELL, z: (((cell / w) | 0) + 0.5) * CELL,
        dirX: (p.dir?.x ?? 0) / len, dirZ: (p.dir?.z ?? 0) / len,
      };
    };
    for (const p of map.entrances) this.entrances.push(portal(p));
    for (const p of map.exits) this.exits.push(portal(p));
    for (const e of this.entrances) this.walk[e.cell] = 1;
    for (const e of this.exits) {
      this.walk[e.cell] = 1;
      if (!this.exitCells.includes(e.cell)) this.exitCells.push(e.cell);
    }
    // hearth centre = centroid of the hearth cells
    let sx = 0;
    let sz = 0;
    let lv = 0;
    for (const c of this.hearthCells) {
      sx += (c % w) + 0.5;
      sz += ((c / w) | 0) + 0.5;
      lv = Math.max(lv, this.level[c]);
    }
    this.hearthX = (sx / this.hearthCells.length) * CELL;
    this.hearthZ = (sz / this.hearthCells.length) * CELL;
    this.hearthY = lv * LEVEL_H;

    const field = (): FlowField => ({ dist: new Float32Array(n), next: new Int32Array(n) });
    this.toHearth = field();
    this.toExit = field();
    this.toHearthStatic = field();
    this.toExitStatic = field();
    this.scratch = field();
    this.computeField(this.hearthCells, null, this.toHearthStatic);
    this.computeField(this.exitCells, null, this.toExitStatic);
    this.buildLanes();
    this.recompute();
  }

  private clampCell(cx: number, cz: number): number {
    const x = Math.min(this.w - 1, Math.max(0, Math.floor(cx)));
    const z = Math.min(this.h - 1, Math.max(0, Math.floor(cz)));
    return z * this.w + x;
  }

  /** Air lanes in world space. Lane points are cell coordinates where an integer is a cell centre. */
  private buildLanes(): void {
    const add = (id: string, pts: { x: number; z: number }[]): void => {
      const xs = pts.map((p) => (p.x + 0.5) * CELL);
      const zs = pts.map((p) => (p.z + 0.5) * CELL);
      const cum = [0];
      for (let i = 1; i < xs.length; i++) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
      // hearth point: closest point on the polyline to the Hearth centre
      let best = Infinity;
      let hearthS = cum[cum.length - 1] * 0.5;
      for (let i = 1; i < xs.length; i++) {
        const ax = xs[i - 1];
        const az = zs[i - 1];
        const bx = xs[i] - ax;
        const bz = zs[i] - az;
        const len2 = bx * bx + bz * bz || 1;
        const t = Math.min(1, Math.max(0, ((this.hearthX - ax) * bx + (this.hearthZ - az) * bz) / len2));
        const d = Math.hypot(ax + bx * t - this.hearthX, az + bz * t - this.hearthZ);
        if (d < best - 1e-6) {
          best = d;
          hearthS = cum[i - 1] + Math.sqrt(len2) * t;
        }
      }
      this.lanes.push({ id, xs, zs, cum, length: cum[cum.length - 1], hearthS });
    };
    for (const lane of this.map.airLanes ?? []) {
      if (lane.points.length >= 2) add(lane.id, lane.points);
    }
    if (!this.lanes.length) {
      // No authored lanes: synthesize entrance → Hearth → nearest exit so flyers always work.
      const hx = this.hearthX / CELL - 0.5;
      const hz = this.hearthZ / CELL - 0.5;
      const ex = this.exits[0] ?? this.entrances[0];
      for (const e of this.entrances) {
        const out = ex ?? e;
        add(`air_${e.id}`, [
          { x: e.cx + e.dirX * 2, z: e.cz + e.dirZ * 2 },
          { x: hx, z: hz },
          { x: out.cx + out.dirX * 2, z: out.cz + out.dirZ * 2 },
        ]);
      }
    }
  }

  // ─────────────────────────────────────────────────────────── queries
  inside(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.w && cz < this.h;
  }

  /** Cell index under a world position, −1 outside the grid. */
  cellAt(x: number, z: number): number {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return -1;
    return cz * this.w + cx;
  }

  centerX(cell: number): number {
    return ((cell % this.w) + 0.5) * CELL;
  }

  centerZ(cell: number): number {
    return (((cell / this.w) | 0) + 0.5) * CELL;
  }

  passable(cell: number): boolean {
    return cell >= 0 && this.walk[cell] === 1 && this.blocked[cell] === 0;
  }

  /** Surface height at a world position (ramps interpolate). */
  heightAt(x: number, z: number): number {
    const cell = this.cellAt(x, z);
    if (cell < 0) return 0;
    const base = this.level[cell] * LEVEL_H;
    const k = this.ramp[cell];
    if (k < 0) return base;
    const fx = x / CELL - Math.floor(x / CELL);
    const fz = z / CELL - Math.floor(z / CELL);
    const t = k === 0 ? fx : k === 1 ? 1 - fx : k === 2 ? fz : 1 - fz;
    return base + (t < 0 ? 0 : t > 1 ? 1 : t) * LEVEL_H;
  }

  /** Can a unit standing in `from` step into the 4/8-adjacent or same cell `to`? */
  canStep(from: number, to: number, ignoreTowers: boolean): boolean {
    if (to < 0 || !this.walk[to] || (!ignoreTowers && this.blocked[to])) return false;
    if (from < 0 || from === to) return true;
    const d = this.level[to] - this.level[from];
    return d >= -1 && d <= 1;
  }

  // ─────────────────────────────────────────────────────────── fields
  /** Recompute the tower-aware fields from `blocked`. */
  recompute(): void {
    this.computeField(this.hearthCells, this.blocked, this.toHearth);
    this.computeField(this.exitCells, this.blocked, this.toExit);
  }

  /**
   * Would blocking `cell` seal a route? Returns the hearth field with the cell blocked (scratch,
   * valid until the next call) or null when some entrance loses the Hearth or the Hearth loses
   * every exit.
   */
  testBlock(cell: number): FlowField | null {
    const f = this.scratch;
    this.computeField(this.hearthCells, this.blocked, f, cell);
    for (const e of this.entrances) if (!(f.dist[e.cell] < Infinity)) return null;
    let exitOk = false;
    for (const c of this.exitCells) if (f.dist[c] < Infinity) exitOk = true;
    return exitOk || !this.exitCells.length ? f : null;
  }

  computeField(goals: readonly number[], blocked: Uint8Array | null, out: FlowField, extraBlocked = -1): void {
    const { w, h, walk, level } = this;
    const dist = out.dist;
    const next = out.next;
    dist.fill(Infinity);
    next.fill(-1);
    this.heapSize = 0;
    this.heapPos.fill(-1);
    const pass = (c: number): boolean => walk[c] === 1 && c !== extraBlocked && !(blocked !== null && blocked[c] === 1);
    for (const g of goals) {
      if (g >= 0 && pass(g)) {
        dist[g] = 0;
        this.push(g, dist);
      }
    }
    while (this.heapSize > 0) {
      const c = this.pop(dist);
      const x = c % w;
      const z = (c / w) | 0;
      const d = dist[c];
      const lc = level[c];
      for (let k = 0; k < 8; k++) {
        const nx = x + DX[k];
        const nz = z + DZ[k];
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const j = nz * w + nx;
        if (!pass(j)) continue;
        let cost = 1;
        if (k < 4) {
          const dl = level[j] - lc;
          if (dl > 1 || dl < -1) continue;
        } else {
          const o1 = z * w + nx;
          const o2 = nz * w + x;
          if (!pass(o1) || !pass(o2)) continue;
          if (level[j] !== lc || level[o1] !== lc || level[o2] !== lc) continue;
          cost = SQRT2;
        }
        const nd = d + cost;
        if (nd < dist[j] - 1e-6) {
          dist[j] = nd;
          next[j] = c;
          this.push(j, dist);
        }
      }
    }
  }

  private push(c: number, dist: Float32Array): void {
    const heap = this.heap;
    const pos = this.heapPos;
    let i = pos[c];
    if (i < 0) {
      i = this.heapSize++;
      heap[i] = c;
      pos[c] = i;
    }
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pc = heap[p];
      if (dist[pc] < dist[c] || (dist[pc] === dist[c] && pc < c)) break;
      heap[i] = pc;
      pos[pc] = i;
      i = p;
    }
    heap[i] = c;
    pos[c] = i;
  }

  private pop(dist: Float32Array): number {
    const heap = this.heap;
    const pos = this.heapPos;
    const top = heap[0];
    pos[top] = -1;
    const last = heap[--this.heapSize];
    if (this.heapSize > 0) {
      let i = 0;
      const n = this.heapSize;
      for (;;) {
        let l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        if (r < n && (dist[heap[r]] < dist[heap[l]] || (dist[heap[r]] === dist[heap[l]] && heap[r] < heap[l]))) l = r;
        const lc = heap[l];
        if (dist[last] < dist[lc] || (dist[last] === dist[lc] && last < lc)) break;
        heap[i] = lc;
        pos[lc] = i;
        i = l;
      }
      heap[i] = last;
      pos[last] = i;
    }
    return top;
  }

  /** Nearest cell (ring search) with a finite distance in `field`, or −1. */
  nearestReachable(x: number, z: number, field: FlowField): number {
    const cx = Math.min(this.w - 1, Math.max(0, Math.floor(x / CELL)));
    const cz = Math.min(this.h - 1, Math.max(0, Math.floor(z / CELL)));
    let best = -1;
    let bestD = Infinity;
    const maxR = Math.max(this.w, this.h);
    for (let r = 0; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= this.w || nz >= this.h) continue;
          const c = nz * this.w + nx;
          if (!(field.dist[c] < Infinity)) continue;
          const d = Math.hypot((nx + 0.5) * CELL - x, (nz + 0.5) * CELL - z);
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
      }
      if (best >= 0 && r * CELL > bestD) break;
    }
    return best;
  }

  /** Cell-centre polyline from a cell to the goal of `field` (empty when unreachable). */
  trace(from: number, field: FlowField): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    if (from < 0 || !(field.dist[from] < Infinity)) return out;
    let c = from;
    for (let guard = 0; c >= 0 && guard <= this.n; guard++) {
      out.push({ x: this.centerX(c), z: this.centerZ(c) });
      c = field.next[c];
    }
    return out;
  }

  /** Point at arc length `s` on a lane. Writes into `out` = [x, z, dirX, dirZ]. */
  lanePoint(lane: LanePath, s: number, out: number[]): void {
    const { xs, zs, cum } = lane;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const seg = cum[i] - cum[i - 1] || 1;
    const t = Math.min(1.5, Math.max(-0.5, (s - cum[i - 1]) / seg));
    const dx = (xs[i] - xs[i - 1]) / seg;
    const dz = (zs[i] - zs[i - 1]) / seg;
    out[0] = xs[i - 1] + (xs[i] - xs[i - 1]) * t;
    out[1] = zs[i - 1] + (zs[i] - zs[i - 1]) * t;
    out[2] = dx;
    out[3] = dz;
  }
}
