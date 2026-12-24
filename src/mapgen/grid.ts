/**
 * Typed-array view of a MapDef used by every mapgen stage (analysis, validation, repair, generation).
 * Tolerant by design: malformed rows are padded with '.', unknown characters become '.', so the
 * validator can still describe a broken map instead of throwing.
 */
import type { MapDef, Vec2 } from '../core/types';

/** Char codes of the cell legend (see CellChar in core/types). */
export const CH = {
  OUT: 46, // '.'
  BLOCK: 35, // '#'
  PATH: 61, // '='
  OPEN: 111, // 'o'
  PAD: 66, // 'B'
  HEARTH: 72, // 'H'
  ENT: 69, // 'E'
  EXIT: 88, // 'X'
  GATE: 71, // 'G'
} as const;

export const LEGEND = '.#=oBHEXG';

const WALK = new Uint8Array(128);
const BUILD = new Uint8Array(128);
const LEGAL = new Uint8Array(128);
for (const c of '=oHEXG') WALK[c.charCodeAt(0)] = 1;
for (const c of 'oB') BUILD[c.charCodeAt(0)] = 1;
for (const c of LEGEND) LEGAL[c.charCodeAt(0)] = 1;

export const isWalkCode = (c: number): boolean => WALK[c] === 1;
export const isBuildCode = (c: number): boolean => BUILD[c] === 1;
export const isLegalCode = (c: number): boolean => c < 128 && LEGAL[c] === 1;

/** 4-neighbour offsets in the order N, E, S, W. */
export const DX4 = [0, 1, 0, -1] as const;
export const DZ4 = [-1, 0, 1, 0] as const;
/** 8-neighbour offsets. */
export const DX8 = [0, 1, 1, 1, 0, -1, -1, -1] as const;
export const DZ8 = [-1, -1, 0, 1, 1, 1, 0, -1] as const;

export interface Grid {
  w: number;
  h: number;
  /** Char code per cell, index = z * w + x. */
  cells: Uint8Array;
  /** Elevation level 0–9 per cell. */
  levels: Uint8Array;
}

export function makeGrid(w: number, h: number, fill: number = CH.OUT): Grid {
  return { w, h, cells: new Uint8Array(w * h).fill(fill), levels: new Uint8Array(w * h) };
}

export function cloneGrid(g: Grid): Grid {
  return { w: g.w, h: g.h, cells: g.cells.slice(), levels: g.levels.slice() };
}

/** Parse a MapDef. Never throws; rows that are too short/long or contain junk are normalised. */
export function gridFromMap(map: MapDef): Grid {
  const w = Math.max(1, Math.floor(Number(map.width) || 0));
  const h = Math.max(1, Math.floor(Number(map.height) || 0));
  const g = makeGrid(w, h);
  const rows = Array.isArray(map.cells) ? map.cells : [];
  const lv = Array.isArray(map.levels) ? map.levels : [];
  for (let z = 0; z < h; z++) {
    const row = typeof rows[z] === 'string' ? rows[z] : '';
    const lrow = typeof lv[z] === 'string' ? lv[z] : '';
    for (let x = 0; x < w; x++) {
      const c = x < row.length ? row.charCodeAt(x) : CH.OUT;
      g.cells[z * w + x] = isLegalCode(c) ? c : CH.OUT;
      const l = x < lrow.length ? lrow.charCodeAt(x) - 48 : 0;
      g.levels[z * w + x] = l >= 0 && l <= 9 ? l : 0;
    }
  }
  return g;
}

export function gridCellRows(g: Grid): string[] {
  const rows: string[] = [];
  for (let z = 0; z < g.h; z++) {
    let s = '';
    for (let x = 0; x < g.w; x++) s += String.fromCharCode(g.cells[z * g.w + x]);
    rows.push(s);
  }
  return rows;
}

export function gridLevelRows(g: Grid): string[] {
  const rows: string[] = [];
  for (let z = 0; z < g.h; z++) {
    let s = '';
    for (let x = 0; x < g.w; x++) s += String.fromCharCode(48 + Math.min(9, g.levels[z * g.w + x]));
    rows.push(s);
  }
  return rows;
}

export function hasElevation(g: Grid): boolean {
  for (let i = 0; i < g.levels.length; i++) if (g.levels[i] !== 0) return true;
  return false;
}

export const inGrid = (g: Grid, x: number, z: number): boolean => x >= 0 && z >= 0 && x < g.w && z < g.h;

/** Cell code with '.' outside the grid. */
export const codeAt = (g: Grid, x: number, z: number): number => (inGrid(g, x, z) ? g.cells[z * g.w + x] : CH.OUT);

export const walkAt = (g: Grid, x: number, z: number): boolean => inGrid(g, x, z) && WALK[g.cells[z * g.w + x]] === 1;

/** Two 4-adjacent cells are linked when both are walkable and their levels differ by at most one. */
export function linked(g: Grid, i: number, j: number): boolean {
  if (WALK[g.cells[i]] !== 1 || WALK[g.cells[j]] !== 1) return false;
  const d = g.levels[i] - g.levels[j];
  return d <= 1 && d >= -1;
}

/** Indices of every 'H' cell. */
export function hearthIndices(g: Grid): number[] {
  const out: number[] = [];
  for (let i = 0; i < g.cells.length; i++) if (g.cells[i] === CH.HEARTH) out.push(i);
  return out;
}

export const toVec = (g: Grid, i: number): Vec2 => ({ x: i % g.w, z: (i / g.w) | 0 });

/**
 * Breadth-first distance field over walkable cells, honouring the level rule.
 * @param blocked optional cell index treated as non-walkable (used for cut-vertex tests)
 * @returns steps from the nearest source, −1 where unreachable
 */
export function bfs(g: Grid, sources: readonly number[], blocked = -1): Int32Array {
  const { w, h, cells, levels } = g;
  const dist = new Int32Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  let tail = 0;
  for (const s of sources) {
    if (s < 0 || s >= dist.length || s === blocked || WALK[cells[s]] !== 1 || dist[s] >= 0) continue;
    dist[s] = 0;
    queue[tail++] = s;
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    const x = i % w;
    const z = (i / w) | 0;
    const l = levels[i];
    const d = dist[i] + 1;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX4[k];
      const nz = z + DZ4[k];
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const j = nz * w + nx;
      if (dist[j] >= 0 || j === blocked || WALK[cells[j]] !== 1) continue;
      const dl = levels[j] - l;
      if (dl > 1 || dl < -1) continue;
      dist[j] = d;
      queue[tail++] = j;
    }
  }
  return dist;
}

/** Chebyshev distance of every cell to the nearest cell where `mask` is set (8-neighbour BFS). */
export function chebyshevField(w: number, h: number, mask: Uint8Array): Int32Array {
  const dist = new Int32Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  let tail = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { dist[i] = 0; queue[tail++] = i; }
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
      queue[tail++] = j;
    }
  }
  return dist;
}
