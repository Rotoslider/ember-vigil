/**
 * Pure grid model of the platform: cell classes, levels, ramps, exact surface heights,
 * ray picking and the route fields used for the path guide lights.
 * (three.js is only used for Vector3/Ray value types.)
 */
import * as THREE from 'three';
import { CELL, LEVEL_H, cellAt, isBuildableChar, isWalkableChar, levelAt, type CellChar, type MapDef } from '../../core/types';

/** Side index → grid offset. 0 = +Z (south), 1 = +X (east), 2 = −Z (north), 3 = −X (west). */
export const SIDE_DX = [0, 1, 0, -1] as const;
export const SIDE_DZ = [1, 0, -1, 0] as const;
/** Y rotation that turns a piece modelled for the +Z side onto side k. */
export const sideAngle = (side: number): number => (side * Math.PI) / 2;
/** Uphill-neighbour priority when several qualify for a ramp cell: N, E, S, W. */
export const RAMP_ORDER = [2, 1, 0, 3] as const;
/** Height of the armoured build pad above its deck level (kit_pad_build). */
export const PAD_HEIGHT = 0.25;

export interface PickResult {
  cx: number;
  cz: number;
  point: THREE.Vector3;
}

export const ROUTE_NONE = 0;
/** On a shortest entrance → Hearth route. */
export const ROUTE_IN = 1;
/** Only on a shortest Hearth → exit route. */
export const ROUTE_OUT = 2;

export class PlatformGrid {
  readonly width: number;
  readonly height: number;
  readonly count: number;
  readonly chars: CellChar[];
  readonly level: Uint8Array;
  /** 1 where the platform exists (anything but '.'). */
  readonly solid: Uint8Array;
  readonly walkable: Uint8Array;
  readonly buildable: Uint8Array;
  /** −1, or the side (0..3) of the uphill neighbour for ramp cells. */
  readonly rampSide: Int8Array;
  /** BFS steps to the nearest Hearth cell over walkable cells (−1 unreachable). */
  readonly distHearth: Int32Array;
  /** ROUTE_* per cell. */
  readonly route: Uint8Array;
  /** For ROUTE_OUT cells: index into map.exits of the exit the route leads to (else −1). */
  readonly routeExit: Int8Array;
  /** BFS distance fields from each exit. */
  readonly exitFields: Int32Array[] = [];
  readonly hearthCells: number[] = [];
  /** World-space centre (x,z) of the Hearth block. */
  readonly hearthX: number;
  readonly hearthZ: number;
  readonly hearthLevel: number;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** Top of a build pad above its deck (updated when the GLB pad is measured). */
  padTop = PAD_HEIGHT;

  constructor(readonly map: MapDef) {
    const w = (this.width = map.width);
    const h = (this.height = map.height);
    const n = (this.count = w * h);
    this.chars = new Array<CellChar>(n);
    this.level = new Uint8Array(n);
    this.solid = new Uint8Array(n);
    this.walkable = new Uint8Array(n);
    this.buildable = new Uint8Array(n);
    this.rampSide = new Int8Array(n).fill(-1);
    this.route = new Uint8Array(n);
    this.routeExit = new Int8Array(n).fill(-1);
    let minL = 99, maxL = 0;
    for (let cz = 0; cz < h; cz++) {
      for (let cx = 0; cx < w; cx++) {
        const i = cz * w + cx;
        const c = cellAt(map, cx, cz);
        this.chars[i] = c;
        this.level[i] = levelAt(map, cx, cz);
        if (c !== '.') {
          this.solid[i] = 1;
          minL = Math.min(minL, this.level[i]);
          maxL = Math.max(maxL, this.level[i]);
        }
        this.walkable[i] = isWalkableChar(c) ? 1 : 0;
        this.buildable[i] = isBuildableChar(c) ? 1 : 0;
      }
    }
    this.minLevel = minL === 99 ? 0 : minL;
    this.maxLevel = maxL;

    // ramps
    for (let cz = 0; cz < h; cz++) {
      for (let cx = 0; cx < w; cx++) {
        const i = cz * w + cx;
        if (!this.walkable[i]) continue;
        for (const s of RAMP_ORDER) {
          const nx = cx + SIDE_DX[s], nz = cz + SIDE_DZ[s];
          if (!this.inside(nx, nz)) continue;
          const j = nz * w + nx;
          if (this.walkable[j] && this.level[j] === this.level[i] + 1) {
            this.rampSide[i] = s;
            break;
          }
        }
      }
    }

    // hearth block: the connected 'H' component around map.hearth (or every 'H' cell)
    const hx = Math.round(map.hearth.x), hz = Math.round(map.hearth.z);
    const seen = new Uint8Array(n);
    const start = this.inside(hx, hz) && this.chars[hz * w + hx] === 'H' ? hz * w + hx : this.chars.indexOf('H');
    if (start >= 0) {
      const q = [start];
      seen[start] = 1;
      while (q.length) {
        const i = q.pop() as number;
        this.hearthCells.push(i);
        const cx = i % w, cz = (i / w) | 0;
        for (let s = 0; s < 4; s++) {
          const nx = cx + SIDE_DX[s], nz = cz + SIDE_DZ[s];
          if (!this.inside(nx, nz)) continue;
          const j = nz * w + nx;
          if (!seen[j] && this.chars[j] === 'H') { seen[j] = 1; q.push(j); }
        }
      }
    }
    if (this.hearthCells.length) {
      let sx = 0, sz = 0;
      for (const i of this.hearthCells) { sx += (i % w) + 0.5; sz += ((i / w) | 0) + 0.5; }
      this.hearthX = (sx / this.hearthCells.length) * CELL;
      this.hearthZ = (sz / this.hearthCells.length) * CELL;
      this.hearthLevel = this.level[this.hearthCells[0]];
    } else {
      this.hearthX = (map.hearth.x + 0.5) * CELL;
      this.hearthZ = (map.hearth.z + 0.5) * CELL;
      this.hearthLevel = this.inside(hx, hz) ? this.level[hz * w + hx] : 0;
    }

    // route fields
    const goal = this.hearthCells.length ? this.hearthCells : this.inside(hx, hz) ? [hz * w + hx] : [];
    this.distHearth = this.bfs(goal);
    const dH = this.distHearth;
    for (const e of map.entrances) {
      if (!this.inside(e.x, e.z)) continue;
      const ei = e.z * w + e.x;
      if (dH[ei] < 0) continue;
      const dE = this.bfs([ei]);
      for (let i = 0; i < n; i++) if (dE[i] >= 0 && dH[i] >= 0 && dE[i] + dH[i] === dH[ei]) this.route[i] = ROUTE_IN;
    }
    map.exits.forEach((x, xi) => {
      const field = this.inside(x.x, x.z) ? this.bfs([x.z * w + x.x]) : new Int32Array(n).fill(-1);
      this.exitFields.push(field);
      if (!this.inside(x.x, x.z)) return;
      const total = dH[x.z * w + x.x];
      if (total < 0) return;
      for (let i = 0; i < n; i++) {
        if (this.route[i] === ROUTE_NONE && field[i] >= 0 && dH[i] >= 0 && field[i] + dH[i] === total) {
          this.route[i] = ROUTE_OUT;
          this.routeExit[i] = xi;
        }
      }
    });
  }

