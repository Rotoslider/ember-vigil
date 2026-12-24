/**
 * generateMap — seeded, designer-style procedural maps.
 *
 * Pipeline: archetype builder (macro layout on a coarse lattice) → realise on the grid → elevation
 * plateaus + ramps → pads/structure by coverage → air lanes, env, name → validateMap → repairMap →
 * retry with the next sub-seed. Deterministic per options; always returns a map that validates.
 */
import { BIOMES, type BiomeId, type EnvSettings, type MapDef, type Vec2 } from '../core/types';
import { Rng, clamp, hashString } from '../core/util';
import { routeLegsGrid, routeUsageGrid } from './analysis';
import { ARCHETYPES, ARCHETYPE_INFO, BUILDERS, addPlaza, type Archetype, type BuildCtx, type ExitMode } from './archetypes';
import { dress } from './dressing';
import { ELEVATION_STYLES, applyElevation, type ElevationStyle } from './elevation';
import { pickEnv, planAirLanes } from './env';
import { CH, gridCellRows, gridLevelRows, hasElevation, isBuildCode, makeGrid, type Grid } from './grid';
import type { MacroLayout } from './lattice';
import { generateMapLore, generateMapName } from './names';
import { realise } from './realise';
import { repairMap } from './repair';
import { distToPolyline, lockedOpenCells, mapLimits, validateMap, type ValidationResult } from './validate';

export type MapSize = 'small' | 'medium' | 'large';
export const MAP_SIZE_NAMES = ['small', 'medium', 'large'] as const;

interface SizeConfig {
  width: number;
  height: number;
  /** Lattice lines along x / z (inclusive ranges). */
  nx: [number, number];
  nz: [number, number];
  /** Steps wanted on the main entrance → Hearth run. */
  targetCells: number;
  maxGap: number;
  pads: [number, number];
  strongpoints: number;
  perches: number;
  cores: number;
  /** Steps a thief should at least have to run from the Hearth: nothing else decides so much (docs/SKIRMISH.md). */
  minExit: number;
}

export const MAP_SIZES: Record<MapSize, SizeConfig> = {
  small: { width: 22, height: 16, nx: [6, 7], nz: [4, 5], targetCells: 44, maxGap: 4, pads: [26, 42], strongpoints: 3, perches: 2, cores: 6, minExit: 14 },
  medium: { width: 30, height: 22, nx: [7, 9], nz: [5, 6], targetCells: 64, maxGap: 5, pads: [40, 64], strongpoints: 4, perches: 3, cores: 8, minExit: 18 },
  large: { width: 40, height: 28, nx: [9, 11], nz: [6, 8], targetCells: 90, maxGap: 6, pads: [58, 94], strongpoints: 6, perches: 5, cores: 10, minExit: 22 },
};

/** Tunable knobs shared by all archetypes (every field optional in GenerateMapOptions.params). */
export interface GenParams {
  /** Route length multiplier, 0.7 (brisk) – 1.4 (marathon). Default 1. */
  pathLength: number;
  /** 0–1 amount of open, mazeable floor; −1 = let the seed decide. */
  openField: number;
  /** 0–1 how built-up the roadside is. Default 0.5. */
  padDensity: number;
  /** 0–1 how much structure mass. Default 0.5. */
  structure: number;
  elevation: ElevationStyle | 'auto';
  /** Number of level steps (1–3); 0 = let the size decide. */
  elevationSteps: number;
  exitMode: ExitMode;
}

export const DEFAULT_PARAMS: GenParams = {
  pathLength: 1, openField: -1, padDensity: 0.5, structure: 0.5, elevation: 'auto', elevationSteps: 0, exitMode: 'auto',
};

export interface GenerateMapOptions {
  seed: number;
  biome: BiomeId;
  size: MapSize;
  entrances?: 1 | 2 | 3;
  exits?: 1 | 2;
  archetype?: Archetype;
  /** Number of air lanes (0–3). Default by size. */
  airLanes?: number;
  name?: string;
  params?: Partial<GenParams>;
  /** Overrides on top of the biome mood (ATLAS uses this). */
  env?: Partial<EnvSettings>;
  /** Pin one of the biome's moods by name (see moodNames). */
  mood?: string;
  lore?: string;
  description?: string;
  author?: 'procedural' | 'atlas';
  coreCount?: number;
}

