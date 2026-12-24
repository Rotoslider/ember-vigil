/**
 * Turns arbitrary JSON (an LLM reply) into a legal WavePlan. Never throws.
 *
 * `ok` is false when the reply was unusable and the plan came from the heuristic director instead;
 * smaller repairs keep ok = true and are listed in `issues`.
 */
import { ENEMY_KINDS, STRATAGEM_KINDS } from '../core/types';
import type { EnemyKind, SpawnGroup, StratagemUse, WaveContext, WavePlan } from '../core/types';
import { HeuristicDirector } from './heuristic';
import { PLAN_LIMITS, defaultInterval, isFlyer } from './limits';
import { cleanText, emergencyGroup, legalizeGroups, legalizeStratagems } from './sanitize';

export interface ValidationResult {
  plan: WavePlan;
  issues: string[];
  ok: boolean;
}

export type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** At most this many entries of any array are looked at. */
const SCAN = 200;
const MAX_ISSUES = 40;

function num(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string' || v.length > 24) return undefined;
  const m = /^\s*[-+]?\d+(?:\.\d+)?/.exec(v); // "12", "4.5s"
  return m ? Number(m[0]) : undefined;
}

const first = (o: Obj, keys: readonly string[]): unknown => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
};

export function enumOf<T extends string>(v: unknown, all: readonly T[]): T | undefined {
  if (typeof v !== 'string' || v.length > 40) return undefined;
  const s = v.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return all.find((k) => k === s) ?? all.find((k) => `${k}s` === s || `${k}es` === s);
}

/** Match an id loosely: "A", "a", "gate A", "entrance_a". */
export function matchId(v: unknown, ids: readonly string[]): string | undefined {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v).slice(0, 60).trim();
  const low = s.toLowerCase();
  const bare = low.replace(/^(?:entrance|portal|gate|air[\s_-]?lane|lane)[\s_:#-]*/, '');
  return ids.find((id) => id === s) ?? ids.find((id) => id.toLowerCase() === low) ?? ids.find((id) => id.toLowerCase() === bare);
}

const show = (v: unknown): string => {
  if (typeof v === 'string') return `"${cleanText(v, 30) ?? ''}"`;
  return v === null || typeof v !== 'object' ? String(v).slice(0, 30) : Array.isArray(v) ? '[array]' : '{object}';
};

export function unwrap(raw: unknown): Obj | undefined {
  let v = raw;
  if (typeof v === 'string' && v.length < 200_000) {
    const a = v.indexOf('{');
    const b = v.lastIndexOf('}');
    try {
      v = JSON.parse(a >= 0 && b > a ? v.slice(a, b + 1) : v);
    } catch {
      return undefined;
    }
  }
  if (Array.isArray(v)) return { groups: v };
  if (!isObj(v)) return undefined;
  if (!Array.isArray(v.groups)) {
    for (const k of ['plan', 'wave', 'wavePlan']) if (isObj(v[k])) return v[k];
  }
  return v;
}

export function readGroups(raw: unknown, ctx: WaveContext, issues: string[]): SpawnGroup[] {
  if (!Array.isArray(raw)) {
    issues.push('no groups array');
    return [];
  }
  const portals = ctx.entrances.map((e) => e.id);
  const out: SpawnGroup[] = [];
  for (const g of raw.slice(0, SCAN)) {
    if (!isObj(g)) {
      issues.push(`group ${show(g)} is not an object: dropped`);
      continue;
    }
    const rawKind = first(g, ['kind', 'type', 'enemy', 'unit']);
    const kind: EnemyKind | undefined = enumOf(rawKind, ENEMY_KINDS);
    if (!kind) { issues.push(`unknown enemy ${show(rawKind)}: dropped`); continue; }
    if (!ctx.allowedEnemies.includes(kind)) { issues.push(`${kind} is not allowed here: dropped`); continue; }
    const count = num(g.count) ?? 1;
    if (count <= 0) { issues.push(`${kind} with count ${show(g.count)}: dropped`); continue; }
    const ids = isFlyer(kind) ? ctx.airLanes : portals;
    if (!ids.length) { issues.push(`${kind} has no ${isFlyer(kind) ? 'air lane' : 'entrance'} on this map: dropped`); continue; }
    const rawEntrance = first(g, ['entrance', 'portal', 'lane', 'from']);
    let entrance = matchId(rawEntrance, ids);
    if (entrance === undefined) {
      entrance = ids[out.length % ids.length];
      issues.push(`${kind}: entrance ${show(rawEntrance)} is not valid, using ${entrance}`);
    }
    out.push({
      kind,
      count,
      interval: num(g.interval) ?? defaultInterval(kind),
      delay: num(g.delay) ?? 0,
      entrance,
      ...(g.elite === true || g.elite === 'true' ? { elite: true } : {}),
    });
    if (out.length >= PLAN_LIMITS.maxGroups) {
      if (raw.length > SCAN || raw.indexOf(g) < raw.length - 1) issues.push(`more than ${PLAN_LIMITS.maxGroups} groups: rest dropped`);
      break;
    }
  }
  return out;
}

export function readStratagems(raw: unknown, issues: string[]): StratagemUse[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    issues.push('stratagems is not an array: ignored');
    return [];
  }
  const out: StratagemUse[] = [];
  for (const item of raw.slice(0, SCAN)) {
    const s: Obj = typeof item === 'string' ? { kind: item } : isObj(item) ? item : {};
    const rawKind = first(s, ['kind', 'type', 'name', 'stratagem']);
    const kind = enumOf(rawKind, STRATAGEM_KINDS);
    if (!kind) { issues.push(`unknown stratagem ${show(rawKind)}: dropped`); continue; }
    const use: StratagemUse = { kind, time: num(first(s, ['time', 'delay', 'at'])) ?? 0 };
    const cell = first(s, ['cell', 'target', 'position']);
    const x = isObj(cell) ? num(cell.x) : Array.isArray(cell) ? num(cell[0]) : num(s.x);
    const z = isObj(cell) ? num(cell.z ?? cell.y) : Array.isArray(cell) ? num(cell[1]) : num(s.z);
    if (x !== undefined && z !== undefined) use.cell = { x, z };
    const tower = num(first(s, ['towerId', 'tower_id', 'tower']));
    if (tower !== undefined) use.towerId = tower;
    const entrance = first(s, ['entrance', 'portal', 'lane']);
    if (entrance !== undefined) use.entrance = typeof entrance === 'object' ? '' : String(entrance).slice(0, 60);
    out.push(use);
  }
  return out;
}