  // ─────────────────────────────────────────── queries
  inside(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.width && cz < this.height;
  }
  index(cx: number, cz: number): number {
    return cz * this.width + cx;
  }
  isSolid(cx: number, cz: number): boolean {
    return this.inside(cx, cz) && this.solid[cz * this.width + cx] === 1;
  }
  charAt(cx: number, cz: number): CellChar {
    return this.inside(cx, cz) ? this.chars[cz * this.width + cx] : '.';
  }
  levelAt(cx: number, cz: number): number {
    return this.inside(cx, cz) ? this.level[cz * this.width + cx] : 0;
  }
  isWalkable(cx: number, cz: number): boolean {
    return this.inside(cx, cz) && this.walkable[cz * this.width + cx] === 1;
  }
  /** Path-type cell: walk-only deck (path, portals). */
  isPath(cx: number, cz: number): boolean {
    const c = this.charAt(cx, cz);
    return c === '=' || c === 'E' || c === 'X' || c === 'G';
  }
  /** Two adjacent walkable cells are linked when their levels differ by at most one. */
  connected(i: number, j: number): boolean {
    return this.walkable[i] === 1 && this.walkable[j] === 1 && Math.abs(this.level[i] - this.level[j]) <= 1;
  }
  bfs(sources: readonly number[]): Int32Array {
    const w = this.width;
    const dist = new Int32Array(this.count).fill(-1);
    const q: number[] = [];
    for (const s of sources) { if (dist[s] < 0) { dist[s] = 0; q.push(s); } }
    for (let head = 0; head < q.length; head++) {
      const i = q[head];
      const cx = i % w, cz = (i / w) | 0;
      for (let s = 0; s < 4; s++) {
        const nx = cx + SIDE_DX[s], nz = cz + SIDE_DZ[s];
        if (!this.inside(nx, nz)) continue;
        const j = nz * w + nx;
        if (dist[j] < 0 && this.connected(i, j)) { dist[j] = dist[i] + 1; q.push(j); }
      }
    }
    return dist;
  }

  // ─────────────────────────────────────────── heights
  /** Surface height of cell (cx,cz) evaluated at world (x,z) — the cell's own plane, no lookup. */
  surfaceY(cx: number, cz: number, x: number, z: number): number {
    const i = cz * this.width + cx;
    const base = this.level[i] * LEVEL_H;
    const side = this.rampSide[i];
    if (side >= 0) {
      const u = x / CELL - cx, v = z / CELL - cz;
      const t = side === 0 ? v : side === 1 ? u : side === 2 ? 1 - v : 1 - u;
      return base + (t < 0 ? 0 : t > 1 ? 1 : t) * LEVEL_H;
    }
    return this.chars[i] === 'B' ? base + this.padTop : base;
  }
  /** Surface height at world (x,z). Off the platform it returns the lowest deck level. */
  heightAt(x: number, z: number): number {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    if (!this.isSolid(cx, cz)) return this.minLevel * LEVEL_H;
    return this.surfaceY(cx, cz, x, z);
  }
  cellToWorld(cx: number, cz: number, out = new THREE.Vector3()): THREE.Vector3 {
    const x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL;
    return out.set(x, this.isSolid(cx, cz) ? this.surfaceY(cx, cz, x, z) : this.minLevel * LEVEL_H, z);
  }