const ARCHETYPE_WEIGHT: Record<Archetype, number> = {
  serpentine: 1.2, spiral: 1.1, crossroads: 1.1, twin_lanes: 1, open_field: 1, islands: 0.9, gauntlet_loop: 1, ring: 1,
};
/** Building cells a flyer must pass on its way in. */
const MIN_FLAK = 12;
const PLAZA_ARCHETYPES: readonly Archetype[] = ['serpentine', 'crossroads', 'twin_lanes', 'spiral', 'islands'];

function weighted<T extends string>(rng: Rng, weights: Record<T, number>, keys: readonly T[]): T {
  let total = 0;
  for (const k of keys) total += weights[k];
  let r = rng.next() * total;
  for (const k of keys) { r -= weights[k]; if (r < 0) return k; }
  return keys[keys.length - 1];
}

function pickEntrances(archetype: Archetype, size: MapSize, rng: Rng): 1 | 2 | 3 {
  const r = rng.next();
  if (archetype === 'crossroads') return size === 'small' || r < 0.65 ? 2 : 3; // one road does not cross anything
  if (archetype === 'twin_lanes') return r < 0.75 ? 2 : r < 0.9 || size === 'small' ? 1 : 3;
  if (size === 'small') return r < 0.65 ? 1 : 2;
  if (size === 'medium') return r < 0.45 ? 1 : r < 0.9 ? 2 : 3;
  return r < 0.3 ? 1 : r < 0.8 ? 2 : 3;
}

export interface FinishContext {
  seed: number;
  biome: BiomeId;
  size: MapSize;
  archetype: Archetype;
  params: GenParams;
  airLanes?: number;
  name?: string;
  env?: Partial<EnvSettings>;
  /** Pin one of the biome's moods by name (see moodNames). */
  mood?: string;
  lore?: string;
  description?: string;
  author?: 'procedural' | 'atlas';
  coreCount?: number;
}

function pickElevation(c: FinishContext, rng: Rng): { style: ElevationStyle; steps: number } {
  let style = c.params.elevation;
  if (style === 'auto') {
    const r = rng.next();
    style = r < 0.16 ? 'flat' : r < 0.44 ? 'citadel' : r < 0.6 ? 'basin' : r < 0.84 ? 'shelf' : 'mesa';
  }
  let steps = c.params.elevationSteps;
  if (!steps) {
    const r = rng.next();
    steps = c.size === 'small' ? (r < 0.7 ? 1 : 2) : c.size === 'medium' ? (r < 0.5 ? 1 : 2) : r < 0.25 ? 1 : r < 0.8 ? 2 : 3;
  }
  return { style, steps: clamp(Math.round(steps), 1, 3) };
}

/** Air lanes with something to shoot them from: cells to build on within reach of the way in. */
function lanesOverDeck(g: Grid, plan: () => MapDef['airLanes']): MapDef['airLanes'] {
  const deck: Vec2[] = [];
  for (let i = 0; i < g.cells.length; i++) if (isBuildCode(g.cells[i])) deck.push({ x: i % g.w, z: (i / g.w) | 0 });
  let best = plan();
  let most = -1;
  for (let k = 0, lanes = best; k < 6; k++, lanes = plan()) {
    const reach = Math.min(...(lanes ?? []).map((l) => deck.filter((c) => distToPolyline(c, l.points.slice(0, -1)) <= 4).length));
    if (reach > most) { most = reach; best = lanes; }
    if (most >= MIN_FLAK) break;
  }
  return best;
}

