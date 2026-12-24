/**
 * validateMap — the single gate every map (campaign, procedural, ATLAS) must pass before it is
 * handed to the sim/world. Errors make a map unplayable or contract-breaking; warnings are things a
 * designer would want to look at. `repairMap` (repair.ts) fixes most errors mechanically.
 */
import { BIOMES, type AirLane, type MapDef, type MapPortal, type Vec2 } from '../core/types';
import {
  COVERAGE_RANGE, COVERAGE_RANGE_LONG, REAL_COVERAGE, coverageField, coverageWeights, findRampsGrid, mandatoryMasks,
  routeLegsGrid, routeUsageGrid, type EntrancePath, type RouteLeg,
} from './analysis';
import { CH, DX4, DZ4, bfs, codeAt, gridFromMap, hearthIndices, isLegalCode, isWalkCode, type Grid } from './grid';

export const SKY_PRESETS = ['clear', 'overcast', 'storm', 'aurora', 'ashfall', 'dusk', 'night', 'space'] as const;
export const WEATHER_KINDS = ['none', 'rain', 'snow', 'ash', 'dust', 'embers', 'spores'] as const;

export interface MapLimits {
  minWidth: number;
  minHeight: number;
  maxSide: number;
  /** Entrance → Hearth steps: below pathMin / above pathMax is an error, below pathSoftMin a warning. */
  pathMin: number;
  pathSoftMin: number;
  pathMax: number;
  /** Hearth → nearest exit steps. */
  exitMin: number;
  exitSoftMin: number;
  /** Build pads ('B') that reach at least REAL_COVERAGE route cells — mazing must never be required. */
  minCoveredPads: number;
  maxCores: number;
}

/** Sanity bounds for a map of the given size (cells). */
export function mapLimits(width: number, height: number): MapLimits {
  const p = width + height;
  const area = width * height;
  return {
    minWidth: 12,
    minHeight: 10,
    maxSide: 64,
    pathMin: Math.round(0.45 * p),
    pathSoftMin: Math.round(0.62 * p),
    pathMax: Math.round(0.3 * area),
    exitMin: Math.max(4, Math.round(0.11 * p)),
    exitSoftMin: Math.round(0.2 * p),
    minCoveredPads: Math.max(10, Math.round(0.02 * area)),
    maxCores: 24,
  };
}

export interface MapStats {
  width: number;
  height: number;
  cells: { path: number; open: number; pads: number; structure: number; outside: number; walkable: number; buildable: number };
  levels: { min: number; max: number; ramps: number };
  /** Per entrance: steps to the Hearth, nearest exit, full run. */
  entrances: EntrancePath[];
  exits: { id: string; fromHearth: number }[];
  /** Entrance → Hearth steps over all entrances (0 when none is connected). */
  pathLength: { min: number; max: number; mean: number };
  /** Hearth → nearest exit steps (−1 when no exit is reachable). */
  exitLength: number;
  coverage: {
    range: number;
    /** Pads reaching ≥ REAL_COVERAGE route cells. */
    coveredPads: number;
    /** Pads that reach nothing even at long range. */
    deadPads: number;
    /** Pads in the top coverage band (≥ 75% of the best pad). */
    primePads: number;
    best: number;
    mean: number;
  };
  mazing: {
    openCells: number;
    /** Open cells the sim will always refuse (building there would seal a route). */
    lockedCells: number;
  };
  airLanes: number;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  stats: MapStats;
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Distance from point p to segment a–b. */
export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b.x - a.x;
  const vz = b.z - a.z;
  const len2 = vx * vx + vz * vz;
  let t = len2 > 0 ? ((p.x - a.x) * vx + (p.z - a.z) * vz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(p.x - (a.x + vx * t), p.z - (a.z + vz * t));
}

export function distToPolyline(p: Vec2, pts: readonly Vec2[]): number {
  if (!pts.length) return Infinity;
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.z - pts[0].z);
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i], pts[i + 1]));
  return best;
}

