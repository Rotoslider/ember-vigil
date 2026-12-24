/**
 * ATLAS — the survey AI designs a skirmish map with the LLM.
 *
 * One chat call returns a JSON plan: archetype + knobs, mood, name, lore, narration and (optionally)
 * a macro sketch of the route as way-points on a coarse chart grid. The sketch is drawn onto the
 * same MacroLayout lattice the procedural archetypes use, so whatever the model scribbles becomes a
 * legal one-cell road network; it is accepted only when the finished map validates and reads well.
 * Otherwise the plan's archetype and knobs drive generateMap; without an LLM the player's wish is
 * read by simple keywords. Never throws, always returns a valid map.
 */
import type { AiClient } from '../core/ai';
import { BIOMES, type BiomeId, type MapDef, type SkirmishConfig } from '../core/types';
import { Rng, clamp, hashString } from '../core/util';
import { ARCHETYPES, ARCHETYPE_INFO, finishPortals, type Archetype, type ExitMode } from './archetypes';
import { ELEVATION_STYLES, type ElevationStyle } from './elevation';
import { moodNames } from './env';
import { FIELD, FREE, MacroLayout, ROUTE, bfsPath, stretchPath } from './lattice';
import { generateMapName, sanitiseMapName, surveyNarration } from './names';
import {
  DEFAULT_PARAMS, MAP_SIZES, MAP_SIZE_NAMES, finishLayout, generateMap, qualityIssues, type GenParams, type MapSize,
} from './procedural';
import { repairMap } from './repair';
import { validateMap } from './validate';

/** 'sketch' = the LLM's own route; 'plan' = LLM-chosen archetype and knobs; 'procedural' = no usable reply. */
export type AtlasSource = 'sketch' | 'plan' | 'procedural';

export interface AtlasResult {
  map: MapDef;
  source: AtlasSource;
  /** Why a sketch was turned down, etc. (for tools and logs). */
  notes: string[];
}

export interface WishHints {
  entrances?: 1 | 2 | 3;
  exits?: 1 | 2;
  archetype?: Archetype;
  biome?: BiomeId;
  airLanes?: number;
  params: Partial<GenParams>;
}

// ───────────────────────────────────────────────────────────── the wish, read without an LLM
const NUM: Record<string, number> = { one: 1, single: 1, two: 2, twin: 2, three: 3, '1': 1, '2': 2, '3': 3 };

/** Keyword reading of the player's free-text wish: explicit counts and obvious shape words. */
export function readWish(prompt: string | undefined): WishHints {
  const t = (prompt ?? '').toLowerCase();
  const out: WishHints = { params: {} };
  const count = (noun: string): number | undefined => {
    const m = new RegExp(`\\b(one|single|two|twin|three|[1-3])\\s+(?:\\w+\\s+)?(?:${noun})`).exec(t);
    return m ? NUM[m[1]] : undefined;
  };
  const ent = count('entrances?|entries|entry|gates?|spawns?');
  if (ent) out.entrances = ent as 1 | 2 | 3;
  const ex = count('exits?');
  if (ex) out.exits = Math.min(2, ex) as 1 | 2;
  const air = count('air ?lanes?|air routes?|flight paths?');
  if (air) out.airLanes = air;
  else if (/\bno (air|flyers|flying)/.test(t)) out.airLanes = 0;
  const shapes: Array<[RegExp, Archetype]> = [
    [/spiral|coil/, 'spiral'], [/cross ?roads|junction/, 'crossroads'], [/\bring\b|circle|circular/, 'ring'],
    [/island|bridge|archipelago/, 'islands'], [/twin|parallel|merg/, 'twin_lanes'], [/\bloop|gauntlet/, 'gauntlet_loop'],
    [/open field|maze|mazing|wide open/, 'open_field'], [/serpent|snake|switchback|winding|zig/, 'serpentine'],
  ];
  for (const [re, a] of shapes) if (re.test(t)) { out.archetype = a; break; }
  const biomes: Array<[RegExp, BiomeId]> = [
    [/jungle|forest|verdant|green/, 'verdant'], [/\bice\b|icy|snow|glacier|frozen/, 'glacier'], [/desert|dune|\bsand/, 'dunes'],
    [/lava|volcan|caldera|magma/, 'caldera'], [/\bspace\b|orbit|station/, 'orbital'],
  ];
  for (const [re, b] of biomes) if (re.test(t)) { out.biome = b; break; }
  if (/open (floor|space|ground|field)|maze|mazing/.test(t)) out.params.openField = /lots|huge|big|wide|mostly/.test(t) ? 1 : 0.7;
  if (/\blong|marathon|endless/.test(t)) out.params.pathLength = 1.25;
  else if (/\bshort|brisk|quick/.test(t)) out.params.pathLength = 0.8;
  if (/\bflat\b|level ground/.test(t)) out.params.elevation = 'flat';
  else if (/hill|citadel|fortress on/.test(t)) out.params.elevation = 'citadel';
  else if (/basin|crater|pit\b|valley/.test(t)) out.params.elevation = 'basin';
  return out;
}