/** Turn a finished macro layout into a full MapDef (not yet validated). Null when it will not fit. */
export function finishLayout(L: MacroLayout, c: FinishContext, rng: Rng): MapDef | null {
  const cfg = MAP_SIZES[c.size];
  const { width: w, height: h } = cfg;
  const r = realise(L, w, h, rng, cfg.maxGap);
  if (!r || !r.entrances.length || !r.exits.length) return null;
  const g = r.g;
  const portals = { entrances: r.entrances, exits: r.exits };

  const elev = pickElevation(c, rng);
  const elevation = applyElevation(g, elev.style, elev.steps, rng);

  const usage = routeUsageGrid(g, routeLegsGrid(g, portals));
  const lim = mapLimits(w, h);
  const density = clamp(c.params.padDensity, 0, 1);
  dress(g, { bare: r.bare, entrances: r.entrances, exits: r.exits, usage }, {
    padDensity: density,
    structure: clamp(c.params.structure, 0, 1),
    minPads: Math.round(cfg.pads[0] * (0.8 + 0.4 * density)),
    maxPads: Math.round(cfg.pads[1] * (0.8 + 0.4 * density)),
    strongpoints: cfg.strongpoints,
    perches: cfg.perches,
    minCovered: Math.round(lim.minCoveredPads * 1.5),
  }, rng);

  // open cells that can never take a tower become plain path (no false promises on the build grid)
  for (let pass = 0; pass < 3; pass++) {
    const locked = lockedOpenCells(g, routeLegsGrid(g, portals));
    if (!locked.hard.length && !locked.soft.length) break;
    for (const cell of [...locked.hard, ...locked.soft]) g.cells[cell] = CH.PATH;
  }

  const lanes = c.airLanes ?? (c.size === 'small' ? 1 : c.size === 'medium' ? rng.int(1, 2) : 2);
  const env = { ...pickEnv(c.biome, rng, c.mood) };
  const mood = env.mood;
  const { mood: _drop, ...envSettings } = env;
  void _drop;
  const info = ARCHETYPE_INFO[c.archetype];
  const openCells = g.cells.reduce((acc, code) => acc + (code === CH.OPEN ? 1 : 0), 0);
  const description = c.description ?? [
    info.label,
    `${r.entrances.length} ${r.entrances.length === 1 ? 'entrance' : 'entrances'}, ${r.exits.length} ${r.exits.length === 1 ? 'exit' : 'exits'}`,
    elevation.style === 'flat' ? 'level ground' : `${elevation.style} elevation (${elevation.maxLevel + 1} levels)`,
    openCells > 0 ? `${openCells} cells of open floor` : '',
    mood,
  ].filter(Boolean).join(' · ');
  const map: MapDef = {
    id: `${c.author === 'atlas' ? 'atlas' : 'proc'}-${c.biome}-${c.archetype}-${(c.seed >>> 0).toString(36)}`,
    name: c.name?.trim() || generateMapName(c.seed, c.biome),
    biome: c.biome,
    width: w,
    height: h,
    cells: gridCellRows(g),
    entrances: r.entrances,
    exits: r.exits,
    hearth: r.hearth,
    coreCount: clamp(Math.round(c.coreCount ?? cfg.cores), 1, 24),
    airLanes: lanesOverDeck(g, () => planAirLanes(w, h, r.hearth, r.entrances, clamp(Math.round(lanes), 0, 3), rng)),
    env: { ...envSettings, ...(c.env ?? {}) },
    seed: c.seed >>> 0,
    meta: {
      author: c.author ?? 'procedural',
      description,
      lore: c.lore?.trim() || generateMapLore(c.seed, c.biome, c.archetype),
      tags: [c.archetype, c.size, elevation.style, ...L.tags, ...(openCells > 0 ? ['mazing'] : [])],
    },
  };
  if (hasElevation(g)) map.levels = gridLevelRows(g);
  return map;
}

/** Designer checks on top of validateMap: used to prefer a better sub-seed while attempts remain. */
export function qualityIssues(v: ValidationResult, size: MapSize, pathLength = 1): string[] {
  const cfg = MAP_SIZES[size];
  const lim = mapLimits(cfg.width, cfg.height);
  const out: string[] = [];
  const s = v.stats;
  if (s.pathLength.min < lim.pathSoftMin) out.push(`short entrance run (${s.pathLength.min})`);
  if (s.exitLength >= 0 && s.exitLength < cfg.minExit) out.push(`short exit run (${s.exitLength})`);
  const target = cfg.targetCells * pathLength;
  if (s.pathLength.max < target * 0.62) out.push(`main run ${s.pathLength.max} is well under the ${Math.round(target)} target`);
  if (s.pathLength.max > target * 1.75) out.push(`main run ${s.pathLength.max} is well over the ${Math.round(target)} target`);
  if (s.coverage.deadPads > 0) out.push(`${s.coverage.deadPads} dead pads`);
  if (s.mazing.lockedCells > 0) out.push('locked open cells');
  if (v.warnings.some((wn) => wn.includes('climb in two directions') || wn.includes('differ by more than one level'))) out.push('awkward elevation');
  return out;
}