/** True when every cell from (x,z)+dir to the map edge is outside the platform. */
export function rayIsClear(g: Grid, x: number, z: number, dir: Vec2): boolean {
  let cx = x + dir.x;
  let cz = z + dir.z;
  while (cx >= 0 && cz >= 0 && cx < g.w && cz < g.h) {
    if (g.cells[cz * g.w + cx] !== CH.OUT) return false;
    cx += dir.x;
    cz += dir.z;
  }
  return true;
}

/** Centre of the 2×2 Hearth block in cell-index coordinates (cell i spans [i−0.5, i+0.5]). */
export function hearthCentre(map: MapDef): Vec2 {
  return { x: map.hearth.x + 0.5, z: map.hearth.z + 0.5 };
}

export interface LockedOpen {
  /** Open cells that cut an entrance from the Hearth or the Hearth from every exit. */
  hard: number[];
  /** Open cells that only cut off some of several exits. */
  soft: number[];
}

/** Open-floor cells on which the sim can never allow a tower (they are the only way through). */
export function lockedOpenCells(g: Grid, legs: readonly RouteLeg[]): LockedOpen {
  const live = legs.filter((l) => l.length >= 0);
  const candidates = new Set<number>();
  for (const l of live) for (const c of l.cells) if (g.cells[c] === CH.OPEN) candidates.add(c);
  const res: LockedOpen = { hard: [], soft: [] };
  if (!candidates.size) return res;
  const masks = mandatoryMasks(g, live, candidates);
  let outMask = 0;
  let inMask = 0;
  live.forEach((l, k) => { if (l.kind === 'out') outMask |= 1 << k; else inMask |= 1 << k; });
  for (const [c, mask] of masks) {
    if (!mask) continue;
    if ((mask & inMask) !== 0 || (outMask !== 0 && (mask & outMask) === outMask)) res.hard.push(c);
    else res.soft.push(c);
  }
  res.hard.sort((a, b) => a - b);
  res.soft.sort((a, b) => a - b);
  return res;
}

function listCells(g: Grid, cells: readonly number[], max = 4): string {
  const shown = cells.slice(0, max).map((i) => `(${i % g.w},${(i / g.w) | 0})`).join(' ');
  return cells.length > max ? `${shown} … +${cells.length - max}` : shown;
}

