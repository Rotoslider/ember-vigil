/**
 * repairMap — mechanical fixes for a map that fails validateMap. Pure: returns a new MapDef.
 *
 * Fixed: ragged/illegal rows and levels, hearth block and `hearth` cell, portal ↔ grid mismatches,
 * portals off the rim or with a wrong dir, missing portals, disconnected entrances/exits (a path is
 * carved), walkable islands, illegal ramp cells, locked open cells, dead pads and too few covered
 * pads, air lanes (bounds, Hearth fly-over, ids), header fields and env ranges.
 * NOT fixed (the caller should regenerate): routes that are too short or too long for the map.
 */
import { BIOMES, type AirLane, type MapDef, type MapPortal, type Vec2 } from '../core/types';
import { clamp } from '../core/util';
import { COVERAGE_RANGE, COVERAGE_RANGE_LONG, REAL_COVERAGE, coverageField, coverageWeights, findRampsGrid, routeLegsGrid, routeUsageGrid } from './analysis';
import { CH, DX4, DZ4, DX8, DZ8, bfs, codeAt, gridCellRows, gridFromMap, gridLevelRows, hasElevation, hearthIndices, isWalkCode, type Grid } from './grid';
import { SKY_PRESETS, WEATHER_KINDS, distToPolyline, lockedOpenCells, mapLimits, rayIsClear } from './validate';

const DIRS: Vec2[] = [{ x: 0, z: -1 }, { x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }];

function cleanPortals(list: unknown, g: Grid, firstId: number): MapPortal[] {
  const out: MapPortal[] = [];
  const seen = new Set<number>();
  const ids = new Set<string>();
  if (!Array.isArray(list)) return out;
  for (const raw of list as Array<Partial<MapPortal> | null | undefined>) {
    if (!raw || typeof raw !== 'object') continue;
    const x = clamp(Math.round(Number(raw.x)), 0, g.w - 1);
    const z = clamp(Math.round(Number(raw.z)), 0, g.h - 1);
    if (!Number.isFinite(x) || !Number.isFinite(z) || seen.has(z * g.w + x)) continue;
    if (g.cells[z * g.w + x] === CH.HEARTH) continue;
    seen.add(z * g.w + x);
    let id = typeof raw.id === 'string' && raw.id ? raw.id : '';
    for (let k = 0; !id || ids.has(id); k++) id = String.fromCharCode(firstId + ((out.length + k) % 26));
    ids.add(id);
    const d = raw.dir && typeof raw.dir === 'object' ? raw.dir : { x: 0, z: 0 };
    out.push({ id, x, z, dir: { x: Math.sign(Number(d.x) || 0), z: Math.sign(Number(d.z) || 0) } });
  }
  return out;
}

/** Cheapest carve from `start` to any cell accepted by `goal`, staying off the outermost ring. */
function carve(g: Grid, start: number, goal: (i: number) => boolean): number[] | null {
  const { w, h } = g;
  const cost = new Float64Array(w * h).fill(Infinity);
  const prev = new Int32Array(w * h).fill(-1);
  const done = new Uint8Array(w * h);
  cost[start] = 0;
  // maps are tiny: a plain O(n²) Dijkstra scan is fine and has no heap to get wrong
  for (;;) {
    let cur = -1;
    let best = Infinity;
    for (let i = 0; i < cost.length; i++) if (!done[i] && cost[i] < best) { best = cost[i]; cur = i; }
    if (cur < 0) return null;
    if (goal(cur) && cur !== start) {
      const path: number[] = [];
      for (let c = cur; c >= 0; c = prev[c]) path.push(c);
      return path.reverse();
    }
    done[cur] = 1;
    const x = cur % w;
    const z = (cur / w) | 0;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX4[k];
      const nz = z + DZ4[k];
      if (nx < 1 || nz < 1 || nx > w - 2 || nz > h - 2) continue;
      const j = nz * w + nx;
      if (done[j]) continue;
      const c = g.cells[j];
      if (c === CH.ENT || c === CH.EXIT || c === CH.GATE) { if (!goal(j)) continue; }
      const step = isWalkCode(c) ? 0.2 : c === CH.PAD ? 3 : 2;
      if (cost[cur] + step < cost[j]) { cost[j] = cost[cur] + step; prev[j] = cur; }
    }
  }
}