export interface GenerationTrace {
  attempts: number;
  archetype: Archetype;
  repaired: boolean;
  fallback: boolean;
  issues: string[];
}

/** generateMap plus a trace of how it got there (attempt count, repairs) for tools and tests. */
export function generateMapTraced(opts: GenerateMapOptions): { map: MapDef; trace: GenerationTrace } {
  const size: MapSize = (MAP_SIZE_NAMES as readonly string[]).includes(opts.size) ? opts.size : 'medium';
  const biome: BiomeId = (BIOMES as readonly string[]).includes(opts.biome) ? opts.biome : 'verdant';
  const cfg = MAP_SIZES[size];
  const seed = (Number.isFinite(opts.seed) ? Math.floor(opts.seed) : 1) >>> 0;
  const params: GenParams = { ...DEFAULT_PARAMS, ...(opts.params ?? {}) };
  params.pathLength = clamp(Number(params.pathLength) || 1, 0.7, 1.4);
  if (!(ELEVATION_STYLES as readonly string[]).includes(params.elevation) && params.elevation !== 'auto') params.elevation = 'auto';
  const wanted = opts.archetype && (ARCHETYPES as readonly string[]).includes(opts.archetype) ? opts.archetype : undefined;
  let fallbackOk: { map: MapDef; trace: GenerationTrace } | null = null;

  // chosen once per seed, so archetypes that need more tries are not crowded out by the easy ones
  const chosen: Archetype = wanted ?? weighted(new Rng((seed ^ hashString(`archetype:${biome}:${size}`)) >>> 0), ARCHETYPE_WEIGHT, ARCHETYPES);

  const MAX = 40;
  for (let attempt = 0; attempt < MAX; attempt++) {
    const rng = new Rng((seed ^ Math.imul(attempt + 1, 0x9e3779b1) ^ hashString(`${biome}:${size}`)) >>> 0);
    // late attempts fall back to the most forgiving archetype and the simplest request
    const desperate = attempt >= 34;
    const archetype: Archetype = desperate ? 'serpentine' : chosen;
    const entrances = (attempt >= 37 ? 1 : opts.entrances ?? pickEntrances(archetype, size, rng)) as 1 | 2 | 3;
    const exits = (attempt >= 37 ? 1 : opts.exits ?? (size !== 'small' && rng.chance(0.2) ? 2 : 1)) as 1 | 2;
    let nx = rng.int(cfg.nx[0], cfg.nx[1]);
    let nz = rng.int(cfg.nz[0], cfg.nz[1]);
    if (archetype === 'islands') { nx = Math.max(nx, cfg.nx[0] + 1); }
    const transpose = archetype !== 'islands' && (nz >= 6 || archetype === 'serpentine' || archetype === 'spiral') && rng.chance(archetype === 'serpentine' ? 0.3 : 0.25);
    const meanGap = ((cfg.width - 5) / (nx - 1) + (cfg.height - 5) / (nz - 1)) / 2;
    let openField = params.openField;
    if (openField < 0) openField = archetype === 'open_field' ? rng.range(0.4, 1) : rng.chance(0.4) ? rng.range(0.35, 0.85) : 0;
    const ctx: BuildCtx = {
      nx: transpose ? nz : nx,
      nz: transpose ? nx : nz,
      rng,
      entrances,
      exits,
      targetNodes: Math.max(5, Math.round((cfg.targetCells * params.pathLength) / meanGap) + 1),
      openField,
      exitMode: params.exitMode,
    };
    let layout = BUILDERS[archetype](ctx);
    if (!layout) continue;
    if (PLAZA_ARCHETYPES.includes(archetype) && openField > 0.15 && rng.chance(Math.min(0.9, openField + 0.2))) {
      const big = openField > 0.6 && size !== 'small';
      if (addPlaza(layout, rng, big ? 3 : 2, big ? 3 : 2) && size === 'large' && rng.chance(openField * 0.6)) addPlaza(layout, rng, 2, 2);
    }
    layout = layout.transformed({ transpose, flipX: rng.chance(0.5), flipZ: rng.chance(0.5) });
    let map = finishLayout(layout, { ...opts, seed, biome, size, archetype, params }, rng);
    if (!map) continue;
    let v = validateMap(map);
    let repaired = false;
    if (!v.ok) {
      map = repairMap(map);
      v = validateMap(map);
      repaired = true;
      if (!v.ok) continue;
      map.meta = { ...(map.meta ?? { author: 'procedural' }), tags: [...(map.meta?.tags ?? []), 'repaired'] };
    }
    const issues = qualityIssues(v, size, params.pathLength);
    const result = { map, trace: { attempts: attempt + 1, archetype, repaired, fallback: desperate, issues } };
    if (!issues.length || (attempt >= 20 && !fallbackOk)) return result;
    // valid but not pretty: keep it in the back pocket and look for a better sub-seed
    if (!fallbackOk || issues.length < fallbackOk.trace.issues.length) fallbackOk = result;
    if (attempt >= 20) break;
  }
  if (fallbackOk) return fallbackOk;
  const map = emergencyMap(seed, biome, size, opts.name);
  return { map, trace: { attempts: MAX, archetype: 'serpentine', repaired: false, fallback: true, issues: ['emergency layout'] } };
}