export function validateMap(map: MapDef): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const g = gridFromMap(map);
  const { w, h } = g;
  const lim = mapLimits(w, h);

  // ── header
  if (typeof map.id !== 'string' || !map.id) errors.push('map.id is missing');
  if (typeof map.name !== 'string' || !map.name.trim()) errors.push('map.name is missing');
  if (!(BIOMES as readonly string[]).includes(map.biome)) errors.push(`unknown biome "${String(map.biome)}"`);
  if (!isInt(map.coreCount) || map.coreCount < 1 || map.coreCount > lim.maxCores) errors.push(`coreCount ${String(map.coreCount)} is outside 1–${lim.maxCores}`);

  // ── dimensions & legend
  if (!isInt(map.width) || !isInt(map.height)) errors.push('width/height must be integers');
  else {
    if (map.width < lim.minWidth || map.height < lim.minHeight) errors.push(`map ${map.width}×${map.height} is smaller than ${lim.minWidth}×${lim.minHeight}`);
    if (map.width > lim.maxSide || map.height > lim.maxSide) errors.push(`map ${map.width}×${map.height} is larger than ${lim.maxSide} cells a side`);
  }
  if (!Array.isArray(map.cells)) errors.push('cells is not an array of rows');
  else {
    if (map.cells.length !== map.height) errors.push(`cells has ${map.cells.length} rows, height is ${map.height}`);
    const badLen: number[] = [];
    let badChars = 0;
    let firstBad = '';
    map.cells.forEach((row, z) => {
      if (typeof row !== 'string' || row.length !== map.width) { badLen.push(z); return; }
      for (let x = 0; x < row.length; x++) {
        if (!isLegalCode(row.charCodeAt(x))) { badChars++; if (!firstBad) firstBad = `"${row[x]}" at (${x},${z})`; }
      }
    });
    if (badLen.length) errors.push(`cells rows ${badLen.slice(0, 5).join(',')} are not ${map.width} characters wide`);
    if (badChars) errors.push(`${badChars} cells use characters outside the legend (first ${firstBad})`);
  }
  if (map.levels !== undefined) {
    if (!Array.isArray(map.levels) || map.levels.length !== map.height) errors.push('levels must have one row per map row');
    else if (map.levels.some((r) => typeof r !== 'string' || r.length !== map.width || /[^0-9]/.test(r))) errors.push('levels rows must be digit strings as wide as the map');
  }

  // ── cell census
  const census = { path: 0, open: 0, pads: 0, structure: 0, outside: 0, walkable: 0, buildable: 0 };
  let minL = 9;
  let maxL = 0;
  for (let i = 0; i < g.cells.length; i++) {
    const c = g.cells[i];
    if (c === CH.OUT) { census.outside++; continue; }
    minL = Math.min(minL, g.levels[i]);
    maxL = Math.max(maxL, g.levels[i]);
    if (c === CH.PATH) census.path++;
    else if (c === CH.OPEN) census.open++;
    else if (c === CH.PAD) census.pads++;
    else if (c === CH.BLOCK) census.structure++;
    if (isWalkCode(c)) census.walkable++;
  }
  census.buildable = census.open + census.pads;
  if (minL > maxL) minL = 0;
  if (maxL > 4) warnings.push(`levels go up to ${maxL}: walls above 4 levels dwarf the towers`);

  // ── hearth block
  const hcells = hearthIndices(g);
  let hearthOk = false;
  if (!map.hearth || !isInt(map.hearth.x) || !isInt(map.hearth.z)) errors.push('hearth must be an integer cell');
  if (hcells.length !== 4) errors.push(`the Hearth must be exactly one 2×2 block of 'H' cells (found ${hcells.length} 'H' cells)`);
  else {
    const x0 = hcells[0] % w;
    const z0 = (hcells[0] / w) | 0;
    const block = [z0 * w + x0, z0 * w + x0 + 1, (z0 + 1) * w + x0, (z0 + 1) * w + x0 + 1];
    if (x0 + 1 >= w || z0 + 1 >= h || block.some((b, k) => b !== hcells[k])) errors.push("the four 'H' cells do not form a 2×2 block");
    else {
      hearthOk = true;
      if (hcells.some((c) => g.levels[c] !== g.levels[hcells[0]])) errors.push('the Hearth block is not level');
      if (map.hearth && isInt(map.hearth.x) && isInt(map.hearth.z)) {
        const hi = map.hearth.z * w + map.hearth.x;
        if (!hcells.includes(hi) || map.hearth.x < 0 || map.hearth.x >= w) errors.push(`hearth (${map.hearth.x},${map.hearth.z}) is not on the 'H' block at (${x0},${z0})`);
        else if (hi !== hcells[0]) warnings.push(`hearth should name the top-left cell of the block (${x0},${z0})`);
      }
    }
  }

  // ── portals
  const entrances = Array.isArray(map.entrances) ? map.entrances : [];
  const exits = Array.isArray(map.exits) ? map.exits : [];
  if (!entrances.length) errors.push('the map has no entrance');
  if (!exits.length) errors.push('the map has no exit');
  const entAt = new Set<number>();
  const exitAt = new Set<number>();
  const checkPortals = (list: readonly MapPortal[], kind: 'entrance' | 'exit', at: Set<number>): void => {
    const ids = new Set<string>();
    for (const p of list) {
      const label = `${kind} ${String(p?.id)}`;
      if (!p || typeof p.id !== 'string' || !p.id) { errors.push(`${kind} without an id`); continue; }
      if (ids.has(p.id)) errors.push(`duplicate ${kind} id "${p.id}"`);
      ids.add(p.id);
      if (!isInt(p.x) || !isInt(p.z) || p.x < 0 || p.z < 0 || p.x >= w || p.z >= h) { errors.push(`${label} is outside the map`); continue; }
      const i = p.z * w + p.x;
      if (at.has(i)) errors.push(`two ${kind}s share cell (${p.x},${p.z})`);
      at.add(i);
      const c = g.cells[i];
      const want = kind === 'entrance' ? CH.ENT : CH.EXIT;
      if (c !== want && c !== CH.GATE) errors.push(`${label} at (${p.x},${p.z}) sits on '${String.fromCharCode(c)}', expected '${String.fromCharCode(want)}' or 'G'`);
      if (!p.dir || !isInt(p.dir.x) || !isInt(p.dir.z) || Math.abs(p.dir.x) + Math.abs(p.dir.z) !== 1) { errors.push(`${label} dir must be a unit grid vector`); continue; }
      if (codeAt(g, p.x + p.dir.x, p.z + p.dir.z) !== CH.OUT || !rayIsClear(g, p.x, p.z, p.dir)) {
        errors.push(`${label} at (${p.x},${p.z}) is not on the rim: dir (${p.dir.x},${p.dir.z}) must point straight out of the platform`);
      } else {
        const ox = p.x + p.dir.x;
        const oz = p.z + p.dir.z;
        if (ox < 0 || oz < 0 || ox >= w || oz >= h) warnings.push(`${label} sits on the outermost row/column: no margin for the portal structure`);
      }
      if (!isWalkCode(codeAt(g, p.x - p.dir.x, p.z - p.dir.z))) warnings.push(`${label}: the route turns right at the portal mouth`);
    }
  };
  checkPortals(entrances, 'entrance', entAt);
  checkPortals(exits, 'exit', exitAt);
  for (let i = 0; i < g.cells.length; i++) {
    const c = g.cells[i];
    const where = `(${i % w},${(i / w) | 0})`;
    if (c === CH.ENT && !entAt.has(i)) errors.push(`'E' cell at ${where} has no entrance portal`);
    else if (c === CH.EXIT && !exitAt.has(i)) errors.push(`'X' cell at ${where} has no exit portal`);
    else if (c === CH.GATE && !(entAt.has(i) && exitAt.has(i))) errors.push(`'G' cell at ${where} needs both an entrance and an exit portal`);
  }

  // ── connectivity
  const hearthSrc = hearthOk ? hcells : hcells.slice(0, 4);
  const dH = bfs(g, hearthSrc);
  const legs = routeLegsGrid(g, map);
  const inLegs = legs.filter((l) => l.kind === 'in');
  const outLegs = legs.filter((l) => l.kind === 'out');
  for (const l of inLegs) if (l.length < 0) errors.push(`entrance ${l.portal} cannot reach the Hearth`);
  for (const l of outLegs) if (l.length < 0) errors.push(`exit ${l.portal} cannot be reached from the Hearth`);
  const islands: number[] = [];
  for (let i = 0; i < g.cells.length; i++) if (isWalkCode(g.cells[i]) && dH[i] < 0) islands.push(i);
  if (islands.length && hcells.length) errors.push(`${islands.length} walkable cells are cut off from the Hearth: ${listCells(g, islands)}`);

  // ── ramps & cliffs
  const ramps = findRampsGrid(g);
  const badRamps = ramps.filter((r) => !r.legal).map((r) => r.z * w + r.x);
  if (badRamps.length) errors.push(`${badRamps.length} ramp cells are not '=': ${listCells(g, badRamps)}`);
  const ambiguous = ramps.filter((r) => r.ambiguous).map((r) => r.z * w + r.x);
  if (ambiguous.length) warnings.push(`${ambiguous.length} ramp cells climb in two directions: ${listCells(g, ambiguous)}`);
  let cliffs = 0;
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const i = z * w + x;
      if (!isWalkCode(g.cells[i])) continue;
      if (x + 1 < w && isWalkCode(g.cells[i + 1]) && Math.abs(g.levels[i] - g.levels[i + 1]) > 1) cliffs++;
      if (z + 1 < h && isWalkCode(g.cells[i + w]) && Math.abs(g.levels[i] - g.levels[i + w]) > 1) cliffs++;
    }
  }
  if (cliffs) warnings.push(`${cliffs} pairs of adjacent walkable cells differ by more than one level (not connected)`);

  // ── path lengths
  const inLens = inLegs.filter((l) => l.length >= 0).map((l) => l.length);
  for (const l of inLegs) {
    if (l.length < 0) continue;
    if (l.length < lim.pathMin) errors.push(`entrance ${l.portal} is only ${l.length} steps from the Hearth (minimum ${lim.pathMin} for ${w}×${h})`);
    else if (l.length < lim.pathSoftMin) warnings.push(`entrance ${l.portal} is a short run: ${l.length} steps (comfortable from ${lim.pathSoftMin})`);
    if (l.length > lim.pathMax) errors.push(`entrance ${l.portal} is ${l.length} steps from the Hearth (maximum ${lim.pathMax} for ${w}×${h})`);
  }
  let exitLength = -1;
  for (const l of outLegs) if (l.length >= 0 && (exitLength < 0 || l.length < exitLength)) exitLength = l.length;
  if (exitLength >= 0) {
    if (exitLength < lim.exitMin) errors.push(`the nearest exit is only ${exitLength} steps from the Hearth (minimum ${lim.exitMin})`);
    else if (exitLength < lim.exitSoftMin) warnings.push(`the nearest exit is close to the Hearth: ${exitLength} steps (comfortable from ${lim.exitSoftMin})`);
  }
  if (inLens.length > 1 && Math.max(...inLens) > 3 * Math.min(...inLens)) warnings.push('entrance routes are very uneven (longest is over 3× the shortest)');

  // ── buildable cells & coverage (pads only: mazing must never be required)
  const usage = routeUsageGrid(g, legs);
  const wts = coverageWeights(g, usage);
  const isPad = (i: number): boolean => g.cells[i] === CH.PAD;
  const cov = coverageField(g, wts, COVERAGE_RANGE, isPad);
  const covLong = coverageField(g, wts, COVERAGE_RANGE_LONG, isPad);
  let covered = 0;
  let dead = 0;
  let best = 0;
  let sum = 0;
  const deadCells: number[] = [];
  for (let i = 0; i < g.cells.length; i++) {
    if (!isPad(i)) continue;
    if (cov[i] >= REAL_COVERAGE) covered++;
    if (covLong[i] <= 0) { dead++; deadCells.push(i); }
    best = Math.max(best, cov[i]);
    sum += cov[i];
  }
  let prime = 0;
  for (let i = 0; i < g.cells.length; i++) if (isPad(i) && best > 0 && cov[i] >= 0.75 * best) prime++;
  if (covered < lim.minCoveredPads) errors.push(`only ${covered} build pads really cover the route (need ${lim.minCoveredPads}): the map must be defensible without mazing`);
  if (dead) warnings.push(`${dead} build pads reach no route cell even at long range: ${listCells(g, deadCells)}`);

  // ── open-floor mazing
  const locked = lockedOpenCells(g, legs);
  if (census.open > 0) {
    if (locked.hard.length) warnings.push(`${locked.hard.length} open cells can never be built on (only way through): ${listCells(g, locked.hard)} — make them '='`);
    if (locked.soft.length) warnings.push(`${locked.soft.length} open cells are the only way to one of the exits: ${listCells(g, locked.soft)}`);
    const onRoute = legs.reduce((n, l) => n + l.cells.filter((c) => g.cells[c] === CH.OPEN).length, 0);
    const legal = census.open - locked.hard.length;
    // (a two-cell loop valve is a legitimate field of its own, so only the locked share matters)
    if (onRoute > 0 && (legal === 0 || locked.hard.length * 2 > census.open)) {
      errors.push(`open floor leaves no legal build: ${locked.hard.length} of ${census.open} open cells are the only way through`);
    }
    let touching = 0;
    for (const hc of hcells) {
      for (let k = 0; k < 4; k++) if (codeAt(g, (hc % w) + DX4[k], ((hc / w) | 0) + DZ4[k]) === CH.OPEN) touching++;
    }
    if (touching) warnings.push('open floor touches the Hearth: towers can be walled right against the core housing');
  }

  // ── air lanes
  const lanes: AirLane[] = Array.isArray(map.airLanes) ? map.airLanes : [];
  if (map.airLanes !== undefined && !Array.isArray(map.airLanes)) errors.push('airLanes must be an array');
  const laneIds = new Set<string>();
  const entIds = new Set(entrances.map((e) => e?.id));
  for (const lane of lanes) {
    const label = `air lane ${String(lane?.id)}`;
    if (!lane || typeof lane.id !== 'string' || !lane.id) { errors.push('air lane without an id'); continue; }
    if (laneIds.has(lane.id)) errors.push(`duplicate air lane id "${lane.id}"`);
    if (entIds.has(lane.id)) errors.push(`${label} shares its id with an entrance (spawn groups could not tell them apart)`);
    laneIds.add(lane.id);
    const pts = Array.isArray(lane.points) ? lane.points : [];
    if (pts.length < 2) { errors.push(`${label} needs at least two points`); continue; }
    if (pts.some((p) => !p || !isNum(p.x) || !isNum(p.z))) { errors.push(`${label} has a non-numeric point`); continue; }
    if (pts.some((p) => p.x < -0.5 || p.z < -0.5 || p.x > w - 0.5 || p.z > h - 0.5)) errors.push(`${label} leaves the map bounds`);
    if (hearthOk && distToPolyline({ x: (hcells[0] % w) + 0.5, z: ((hcells[0] / w) | 0) + 0.5 }, pts) > 1.0) {
      errors.push(`${label} does not pass over the Hearth`);
    }
    const rimDist = (p: Vec2): number => Math.min(p.x, p.z, w - 1 - p.x, h - 1 - p.z);
    if (rimDist(pts[0]) > 2.5 || rimDist(pts[pts.length - 1]) > 2.5) warnings.push(`${label} should start and end at the map rim`);
  }

  // ── env
  if (map.env) {
    const e = map.env;
    if (e.sky !== undefined && !(SKY_PRESETS as readonly string[]).includes(e.sky)) errors.push(`unknown sky preset "${String(e.sky)}"`);
    if (e.weather !== undefined && !(WEATHER_KINDS as readonly string[]).includes(e.weather)) errors.push(`unknown weather "${String(e.weather)}"`);
    if (e.timeOfDay !== undefined && (!isNum(e.timeOfDay) || e.timeOfDay < 0 || e.timeOfDay > 24)) errors.push('env.timeOfDay must be 0–24');
    if (e.fogDensity !== undefined && (!isNum(e.fogDensity) || e.fogDensity < 0 || e.fogDensity > 0.05)) errors.push('env.fogDensity must be 0–0.05');
    if (e.weatherIntensity !== undefined && (!isNum(e.weatherIntensity) || e.weatherIntensity < 0 || e.weatherIntensity > 1)) errors.push('env.weatherIntensity must be 0–1');
    if (e.windStrength !== undefined && (!isNum(e.windStrength) || e.windStrength < 0 || e.windStrength > 1)) errors.push('env.windStrength must be 0–1');
    if (e.exposure !== undefined && (!isNum(e.exposure) || e.exposure <= 0 || e.exposure > 4)) errors.push('env.exposure must be in (0, 4]');
    if (e.fogColor !== undefined && !/^#[0-9a-fA-F]{6}$/.test(String(e.fogColor))) errors.push('env.fogColor must be a #rrggbb colour');
  }

  // ── stats
  let exitId: string | null = null;
  for (const l of outLegs) if (l.length === exitLength && l.length >= 0 && exitId === null) exitId = l.portal;
  const stats: MapStats = {
    width: w,
    height: h,
    cells: census,
    levels: { min: minL, max: maxL, ramps: ramps.length },
    entrances: entrances.filter((e) => e && typeof e.id === 'string').map((e) => {
      const leg = inLegs.find((l) => l.portal === e.id);
      const toHearth = leg ? leg.length : -1;
      return { id: e.id, x: e.x, z: e.z, toHearth, exitId, hearthToExit: exitLength, total: toHearth >= 0 && exitLength >= 0 ? toHearth + exitLength : -1 };
    }),
    exits: outLegs.map((l) => ({ id: l.portal, fromHearth: l.length })),
    pathLength: {
      min: inLens.length ? Math.min(...inLens) : 0,
      max: inLens.length ? Math.max(...inLens) : 0,
      mean: inLens.length ? inLens.reduce((a, b) => a + b, 0) / inLens.length : 0,
    },
    exitLength,
    coverage: { range: COVERAGE_RANGE, coveredPads: covered, deadPads: dead, primePads: prime, best, mean: census.pads ? sum / census.pads : 0 },
    mazing: { openCells: census.open, lockedCells: locked.hard.length },
    airLanes: lanes.length,
  };
  return { ok: errors.length === 0, errors, warnings, stats };
}