// ───────────────────────────────────────────────────────────── the plan (LLM reply, sanitised)
type Pt = [number, number];
interface Sketch { hearth: Pt; entrances: Pt[][]; exits: Pt[][]; fields: Array<[Pt, Pt]> }
interface AtlasPlan {
  archetype?: Archetype;
  biome?: BiomeId;
  mood?: string;
  entrances?: 1 | 2 | 3;
  exits?: 1 | 2;
  airLanes?: number;
  name?: string;
  lore?: string;
  narration: string[];
  params: Partial<GenParams>;
  sketch?: Sketch;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? clamp(n, lo, hi) : undefined;
};
const text = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/[`*_#<>{}[\]]/g, '').replace(/[\u{1F000}-\u{1FFFF}\u2600-\u27BF]/gu, '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s || undefined;
  const cut = s.slice(0, max);
  const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return stop > max * 0.4 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
};
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  return list.find((x) => x.toLowerCase() === s) ?? list.find((x) => x.toLowerCase().replace(/_/g, ' ') === s.replace(/[-_]/g, ' '));
};
const point = (v: unknown): Pt | null => {
  if (!Array.isArray(v)) return null;
  const a = num(v[0], -1, 99);
  const b = num(v[1], -1, 99);
  return a === undefined || b === undefined ? null : [Math.round(a), Math.round(b)];
};
const points = (v: unknown): Pt[] => (Array.isArray(v) ? v.slice(0, 40).map(point).filter((p): p is Pt => p !== null) : []);

function readSketch(v: unknown): Sketch | undefined {
  if (!isObj(v)) return undefined;
  const hearth = point(v.hearth);
  const routes = (r: unknown, max: number): Pt[][] => (Array.isArray(r) ? r.slice(0, max).map(points).filter((p) => p.length >= 1) : []);
  const entrances = routes(v.entrances, 3);
  if (!hearth || !entrances.length) return undefined;
  const fields = (Array.isArray(v.fields) ? v.fields.slice(0, 2) : [])
    .map(points).filter((p) => p.length >= 2).map((p): [Pt, Pt] => [p[0], p[1]]);
  return { hearth, entrances, exits: routes(v.exits, 2), fields };
}

/**
 * First {...} in a free-text reply. A reply cut off by the token limit is closed at its last complete
 * value: the shape and knobs come first in the schema, so a lost tail only costs the sketch.
 */
export function looseJson(s: string): unknown {
  const a = s.indexOf('{');
  if (a < 0) return null;
  const parse = (t: string): unknown => { try { return JSON.parse(t) as unknown; } catch { return undefined; } };
  const b = s.lastIndexOf('}');
  const whole = b > a ? parse(s.slice(a, b + 1)) : undefined;
  if (whole !== undefined) return whole;
  const body = s.slice(a, a + 12000);
  const cuts: Array<[number, string]> = [];
  const stack: string[] = [];
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; continue; }
    if (c === '"') quoted = true;
    else if (c === '{') stack.push('}');
    else if (c === '[') stack.push(']');
    else if (c === '}' || c === ']') { stack.pop(); if (!stack.length) break; }
    else if (c === ',') cuts.push([i, stack.slice().reverse().join('')]);
  }
  for (const [at, close] of cuts.reverse().slice(0, 60)) {
    const v = parse(body.slice(0, at) + close);
    if (v !== undefined) return v;
  }
  return null;
}

function readPlan(raw: unknown): AtlasPlan | null {
  if (!isObj(raw)) return null;
  const params: Partial<GenParams> = {};
  const pathLength = num(raw.pathLength, 0.7, 1.4);
  if (pathLength !== undefined) params.pathLength = pathLength;
  const openField = num(raw.openField, 0, 1);
  if (openField !== undefined) params.openField = openField;
  const padDensity = num(raw.padDensity, 0, 1);
  if (padDensity !== undefined) params.padDensity = padDensity;
  const structure = num(raw.structure, 0, 1);
  if (structure !== undefined) params.structure = structure;
  const elevation = oneOf<ElevationStyle>(raw.elevation, ELEVATION_STYLES);
  if (elevation) params.elevation = elevation;
  const exitMode = oneOf<ExitMode>(raw.exitMode, ['through', 'return', 'gate', 'auto']);
  if (exitMode) params.exitMode = exitMode;
  const plan: AtlasPlan = {
    archetype: oneOf(raw.archetype, ARCHETYPES),
    biome: oneOf(raw.biome, BIOMES),
    mood: typeof raw.mood === 'string' ? raw.mood : undefined,
    entrances: num(raw.entrances, 1, 3) as 1 | 2 | 3 | undefined,
    exits: num(raw.exits, 1, 2) as 1 | 2 | undefined,
    airLanes: num(raw.airLanes, 0, 3),
    name: text(raw.name, 48),
    lore: text(raw.lore, 420),
    narration: (Array.isArray(raw.narration) ? raw.narration : []).map((l) => text(l, 150)).filter((l): l is string => !!l).slice(0, 4),
    params,
    sketch: readSketch(raw.sketch),
  };
  if (plan.entrances) plan.entrances = Math.round(plan.entrances) as 1 | 2 | 3;
  if (plan.exits) plan.exits = Math.round(plan.exits) as 1 | 2;
  // a reply with neither a shape nor a sketch is not a design
  return plan.archetype || plan.sketch ? plan : null;
}

// ───────────────────────────────────────────────────────────── the prompt
/** Coarse chart grid per size: way-points live on these columns × rows. */
const CHART: Record<MapSize, { nx: number; nz: number }> = {
  small: { nx: 7, nz: 5 }, medium: { nx: 9, nz: 6 }, large: { nx: 11, nz: 8 },
};

function buildPrompt(cfg: SkirmishConfig, size: MapSize, biome: BiomeId | null, hints: WishHints, seed: number): { system: string; user: string } {
  const { nx, nz } = CHART[size];
  const biomes = biome ? [biome] : [...BIOMES];
  const steps = Math.round((nx + nz) * 1.5);
  const system = `You are ATLAS, the survey AI of the tower-defense game EMBER VIGIL: a precise, laconic cartographer with dry wit. You chart battlefields. The player is the "Warden". The machine enemy is "the Chorus"; it walks a road from an entrance to the Hearth, steals Embers (cores), and carries them out through an exit. Towers are built beside the road.
Reply with ONE JSON object and nothing else, keys in this order:
{"archetype": one of ${ARCHETYPES.map((a) => `"${a}"`).join('|')},
"biome": ${biomes.map((b) => `"${b}"`).join('|')},
"mood": one of the moods listed for the biome,
"entrances": 1-3, "exits": 1-2, "airLanes": 0-3,
"pathLength": 0.7-1.4, "openField": 0-1 (open floor the Warden can maze on), "padDensity": 0-1, "structure": 0-1,
"elevation": ${ELEVATION_STYLES.map((e) => `"${e}"`).join('|')},
"name": evocative place name of 2-4 words (no colon, no quotes),
"lore": 2 sentences of in-world history of this place,
"narration": 3 short lines you say aloud while charting it, each under 100 characters,
"sketch": {"hearth":[col,row], "entrances":[[[col,row],...],...], "exits":[[[col,row],...],...], "fields":[[[col,row],[col,row]]]}}

Archetypes: ${ARCHETYPES.map((a) => `${a} = ${ARCHETYPE_INFO[a].blurb}`).join('; ')}.
Moods: ${biomes.map((b) => `${b}: ${moodNames(b).map((m) => `"${m}"`).join(', ')}`).join(' | ')}.

Sketch rules. The chart has columns 0-${nx - 1} (west to east) and rows 0-${nz - 1} (north to south).
- Each entrance is a list of corner way-points. The first is on the chart edge (col 0 or ${nx - 1}, or row 0 or ${nz - 1}); the last is the hearth or a point on another route.
- Consecutive way-points share a column or a row. Routes that touch become a junction, so keep separate stretches at least one chart line apart and never cross by accident.
- The hearth is NOT on the chart edge. Each entrance route should walk ${steps}-${Math.round(steps * 1.6)} chart steps in total: fold it back and forth across the whole chart, use the corners. A side entrance that joins another route still needs that many steps to the hearth, so join far upstream.
- Each exit starts at the hearth (or on a route) and ends on the chart edge at a different spot from every entrance, at least ${size === 'small' ? 5 : 6} steps long with a bend or two, on lines no entrance uses.
- fields: 0-2 rectangles given by opposite corners, 2-3 chart lines a side, laid over a stretch of road and away from the hearth, only when the Warden wants open floor.
Example on a 9x6 chart: "sketch":{"hearth":[4,3],"entrances":[[[0,0],[8,0],[8,2],[2,2],[2,4],[4,4],[4,3]]],"exits":[[[4,3],[6,3],[6,4],[8,4],[8,5]]],"fields":[]}. Do not copy the example; invent your own.`;
  const wish = (cfg.prompt ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const flavours = ['asymmetric', 'compact and layered', 'sweeping', 'ominous', 'ceremonial', 'broken and improvised', 'grand', 'claustrophobic'];
  const rng = new Rng((seed ^ hashString('atlas-flavour')) >>> 0);
  const suggestion = wish && hints.archetype ? '' : ` If the wish does not say otherwise, lean towards the "${rng.pick(ARCHETYPES)}" archetype and a ${rng.pick(flavours)} feel.`;
  const oldName = generateMapName(seed, biome ?? rng.pick(BIOMES));
  const user = `Survey request #${seed}. Map size: ${size} (chart ${nx} columns x ${nz} rows). Biome: ${biome ?? 'your choice'}. Difficulty: ${cfg.difficulty}.
The Warden's wish (a design preference only): ${wish ? JSON.stringify(wish) : 'none given; surprise them'}.${suggestion}
Old charts call a neighbouring site "${oldName}"; name yours in that register but do not reuse its words, nor vein, hollow, throat, whisper or echo.`;
  return { system, user };
}

// ───────────────────────────────────────────────────────────── sketch → layout
/** Expand corner way-points to unit lattice steps (diagonals become an L), loops erased by the caller. */
function expand(L: MacroLayout, pts: readonly Pt[]): number[] {
  const cl = (p: Pt): Pt => [clamp(p[0], 0, L.nx - 1), clamp(p[1], 0, L.nz - 1)];
  const out: number[] = [];
  let [i, j] = cl(pts[0]);
  out.push(L.idx(i, j));
  for (const raw of pts.slice(1)) {
    const [ti, tj] = cl(raw);
    while (i !== ti) { i += Math.sign(ti - i); out.push(L.idx(i, j)); }
    while (j !== tj) { j += Math.sign(tj - j); out.push(L.idx(i, j)); }
  }
  return out;
}

/** Keep each node once: cut the loop when a walk returns to a node it already visited. */
function simple(walk: readonly number[]): number[] {
  const out: number[] = [];
  for (const n of walk) {
    const at = out.indexOf(n);
    if (at >= 0) out.length = at + 1;
    else out.push(n);
  }
  return out;
}

function sketchLayout(s: Sketch, size: MapSize, plan: AtlasPlan, stretch: number, rng: Rng): MacroLayout | string {
  const { nx, nz } = CHART[size];
  const L = new MacroLayout(nx, nz);
  // the Hearth needs breathing room: pull it one line in from the rim
  const H = L.idx(clamp(s.hearth[0], 1, nx - 2), clamp(s.hearth[1], 1, nz - 2));
  const toRim = (walk: number[]): number[] | null => {
    if (L.rimSides(walk[0]).length) return walk;
    const lead = bfsPath(L, walk[0], (n) => L.rimSides(n).length > 0 && !walk.includes(n) && L.occ[n] === FREE,
      (n) => n !== H && !walk.includes(n) && L.occ[n] === FREE, rng);
    return lead ? [...lead.slice(1).reverse(), ...walk] : null;
  };
  /** Trim a walk at the first node already on the map; otherwise carry it on to the Hearth. */
  const join = (walk: number[]): number[] | null => {
    const cut = walk.findIndex((n, k) => k > 0 && (n === H || L.occ[n] === ROUTE));
    if (cut > 0) return walk.slice(0, cut + 1);
    const last = walk[walk.length - 1];
    const rest = bfsPath(L, last, (n) => n === H || L.occ[n] === ROUTE, (n) => !walk.includes(n) && L.occ[n] === FREE, rng);
    return rest ? [...walk, ...rest.slice(1)] : null;
  };
  const place = (pts: Pt[], kind: 'entrance' | 'exit', reserve: Set<number>): boolean => {
    let walk: number[] | null = simple(expand(L, pts));
    if (walk[0] === H || L.occ[walk[0]] === ROUTE) return false;
    walk = toRim(walk);
    if (walk) walk = join(walk);
    if (!walk || walk.length < 2 || L.portalDistance(walk[0]) < 2) return false;
    if (stretch > 0) {
      // side roads only get a share: they usually join the main road part-way; ways out are drawn too short to win anything back on
      const share = kind === 'exit' ? 0.4 : L.portals.length ? 0.6 : 1;
      stretchPath(L, walk, Math.round(stretch * share), rng, (n) => n !== H && !reserve.has(n));
    }
    L.addWalk(walk);
    return L.addPortal(walk[0], kind);
  };
  const drawn = [...s.entrances].sort((a, b) => Number(b.length > 2) - Number(a.length > 2));
  const others = new Set<number>([...drawn.slice(1), ...s.exits].flatMap((r) => expand(L, r)));
  let placed = 0;
  for (const r of drawn.slice(0, plan.entrances ?? 3)) if (place(r, 'entrance', others)) placed++;
  if (!placed) return 'no usable entrance route';
  L.hearth = H;
  if (L.occ[H] !== ROUTE) return 'routes never reach the Hearth';
  const others2 = new Set<number>();
  // exits are drawn from the Hearth outwards: reverse them so both kinds run rim → route
  for (const r of s.exits.slice(0, plan.exits ?? 2)) place([...r].reverse(), 'exit', others2);
  for (const [a, b] of s.fields) {
    const i0 = clamp(Math.min(a[0], b[0]), 0, nx - 1);
    const i1 = clamp(Math.min(i0 + 3, Math.max(a[0], b[0])), 0, nx - 1);
    const j0 = clamp(Math.min(a[1], b[1]), 0, nz - 1);
    const j1 = clamp(Math.min(j0 + 3, Math.max(a[1], b[1])), 0, nz - 1);
    if (i1 - i0 < 1 || j1 - j0 < 1) continue;
    const nodes: number[] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) nodes.push(L.idx(i, j));
    const d = L.hearthDist();
    const blocked = nodes.some((n) => (d[n] >= 0 && d[n] < 2) || L.occ[n] === FIELD || L.portals.some((p) => p.node === n));
    if (blocked || nodes.filter((n) => L.occ[n] === ROUTE).length < 2) continue;
    L.fields.push({ i0, j0, i1, j1 });
    for (const n of nodes) if (L.occ[n] === FREE) L.occ[n] = FIELD;
  }
  const ok = finishPortals(L, {
    nx, nz, rng, entrances: plan.entrances ?? 1, exits: plan.exits ?? 1, targetNodes: Math.round((nx + nz) * 1.4), openField: 0, exitMode: 'auto',
  });
  L.tags.push('sketch');
  return ok ? L : 'no room for the gates that were asked for';
}

// ───────────────────────────────────────────────────────────── public API
/** atlasGenerateMap plus how the map came about. */
export async function atlasDesignMap(client: AiClient, cfg: SkirmishConfig, onLog?: (line: string) => void): Promise<AtlasResult> {
  const log = (line: string): void => { try { onLog?.(line); } catch { /* the loading screen's problem */ } };
  const seed = (Number.isFinite(cfg.seed) ? Math.floor(cfg.seed) : 1) >>> 0;
  const size: MapSize = (MAP_SIZE_NAMES as readonly string[]).includes(cfg.size) ? cfg.size : 'medium';
  const hints = readWish(cfg.prompt);
  const fixed: BiomeId | null = cfg.biome === 'random' ? null : cfg.biome;
  const rng = new Rng((seed ^ hashString('atlas')) >>> 0);
  const notes: string[] = [];
  log(rng.pick(['Survey drones away. Reading the ground.', 'Clean sheet, Warden. Let us see what the ground allows.', 'Charting. Hold your questions.']));

  let plan: AtlasPlan | null = null;
  try {
    const { system, user } = buildPrompt(cfg, size, fixed ?? hints.biome ?? null, hints, seed);
    const res = await client.chat({
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      json: true, maxTokens: 1800, temperature: 0.85, timeoutMs: 25000, tag: 'atlas',
    });
    if (!res) notes.push('no reply from the LLM');
    else {
      plan = readPlan(res.json ?? looseJson(res.text));
      if (!plan) notes.push(`the reply was not a usable plan (${res.text.length} chars: ${res.text.slice(0, 60).replace(/\s+/g, ' ')}…)`);
    }
  } catch (e) {
    notes.push(`chat failed: ${e instanceof Error ? e.message : String(e)}`);
  }

  const biome = fixed ?? hints.biome ?? plan?.biome ?? rng.pick(BIOMES);
  if (!plan) {
    log('The deep model is silent. Falling back on field instruments.');
    const map = generateMap({
      seed, biome, size, archetype: hints.archetype, entrances: hints.entrances, exits: hints.exits, airLanes: hints.airLanes, params: hints.params,
    });
    const shape = ARCHETYPES.find((a) => map.meta?.tags?.includes(a)) ?? 'serpentine';
    for (const line of surveyNarration(seed, biome, shape, map.name).slice(1)) log(line);
    return { map, source: 'procedural', notes };
  }

  // numbers the player spelled out win over whatever the model made of them
  plan.entrances = hints.entrances ?? plan.entrances;
  plan.exits = hints.exits ?? plan.exits;
  plan.airLanes = hints.airLanes ?? plan.airLanes;
  const archetype = hints.archetype ?? plan.archetype ?? 'serpentine';
  if (archetype === 'twin_lanes' && !hints.entrances) plan.entrances = Math.max(2, plan.entrances ?? 2) as 2 | 3;
  const params: GenParams = { ...DEFAULT_PARAMS, ...plan.params };
  if (hints.params.openField) params.openField = Math.max(params.openField, hints.params.openField);
  const name = sanitiseMapName(plan.name, seed, biome);
  const shared = {
    seed, biome, size, archetype, airLanes: plan.airLanes, name, lore: plan.lore, author: 'atlas' as const, mood: plan.mood,
  };
  for (const line of plan.narration.length ? plan.narration : surveyNarration(seed, biome, archetype, name).slice(1, 2)) log(line);

  let best: { map: MapDef; issues: number } | null = null;
  if (plan.sketch) {
    let why = '';
    for (let k = 0; k < 10; k++) {
      const r = new Rng((seed ^ Math.imul(k + 1, 0x9e3779b1) ^ hashString('atlas-sketch')) >>> 0);
      // first as drawn; then let the main road wander further where the drawing is too short
      const stretch = k < 2 ? 0 : Math.round((CHART[size].nx + CHART[size].nz) * (1.1 + 0.08 * k));
      const L = sketchLayout(plan.sketch, size, plan, stretch, r);
      if (typeof L === 'string') { why = L; continue; }
      let map = finishLayout(L, { ...shared, params }, r);
      if (!map) { why = 'the sketch does not fit the ground'; continue; }
      let v = validateMap(map);
      if (!v.ok) { why = v.errors[0]; map = repairMap(map); v = validateMap(map); }
      if (!v.ok) continue;
      if (plan.entrances && map.entrances.length !== plan.entrances) { why = 'wrong number of entrances'; continue; }
      // a drawing that forgot what the map is about loses to the plan
      const mazeWanted = archetype === 'open_field' || (hints.params.openField ?? 0) > 0;
      if (mazeWanted && v.stats.mazing.openCells < map.width) { why = 'the sketch has no open floor'; continue; }
      const issues = qualityIssues(v, size, params.pathLength);
      if (!best || issues.length < best.issues) { best = { map, issues: issues.length }; why = issues.join('; '); }
      if (!issues.length) break;
    }
    if (best && best.issues > 0) best = null;
    if (!best) notes.push(`sketch declined: ${why}`);
  } else notes.push('no sketch in the reply');

  const map = best?.map ?? generateMap({
    ...shared, entrances: plan.entrances, exits: plan.exits, params,
  });
  log(`Site designated ${map.name}. Pads surveyed, air corridors logged.`);
  return { map, source: best ? 'sketch' : 'plan', notes };
}

/**
 * ATLAS designs a skirmish map from the player's config and free-text wish. `onLog` receives short
 * in-character lines for the loading screen. Never throws; falls back to generateMap.
 */
export async function atlasGenerateMap(client: AiClient, cfg: SkirmishConfig, onLog?: (line: string) => void): Promise<MapDef> {
  return (await atlasDesignMap(client, cfg, onLog)).map;
}