/**
 * Generate a skirmish map. Deterministic for a given options object; the result always passes
 * validateMap (generate → validate → repair → retry with the next sub-seed → emergency layout).
 */
export function generateMap(opts: GenerateMapOptions): MapDef {
  return generateMapTraced(opts).map;
}

/**
 * Last resort: a plain three-lane switchback drawn straight onto the grid, valid for every size.
 * Never reached in the 2000-seed sweep; it exists so generateMap cannot fail.
 */
export function emergencyMap(seed: number, biome: BiomeId, size: MapSize, name?: string): MapDef {
  const cfg = MAP_SIZES[size];
  const { width: w, height: h } = cfg;
  const g: Grid = makeGrid(w, h);
  const z1 = 3;
  const z2 = Math.floor(h / 2);
  const z3 = h - 4;
  const set = (x: number, z: number, c: number): void => { g.cells[z * w + x] = c; };
  for (let x = 1; x <= w - 4; x++) set(x, z1, CH.PATH);
  for (let z = z1; z <= z2; z++) set(w - 4, z, CH.PATH);
  for (let x = 3; x <= w - 4; x++) set(x, z2, CH.PATH);
  for (let z = z2; z <= z3; z++) set(3, z, CH.PATH);
  for (let x = 3; x <= w - 2; x++) set(x, z3, CH.PATH);
  const hx = w - 10;
  for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) set(hx + dx, z3 + dz, CH.HEARTH);
  set(1, z1, CH.ENT);
  set(w - 2, z3, CH.EXIT);
  let k = 0;
  for (let z = 1; z <= h - 2; z++) {
    for (let x = 1; x <= w - 2; x++) {
      if (g.cells[z * w + x] !== CH.OUT) continue;
      let near = false;
      for (let dz = -1; dz <= 1 && !near; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const c = g.cells[(z + dz) * w + x + dx];
          if (c === CH.PATH || c === CH.HEARTH) { near = true; break; }
        }
      }
      const portalFlank = (x === 1 && Math.abs(z - z1) === 1) || (x === w - 2 && Math.abs(z - z3) === 1);
      if (near) set(x, z, portalFlank || k++ % 4 === 3 ? CH.BLOCK : CH.PAD);
    }
  }
  const rng = new Rng(seed ^ 0x51ed270b);
  const entrances = [{ id: 'A', x: 1, z: z1, dir: { x: -1, z: 0 } }];
  const { mood: _mood, ...env } = pickEnv(biome, rng);
  void _mood;
  return {
    id: `proc-${biome}-emergency-${(seed >>> 0).toString(36)}`,
    name: name?.trim() || generateMapName(seed, biome),
    biome,
    width: w,
    height: h,
    cells: gridCellRows(g),
    entrances,
    exits: [{ id: 'X', x: w - 2, z: z3, dir: { x: 1, z: 0 } }],
    hearth: { x: hx, z: z3 },
    coreCount: cfg.cores,
    airLanes: planAirLanes(w, h, { x: hx, z: z3 }, entrances, 1, rng),
    env,
    seed: seed >>> 0,
    meta: { author: 'procedural', description: 'Serpentine · 1 entrance, 1 exit · level ground', lore: generateMapLore(seed, biome, 'serpentine'), tags: ['serpentine', size, 'flat', 'emergency'] },
  };
}