export function repairMap(input: MapDef): MapDef {
  const src = input ?? ({} as MapDef);
  // ── dimensions
  const rows = Array.isArray(src.cells) ? src.cells.filter((r) => typeof r === 'string') : [];
  let width = Number.isInteger(src.width) && src.width > 0 ? src.width : rows.reduce((m, r) => Math.max(m, r.length), 0);
  let height = Number.isInteger(src.height) && src.height > 0 ? src.height : rows.length;
  const lim0 = mapLimits(width, height);
  width = clamp(width, lim0.minWidth, lim0.maxSide);
  height = clamp(height, lim0.minHeight, lim0.maxSide);
  const g = gridFromMap({ ...src, width, height, cells: rows });
  const { w, h } = g;
  const lim = mapLimits(w, h);
  const idx = (x: number, z: number): number => z * w + x;

  // ── hearth block
  const hOld = hearthIndices(g);
  let bx: number;
  let bz: number;
  const hv = src.hearth;
  if (hv && Number.isFinite(hv.x) && Number.isFinite(hv.z) && hv.x >= 0 && hv.z >= 0 && hv.x < w && hv.z < h) {
    // of the four blocks containing the named cell, keep the one with the most 'H' already in place
    const hx = Math.round(hv.x);
    const hz = Math.round(hv.z);
    let best = -1;
    bx = hx;
    bz = hz;
    for (const [ox, oz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
      const cx = hx + ox;
      const cz = hz + oz;
      if (cx < 1 || cz < 1 || cx + 1 > w - 2 || cz + 1 > h - 2) continue;
      let score = 0;
      for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) if (g.cells[idx(cx + dx, cz + dz)] === CH.HEARTH) score++;
      if (score > best) { best = score; bx = cx; bz = cz; }
    }
  } else if (hOld.length) {
    bx = Math.min(...hOld.map((i) => i % w));
    bz = Math.min(...hOld.map((i) => (i / w) | 0));
  } else {
    // no hint at all: the walkable cell nearest the middle of the map
    bx = w >> 1;
    bz = h >> 1;
    let best = Infinity;
    for (let i = 0; i < g.cells.length; i++) {
      if (!isWalkCode(g.cells[i])) continue;
      const d = Math.hypot((i % w) - w / 2, ((i / w) | 0) - h / 2);
      if (d < best) { best = d; bx = i % w; bz = (i / w) | 0; }
    }
  }
  bx = clamp(bx, 1, w - 3);
  bz = clamp(bz, 1, h - 3);
  for (const i of hOld) g.cells[i] = CH.PATH;
  const hLevel = g.levels[idx(bx, bz)];
  for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) { g.cells[idx(bx + dx, bz + dz)] = CH.HEARTH; g.levels[idx(bx + dx, bz + dz)] = hLevel; }
  const hearth = [idx(bx, bz), idx(bx + 1, bz), idx(bx, bz + 1), idx(bx + 1, bz + 1)];

  // ── portals: lists first, then the grid follows the lists
  let entrances = cleanPortals(src.entrances, g, 65);
  let exits = cleanPortals(src.exits, g, 88);
  const farSpot = (avoid: MapPortal[]): MapPortal => {
    // a rim cell on the side of the map farthest from the Hearth (and from `avoid`)
    const options: MapPortal[] = [
      { id: '', x: 1, z: clamp(bz, 2, h - 3), dir: { x: -1, z: 0 } },
      { id: '', x: w - 2, z: clamp(bz, 2, h - 3), dir: { x: 1, z: 0 } },
      { id: '', x: clamp(bx, 2, w - 3), z: 1, dir: { x: 0, z: -1 } },
      { id: '', x: clamp(bx, 2, w - 3), z: h - 2, dir: { x: 0, z: 1 } },
    ];
    const score = (p: MapPortal): number => Math.hypot(p.x - bx, p.z - bz) + Math.min(...avoid.map((a) => Math.hypot(p.x - a.x, p.z - a.z)), 12);
    return options.sort((a, b) => score(b) - score(a))[0];
  };
  if (!entrances.length) entrances = [{ ...farSpot(exits), id: 'A' }];
  if (!exits.length) exits = [{ ...farSpot(entrances), id: 'X' }];

  const fixPortal = (p: MapPortal): void => {
    const okDir = (d: Vec2): boolean => Math.abs(d.x) + Math.abs(d.z) === 1 && rayIsClear(g, p.x, p.z, d);
    if (okDir(p.dir)) return;
    const clear = DIRS.filter(okDir);
    const edge = (d: Vec2): number => (d.x < 0 ? p.x : d.x > 0 ? w - 1 - p.x : d.z < 0 ? p.z : h - 1 - p.z);
    if (clear.length) {
      p.dir = clear.sort((a, b) => edge(a) - edge(b))[0];
      return;
    }
    // buried inside the platform: walk it out to the nearest rim, laying path behind it
    const d = DIRS.slice().sort((a, b) => edge(a) - edge(b))[0];
    let x = p.x;
    let z = p.z;
    for (;;) {
      const nx = x + d.x;
      const nz = z + d.z;
      if (nx < 1 || nz < 1 || nx > w - 2 || nz > h - 2) break;
      if (g.cells[idx(nx, nz)] === CH.HEARTH) break;
      if (g.cells[idx(x, z)] !== CH.HEARTH) g.cells[idx(x, z)] = CH.PATH;
      x = nx;
      z = nz;
    }
    p.x = x;
    p.z = z;
    p.dir = d;
    // whatever lies beyond on the outermost ring is cleared so the mouth is open
    if (codeAt(g, x + d.x, z + d.z) !== CH.OUT && x + d.x >= 0 && z + d.z >= 0 && x + d.x < w && z + d.z < h) g.cells[idx(x + d.x, z + d.z)] = CH.OUT;
  };
  for (let i = 0; i < g.cells.length; i++) {
    const c = g.cells[i];
    if (c === CH.ENT || c === CH.EXIT || c === CH.GATE) g.cells[i] = CH.PATH;
  }
  for (const p of [...entrances, ...exits]) fixPortal(p);
  // two portals of one kind may have been walked onto the same cell
  const dedupe = (list: MapPortal[]): MapPortal[] => list.filter((p, k) => list.findIndex((q) => q.x === p.x && q.z === p.z) === k);
  entrances = dedupe(entrances);
  exits = dedupe(exits);
  const stamp = (): void => {
    for (const p of entrances) g.cells[idx(p.x, p.z)] = CH.ENT;
    for (const p of exits) g.cells[idx(p.x, p.z)] = g.cells[idx(p.x, p.z)] === CH.ENT ? CH.GATE : CH.EXIT;
  };
  stamp();

  // ── connectivity: carve a path for every portal that cannot reach the Hearth
  const reach = (): Int32Array => bfs(g, hearth);
  let flattened = false;
  for (let pass = 0; pass < 2; pass++) {
    let dH = reach();
    for (const p of [...entrances, ...exits]) {
      const start = idx(p.x, p.z);
      if (dH[start] >= 0) continue;
      const path = carve(g, start, (i) => dH[i] >= 0);
      if (!path) continue;
      let level = g.levels[path[path.length - 1]];
      for (let k = path.length - 2; k >= 0; k--) {
        const c = path[k];
        if (!isWalkCode(g.cells[c])) { g.cells[c] = CH.PATH; g.levels[c] = level; }
        else level = g.levels[c];
      }
      stamp();
      dH = reach();
    }
    if ([...entrances, ...exits].every((p) => dH[idx(p.x, p.z)] >= 0)) break;
    // still cut off: only a level cliff can do that now
    g.levels.fill(0);
    flattened = true;
  }

  // ── ramps
  for (let pass = 0; pass < 6 && !flattened; pass++) {
    const bad = findRampsGrid(g).filter((r) => !r.legal || r.ambiguous);
    if (!bad.length) break;
    for (const r of bad) {
      const i = idx(r.x, r.z);
      if (g.cells[i] === CH.OPEN && !r.ambiguous) g.cells[i] = CH.PATH;
      else if (g.cells[i] === CH.HEARTH) for (const hc of hearth) g.levels[hc] = r.to;
      else g.levels[i] = r.to; // portals and ambiguous ramps step up onto the higher deck
    }
    if (pass === 5) { g.levels.fill(0); flattened = true; }
  }
  if (!flattened) {
    const dH = reach();
    if ([...entrances, ...exits].some((p) => dH[idx(p.x, p.z)] < 0) || findRampsGrid(g).some((r) => !r.legal)) g.levels.fill(0);
  }

  // ── walkable islands → structure
  {
    const dH = reach();
    for (let i = 0; i < g.cells.length; i++) if (isWalkCode(g.cells[i]) && dH[i] < 0) g.cells[i] = CH.BLOCK;
  }

  // ── open cells that can never be built on → path
  const portals = { entrances, exits };
  for (let pass = 0; pass < 4; pass++) {
    const locked = lockedOpenCells(g, routeLegsGrid(g, portals));
    if (!locked.hard.length) break;
    for (const c of locked.hard) g.cells[c] = CH.PATH;
  }

  // ── pads: drop dead ones, add covered ones until the map is defensible without mazing
  {
    const usage = routeUsageGrid(g, routeLegsGrid(g, portals));
    const wts = coverageWeights(g, usage);
    const walk = (i: number): boolean => isWalkCode(g.cells[i]);
    const candidate = (i: number): boolean => {
      const x = i % w;
      const z = (i / w) | 0;
      if (x < 1 || z < 1 || x > w - 2 || z > h - 2) return false;
      const c = g.cells[i];
      if (c === CH.PAD) return true;
      if (c !== CH.OUT && c !== CH.BLOCK) return false;
      for (let k = 0; k < 8; k++) if (walk(idx(x + DX8[k], z + DZ8[k]))) return true;
      return false;
    };
    const cov = coverageField(g, wts, COVERAGE_RANGE, candidate);
    const covLong = coverageField(g, wts, COVERAGE_RANGE_LONG, (i) => g.cells[i] === CH.PAD);
    let covered = 0;
    for (let i = 0; i < g.cells.length; i++) {
      if (g.cells[i] !== CH.PAD) continue;
      if (covLong[i] <= 0) g.cells[i] = CH.BLOCK;
      else if (cov[i] >= REAL_COVERAGE) covered++;
    }
    if (covered < lim.minCoveredPads) {
      const nearPortal = (i: number): boolean => [...entrances, ...exits].some((p) => Math.max(Math.abs(p.x - (i % w)), Math.abs(p.z - ((i / w) | 0))) <= 1);
      const spare: number[] = [];
      for (let i = 0; i < g.cells.length; i++) if (g.cells[i] !== CH.PAD && candidate(i) && cov[i] >= REAL_COVERAGE && !nearPortal(i)) spare.push(i);
      spare.sort((a, b) => cov[b] - cov[a] || a - b);
      const want = Math.ceil(lim.minCoveredPads * 1.4);
      for (const i of spare) {
        if (covered >= want) break;
        g.cells[i] = CH.PAD;
        covered++;
      }
    }
  }

  // ── air lanes
  const centre: Vec2 = { x: bx + 0.5, z: bz + 0.5 };
  const lanes: AirLane[] = [];
  const laneIds = new Set<string>(entrances.map((e) => e.id));
  for (const raw of Array.isArray(src.airLanes) ? src.airLanes : []) {
    if (!raw || !Array.isArray(raw.points)) continue;
    const pts = raw.points
      .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z))
      .map((p) => ({ x: clamp(p.x, 0, w - 1), z: clamp(p.z, 0, h - 1) }));
    if (pts.length < 2) continue;
    if (distToPolyline(centre, pts) > 0.75) {
      // thread the Hearth in where it adds the least distance
      let at = 1;
      let best = Infinity;
      for (let k = 0; k + 1 < pts.length; k++) {
        const add = Math.hypot(pts[k].x - centre.x, pts[k].z - centre.z) + Math.hypot(pts[k + 1].x - centre.x, pts[k + 1].z - centre.z)
          - Math.hypot(pts[k].x - pts[k + 1].x, pts[k].z - pts[k + 1].z);
        if (add < best) { best = add; at = k + 1; }
      }
      pts.splice(at, 0, { ...centre });
    }
    let id = typeof raw.id === 'string' && raw.id ? raw.id : '';
    for (let k = 1; !id || laneIds.has(id); k++) id = `air${lanes.length + k}`;
    laneIds.add(id);
    lanes.push({ id, points: pts });
  }

  // ── header & env
  const out: MapDef = {
    ...src,
    id: typeof src.id === 'string' && src.id ? src.id : 'repaired-map',
    name: typeof src.name === 'string' && src.name.trim() ? src.name : 'Uncharted Site',
    biome: (BIOMES as readonly string[]).includes(src.biome) ? src.biome : 'verdant',
    width: w,
    height: h,
    cells: gridCellRows(g),
    entrances,
    exits,
    hearth: { x: bx, z: bz },
    coreCount: clamp(Math.round(Number(src.coreCount) || 8), 1, lim.maxCores),
  };
  if (hasElevation(g)) out.levels = gridLevelRows(g);
  else delete out.levels;
  if (src.airLanes !== undefined) out.airLanes = lanes;
  if (src.env && typeof src.env === 'object') {
    const e = { ...src.env };
    if (e.sky !== undefined && !(SKY_PRESETS as readonly string[]).includes(e.sky)) delete e.sky;
    if (e.weather !== undefined && !(WEATHER_KINDS as readonly string[]).includes(e.weather)) delete e.weather;
    if (e.timeOfDay !== undefined) e.timeOfDay = Number.isFinite(e.timeOfDay) ? ((e.timeOfDay % 24) + 24) % 24 : 12;
    if (src.biome === 'caldera') delete e.fogDensity; // the preset's ash is thick enough
    if (e.fogDensity !== undefined) e.fogDensity = clamp(Number(e.fogDensity) || 0.004, 0, 0.05);
    if (e.weatherIntensity !== undefined) e.weatherIntensity = clamp(Number(e.weatherIntensity) || 0, 0, 1);
    if (e.windStrength !== undefined) e.windStrength = clamp(Number(e.windStrength) || 0, 0, 1);
    if (e.exposure !== undefined) e.exposure = clamp(Number(e.exposure) || 1, 0.1, 4);
    if (e.fogColor !== undefined && !/^#[0-9a-fA-F]{6}$/.test(String(e.fogColor))) delete e.fogColor;
    out.env = e;
  }
  return out;
}
