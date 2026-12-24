/**
 * Centre lines of the walking lanes, for the guide chevrons: one line per route, down the middle of the lane however wide it
 * is, without a second line where two routes share a lane. Pure grid maths, no three.js.
 */
import { CELL } from '../../core/types';
import { SIDE_DX, SIDE_DZ, type PlatformGrid } from './grid';

export interface GuideLine {
  /** x, z pairs in world metres, in walking direction. */
  pts: number[];
  /** Distance to the end of the route at every point (metres); falls along the line. */
  left: number[];
  /** Half width of the lane at every point (metres): 2 for a one-cell lane. */
  half: number[];
  outbound: boolean;
}

const STEP = 1;
/** Widest half lane that still counts as a lane (three cells); anything wider is a yard. */
const MAX_REACH = 6;
/** Lane width is the narrowest one within this many metres along the line, so side branches do not pull the line over. */
const LOOK = 6;
/** A route that comes this close to an earlier one has joined it. */
const JOIN = 1.2;
/** Shorter stretches between two joined ones are not worth a line (points, half a metre each). */
const MIN_POINTS = 8;

/** Cells from `start` down the distance field, straight on whenever possible. */
function trace(grid: PlatformGrid, start: number, field: Int32Array): number[] {
  const out = [start], w = grid.width;
  let i = start, dir = -1;
  while (field[i] > 0) {
    const cx = i % w, cz = (i / w) | 0;
    let next = -1, nextDir = -1;
    for (let k = 0; k < 5; k++) {
      const s = k === 0 ? dir : k - 1;
      if (s < 0) continue;
      const nx = cx + SIDE_DX[s], nz = cz + SIDE_DZ[s];
      if (!grid.inside(nx, nz)) continue;
      const j = nz * w + nx;
      if (field[j] === field[i] - 1 && grid.connected(i, j)) { next = j; nextDir = s; break; }
    }
    if (next < 0) break;
    out.push(next);
    i = next;
    dir = nextDir;
  }
  return out;
}

const lane = (grid: PlatformGrid, x: number, z: number): boolean => grid.isPath(Math.floor(x / CELL), Math.floor(z / CELL));

/** Free lane from (x, z) along (dx, dz), metres, at most MAX_REACH. */
function reach(grid: PlatformGrid, x: number, z: number, dx: number, dz: number): number {
  for (let d = 0.25; d <= MAX_REACH; d += 0.25) if (!lane(grid, x + dx * d, z + dz * d)) return d - 0.25;
  return MAX_REACH;
}

function resample(p: readonly number[], step: number): number[] {
  const out = [p[0], p[1]];
  let carry = 0;
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    let t = step - carry;
    for (; t <= len; t += step) out.push(ax + (dx * t) / len, az + (dz * t) / len);
    carry = len - (t - step);
  }
  if (carry > step * 0.3) out.push(p[p.length - 2], p[p.length - 1]);
  return out;
}

function smooth(p: number[], passes: number): number[] {
  let a = p;
  for (let k = 0; k < passes; k++) {
    const b = a.slice();
    for (let i = 2; i < a.length - 2; i++) b[i] = a[i] * 0.5 + (a[i - 2] + a[i + 2]) * 0.25;
    a = b;
  }
  return a;
}