function fallback(ctx: WaveContext): WavePlan {
  try {
    return new HeuristicDirector().plan(ctx);
  } catch {
    // Only reachable with a malformed context.
    return { index: ctx.waveIndex, groups: [emergencyGroup(ctx)], stratagems: [], source: 'heuristic' };
  }
}

export function validateWavePlan(raw: unknown, ctx: WaveContext): ValidationResult {
  const issues: string[] = [];
  const done = (plan: WavePlan, ok: boolean): ValidationResult => ({ plan, issues: issues.slice(0, MAX_ISSUES), ok });
  try {
    const o = unwrap(raw);
    if (!o) {
      issues.push('reply is not a JSON object: heuristic plan used');
      return done(fallback(ctx), false);
    }
    const groups = legalizeGroups(readGroups(o.groups, ctx, issues), ctx.budget, ctx.waveIndex, issues, ctx);
    if (!groups.length) {
      issues.push('no usable groups: heuristic plan used');
      return done(fallback(ctx), false);
    }
    const ids = [...ctx.entrances.map((e) => e.id), ...ctx.airLanes];
    const uses = readStratagems(o.stratagems, issues).map((u) =>
      u.entrance === undefined ? u : { ...u, entrance: matchId(u.entrance, ids) ?? u.entrance });
    const plan: WavePlan = {
      index: ctx.waveIndex,
      groups,
      stratagems: legalizeStratagems(uses, groups, ctx, issues),
      source: 'llm',
    };
    const taunt = cleanText(o.taunt, PLAN_LIMITS.tauntChars);
    const intent = cleanText(o.intent, PLAN_LIMITS.intentChars);
    const reasoning = cleanText(o.reasoning, PLAN_LIMITS.reasoningChars);
    if (taunt) plan.taunt = taunt;
    if (intent) plan.intent = intent;
    if (reasoning) plan.reasoning = reasoning;
    return done(plan, true);
  } catch (e) {
    issues.push(`unreadable reply (${e instanceof Error ? e.message.slice(0, 80) : 'error'}): heuristic plan used`);
    return done(fallback(ctx), false);
  }
}
