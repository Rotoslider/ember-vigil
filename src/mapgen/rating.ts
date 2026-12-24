/**
 * How hard is this ground? Measured from the map alone, cheap enough to run on every change of the skirmish form.
 * The formula and what it was fitted to: docs/SKIRMISH.md.
 */
import type { MapDef } from '../core/types';
import { clamp, clamp01 } from '../core/util';
import { routeLegsGrid, type RouteLeg } from './analysis';
import { CH, gridFromMap, isBuildCode } from './grid';

/** Towers a mid-game defence has standing: the exposure numbers assume the best of this many cells. */
const TOWERS = 24;
/** Reach used for exposure: between a Sentry and a Rail. */
const REACH = 4;
/** Around the Hearth: where thieves pass twice. */
const HOME = 6;
const EXIT_WORTH = 0.7;
const CROWDING = 0.12;

export interface GroundFacts {
  /** Steps from the nearest and (on average) from all entrances to the Hearth; steps from the Hearth to the nearest exit. */
  shortest: number;
  mean: number;
  exit: number;
  entrances: number;
  /** Open cells, and their share of the whole grid. */
  open: number;
  openShare: number;
  /** Cells to build on within six cells of the Hearth. */
  pads: number;
  /** Route cells under fire, summed over a sensible set of towers: on the way in (mean over the entrances) and on the way out. */
  fireMean: number;
  fireExit: number;
  /** Share of the road cells of all entrances that more than one of them walks. */
  shared: number;
}

export function groundFacts(map: MapDef): GroundFacts {
  const g = gridFromMap(map);
  const legs = routeLegsGrid(g, map).filter((l) => l.length >= 0);
  const ins = legs.filter((l) => l.kind === 'in');
  const exit = legs.filter((l) => l.kind === 'out').reduce<RouteLeg | undefined>((a, b) => (a && a.length <= b.length ? a : b), undefined);

  // What a cell of road is worth: waves split between the gates, thieves take the nearest exit.
  const worth = new Float32Array(g.w * g.h);
  for (const l of ins) for (const c of l.cells) worth[c] += 1 / ins.length;
  for (const c of exit?.cells ?? []) worth[c] += EXIT_WORTH;
  const road: number[] = [];
  for (let i = 0; i < worth.length; i++) if (worth[i] > 0) road.push(i);
  const sites: { near: number[] }[] = [];
  let pads = 0;
  for (let c = 0; c < g.cells.length; c++) {
    if (!isBuildCode(g.cells[c])) continue;
    const x = c % g.w;
    const z = (c / g.w) | 0;
    if (Math.hypot(x - map.hearth.x - 0.5, z - map.hearth.z - 0.5) <= HOME) pads++;
    const near = road.filter((i) => { const dx = x - (i % g.w); const dz = z - ((i / g.w) | 0); return dx * dx + dz * dz <= REACH * REACH; });
    if (near.length) sites.push({ near });
  }
  // The best TOWERS cells, taken one by one: each pick makes the road it watches worth a little less.
  const guns = new Uint8Array(g.w * g.h);
  for (let n = 0; n < TOWERS && sites.length; n++) {
    let best = 0;
    let most = -1;
    for (let k = 0; k < sites.length; k++) {
      let v = 0;
      for (const i of sites[k].near) v += worth[i] / (1 + CROWDING * guns[i]);
      if (v > most) { most = v; best = k; }
    }
    for (const i of sites.splice(best, 1)[0].near) guns[i]++;
  }
  const fire = (leg: readonly number[]): number => leg.reduce((s, i) => s + guns[i], 0);
  const walked = new Map<number, number>();
  for (const l of ins) for (const c of l.cells) walked.set(c, (walked.get(c) ?? 0) + 1);
  const open = g.cells.reduce((n, c) => n + (c === CH.OPEN ? 1 : 0), 0);
  const mean = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
  return {
    shortest: ins.length ? Math.min(...ins.map((l) => l.length)) : 0,
    mean: mean(ins.map((l) => l.length)),
    exit: exit?.length ?? 0, entrances: ins.length, open, openShare: open / (g.w * g.h), pads,
    fireMean: mean(ins.map((l) => fire(l.cells))), fireExit: fire(exit?.cells ?? []),
    shared: walked.size ? [...walked.values()].filter((n) => n > 1).length / walked.size : 0,
  };
}

// ───────────────────────────────────────────────────────────── the rating
/**
 * Fitted to 864 bot games on 216 generated maps (enemy hull 0.8 to 1.7, Veteran and Nightmare, 20 waves; docs/SKIRMISH.md):
 *   logit(share of cores kept) = -18.76 + 3.27 ln(fireMean + 2 fireExit) + 0.040 pads - 2.59 openShare - 4.47 ln(hull) - 1.35 on Nightmare
 * What decides a game is how long a thief stays under fire: the way out counts twice, and so does room to build at home.
 * Open floor counts against a map because the bots, like most players, do not make the most of it.
 */
const FIT = { fire: 3.27, pads: 0.04, open: 2.59, hull: 4.47 } as const;
/** Ground value at which the usual hull keeps about 70% of the cores on Veteran and 40% on Nightmare. */
const EVEN = 19.55;
/** Enemy hull on ground in the middle of the range. The ratings speak relative to this. */
export const USUAL_HULL = 1.33;
const HULL_RANGE = [0.8, 2] as const;

export type GroundLabel = 'Gentle' | 'Fair' | 'Harsh';
export interface GroundRating {
  label: GroundLabel;
  /** 0 the gentlest ground seen, 1 the harshest. */
  score: number;
  /** One line for the player. */
  reason: string;
  /** Enemy hull that evens this ground out, against the usual ground: 0.9 = 10% weaker here. */
  hull: number;
  facts: GroundFacts;
}

function reasonFor(f: GroundFacts, label: GroundLabel, map: MapDef): string {
  const span = map.width + map.height;
  if (label === 'Harsh') {
    if (f.exit < 0.42 * span) return 'Thieves have a short way out';
    if (f.entrances > 1 && f.shared < 0.35) return 'Several roads that hardly meet';
    return 'No spot covers much of the road';
  }
  if (label === 'Gentle') {
    if (f.fireExit > 130) return 'Thieves have to pass your guns again on the way out';
    return 'The road comes past the same towers again and again';
  }
  if (f.open > 60) return 'Open floor: how long the road is depends on you';
  return f.entrances > 1 ? 'A fair road from every gate' : 'A fair road in and a fair way out';
}

export function rateGround(map: MapDef): GroundRating {
  const facts = groundFacts(map);
  const value = FIT.fire * Math.log(facts.fireMean + 2 * facts.fireExit + 5) + FIT.pads * facts.pads - FIT.open * facts.openShare;
  const even = Math.exp((value - EVEN) / FIT.hull);
  const label: GroundLabel = even < 1.12 ? 'Harsh' : even > 1.62 ? 'Gentle' : 'Fair';
  return {
    label, facts, reason: reasonFor(facts, label, map),
    score: clamp01((Math.log(2.2) - Math.log(even)) / (Math.log(2.2) - Math.log(0.75))),
    hull: clamp(even, HULL_RANGE[0], HULL_RANGE[1]) / USUAL_HULL,
  };
}

/** MissionLaunch.effects for a generated map, so that a difficulty setting means about the same on every one of them. */
export function groundEffects(map: MapDef): Record<string, number> {
  return { enemyHpMult: Math.round(rateGround(map).hull * USUAL_HULL * 100) / 100 };
}