function centre(grid: PlatformGrid, cells: readonly number[], outbound: boolean): GuideLine {
  const raw: number[] = [];
  for (const c of cells) raw.push(((c % grid.width) + 0.5) * CELL, (((c / grid.width) | 0) + 0.5) * CELL);
  const p = resample(raw, STEP), n = p.length / 2;
  const tx = new Float64Array(n), tz = new Float64Array(n);
  const left = new Float64Array(n), right = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    tx[i] = dx; tz[i] = dz;
    if (!lane(grid, p[i * 2], p[i * 2 + 1])) { left[i] = right[i] = -1; continue; }
    left[i] = reach(grid, p[i * 2], p[i * 2 + 1], dz, -dx);
    right[i] = reach(grid, p[i * 2], p[i * 2 + 1], -dz, dx);
  }
  // the narrowest cross-section nearby on the same straight: a branch or a corner opens only a short stretch of the wall
  const out = p.slice(), half = new Array<number>(n).fill(CELL / 2);
  const span = Math.round(LOOK / STEP);
  for (let i = 0; i < n; i++) {
    if (left[i] < 0) continue;
    let l = MAX_REACH, r = MAX_REACH;
    for (let k = Math.max(0, i - span); k <= Math.min(n - 1, i + span); k++) {
      if (left[k] < 0 || tx[k] * tx[i] + tz[k] * tz[i] < 0.99) continue;
      l = Math.min(l, left[k]); r = Math.min(r, right[k]);
    }
    if (l + r > MAX_REACH * 2 - 0.5) continue; // open on both sides: keep the way itself
    const d = (r - l) / 2;
    out[i * 2] += -tz[i] * d;
    out[i * 2 + 1] += tx[i] * d;
    half[i] = (l + r) / 2;
  }
  const pts = resample(smooth(out, 5), STEP / 2), m = pts.length / 2;
  const rest = new Array<number>(m).fill(0), wide: number[] = [];
  for (let i = m - 2; i >= 0; i--) rest[i] = rest[i + 1] + Math.hypot(pts[i * 2 + 2] - pts[i * 2], pts[i * 2 + 3] - pts[i * 2 + 1]);
  for (let i = 0; i < m; i++) wide.push(half[Math.min(n - 1, Math.round((i / Math.max(1, m - 1)) * (n - 1)))]);
  return { pts, left: rest, half: wide, outbound };
}

/**
 * Lines of every entrance to the Hearth, then of the Hearth to every exit. A lane carries one line: a route is drawn only
 * where no earlier one runs, so the way in wins over the way out where they share a lane.
 */
export function guideLines(grid: PlatformGrid): GuideLine[] {
  const { map, width: w } = grid, lines: GuideLine[] = [];
  const add = (line: GuideLine): void => {
    const n = line.pts.length / 2, earlier = lines.slice();
    const taken = (i: number): boolean => earlier.some((o) => {
      for (let k = 0; k < o.pts.length; k += 2) if (Math.hypot(o.pts[k] - line.pts[i * 2], o.pts[k + 1] - line.pts[i * 2 + 1]) < JOIN) return true;
      return false;
    });
    for (let a = 0; a < n; a++) {
      if (taken(a)) continue;
      let b = a + 1;
      while (b < n && !taken(b)) b++;
      if (b - a >= MIN_POINTS) lines.push({ pts: line.pts.slice(a * 2, b * 2), left: line.left.slice(a, b), half: line.half.slice(a, b), outbound: line.outbound });
      a = b;
    }
  };
  const inside = (p: { x: number; z: number }): boolean => grid.inside(p.x, p.z) && grid.distHearth[p.z * w + p.x] > 0;
  // the longest route first: the others join it
  const ins = map.entrances.filter(inside).sort((a, b) => grid.distHearth[b.z * w + b.x] - grid.distHearth[a.z * w + a.x]);
  for (const e of ins) add(centre(grid, trace(grid, e.z * w + e.x, grid.distHearth), false));
  map.exits.forEach((x, xi) => {
    if (!inside(x)) return;
    let start = -1; // the Hearth cell this exit is nearest to
    for (const h of grid.hearthCells) if (grid.exitFields[xi][h] >= 0 && (start < 0 || grid.exitFields[xi][h] < grid.exitFields[xi][start])) start = h;
    if (start < 0) start = grid.index(Math.round(map.hearth.x), Math.round(map.hearth.z));
    if (grid.inside(start % w, (start / w) | 0)) add(centre(grid, trace(grid, start, grid.exitFields[xi]), true));
  });
  return lines;
}