  // ─────────────────────────────────────────── picking
  /** Exact ray → surface intersection (flat decks, ramps, raised pads; side walls pick their cell). */
  pickCell(ray: THREE.Ray): PickResult | null {
    const o = ray.origin, d = ray.direction;
    const W = this.width * CELL, H = this.height * CELL;
    const vertical = Math.abs(d.x) < 1e-9 && Math.abs(d.z) < 1e-9;
    if (vertical) {
      if (d.y >= 0) return null;
      const cx = Math.floor(o.x / CELL), cz = Math.floor(o.z / CELL);
      if (!this.isSolid(cx, cz)) return null;
      const y = this.surfaceY(cx, cz, o.x, o.z);
      if (o.y < y) return null;
      return { cx, cz, point: new THREE.Vector3(o.x, y, o.z) };
    }
    let t0 = 0, t1 = Infinity;
    if (Math.abs(d.x) < 1e-12) { if (o.x < 0 || o.x >= W) return null; }
    else {
      let a = -o.x / d.x, b = (W - o.x) / d.x;
      if (a > b) { const s = a; a = b; b = s; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (Math.abs(d.z) < 1e-12) { if (o.z < 0 || o.z >= H) return null; }
    else {
      let a = -o.z / d.z, b = (H - o.z) / d.z;
      if (a > b) { const s = a; a = b; b = s; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (t0 > t1) return null;
    const startT = t0 + 1e-7;
    let cx = Math.min(this.width - 1, Math.max(0, Math.floor((o.x + d.x * startT) / CELL)));
    let cz = Math.min(this.height - 1, Math.max(0, Math.floor((o.z + d.z * startT) / CELL)));
    const stepX = d.x > 0 ? 1 : -1, stepZ = d.z > 0 ? 1 : -1;
    const dtX = d.x !== 0 ? CELL / Math.abs(d.x) : Infinity;
    const dtZ = d.z !== 0 ? CELL / Math.abs(d.z) : Infinity;
    let tMaxX = d.x !== 0 ? ((d.x > 0 ? cx + 1 : cx) * CELL - o.x) / d.x : Infinity;
    let tMaxZ = d.z !== 0 ? ((d.z > 0 ? cz + 1 : cz) * CELL - o.z) / d.z : Infinity;
    let tEnter = t0;
    const k = LEVEL_H / CELL;
    const guard = this.width + this.height + 4;
    for (let step = 0; step < guard; step++) {
      const tExit = Math.min(tMaxX, tMaxZ, t1);
      const i = cz * this.width + cx;
      if (this.solid[i]) {
        // surface plane y = a + bx·x + bz·z
        const base = this.level[i] * LEVEL_H;
        const side = this.rampSide[i];
        let a = base, bx = 0, bz = 0;
        if (side === 0) { bz = k; a = base - LEVEL_H * cz; }
        else if (side === 1) { bx = k; a = base - LEVEL_H * cx; }
        else if (side === 2) { bz = -k; a = base + LEVEL_H * (cz + 1); }
        else if (side === 3) { bx = -k; a = base + LEVEL_H * (cx + 1); }
        else if (this.chars[i] === 'B') a = base + this.padTop;
        const f0 = o.y - a - bx * o.x - bz * o.z;
        const denom = d.y - bx * d.x - bz * d.z;
        const fEnter = f0 + tEnter * denom;
        const fExit = f0 + tExit * denom;
        let tHit = -1;
        if (fEnter >= -1e-7 && fExit <= 1e-7) tHit = Math.abs(denom) < 1e-12 ? tEnter : Math.min(tExit, Math.max(tEnter, -f0 / denom));
        else if (fEnter < 0 && denom < 0) {
          // entered below the surface: the ray struck this cell's side wall (if within its solid mass)
          const mass = (this.level[i] - this.minLevel) * LEVEL_H + 0.8 + (side >= 0 ? LEVEL_H : 0);
          if (fEnter > -mass) tHit = tEnter;
        }
        if (tHit >= 0) {
          const px = Math.min((cx + 1) * CELL, Math.max(cx * CELL, o.x + d.x * tHit));
          const pz = Math.min((cz + 1) * CELL, Math.max(cz * CELL, o.z + d.z * tHit));
          return { cx, cz, point: new THREE.Vector3(px, this.surfaceY(cx, cz, px, pz), pz) };
        }
      }
      if (tExit >= t1) break;
      if (tMaxX < tMaxZ) { cx += stepX; tMaxX += dtX; }
      else { cz += stepZ; tMaxZ += dtZ; }
      if (!this.inside(cx, cz)) break;
      tEnter = tExit;
    }
    return null;
  }
}
