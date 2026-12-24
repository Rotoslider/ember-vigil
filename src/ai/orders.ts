/** Orders: strict validation of advisor commands, and a keyword parser for when there is no LLM. */
import type { AdvisorCommand } from '../core/ai';
import { ABILITY_KINDS, TOWER_KINDS } from '../core/types';
import type { AbilityKind, TowerKind } from '../core/types';
import { ABILITIES, TOWERS } from '../data';
import type { DigestTower, GameDigest } from './digest';
import { placeName, resolveNear } from './digest';
import { finite, isObject, oneOf, plain } from './text';

export const MAX_COMMANDS = 4;
const SPEEDS = [1, 2, 4];

export interface CheckedCommands {
  commands: AdvisorCommand[];
  /** Player-readable reasons for commands that were dropped, e.g. "a Rail costs 300 flux and we have 120". */
  refused: string[];
}

/**
 * Selling is the one order that cannot be taken back, so the Warden's own words must ask for it.
 * Questions never spend flux: "what should I build?" must not build anything.
 */
const SELL_WORDS = /\b(sell|scrap|dismantle|salvage|recycle|refund|remove|get rid|take down|tear down)\b/i;
const POLITE_ORDER = /^(?:\w+,?\s+)?(?:please\s+)?(?:can|could|would|will) you\b/i;
const ASKING = /^(?:\w+,\s+)?(?:so |and |ok(?:ay)? )?(?:what|which|where|why|how|when|who|should|does|did|is|are|am|was|were|any|(?:do|have|has) (?:i|we|you|they|the|any)|can (?:i|we)|could (?:i|we)|would)\b/i;

export function isQuestion(text: string): boolean {
  const t = text.trim();
  if (POLITE_ORDER.test(t)) return false;
  // "Build a sentry. What else do we need?" still contains an order.
  return ASKING.test(t) || (t.endsWith('?') && !orderVerb.test(t));
}
const orderVerb = /\b(build|place|put|upgrade|sell|scrap|remove|fire|use|activate|pause|resume|start|send|call|speed|slow|focus|show)\b/i;

/** "Sentries" -> "Sentry"; oneOf() handles a plain s. */
const singular = (v: unknown): unknown => (typeof v === 'string' ? v.replace(/ies\b/i, 'y') : v);
const kindOf = (v: unknown): TowerKind | undefined =>
  oneOf(singular(v), TOWER_KINDS) ?? (typeof v === 'string' ? TOWER_KINDS.find((k) => TOWERS[k].name.toLowerCase() === v.trim().toLowerCase()) : undefined);

function cellOf(v: unknown): { x: number; z: number } | undefined {
  if (!isObject(v)) return undefined;
  const x = finite(v.x);
  const z = finite(v.z);
  return x !== undefined && z !== undefined && x >= 0 && z >= 0 && x < 200 && z < 200 ? { x: Math.round(x), z: Math.round(z) } : undefined;
}

const name = (k: TowerKind): string => TOWERS[k].name;
const a = (s: string): string => `${/^[aeiou]/i.test(s) ? 'an' : 'a'} ${s}`;

/** Any JSON to commands the game can execute as they stand. `request` is what the Warden said. */
export function checkCommands(raw: unknown, d: GameDigest, request: string): CheckedCommands {
  const commands: AdvisorCommand[] = [];
  const refused: string[] = [];
  const list = Array.isArray(raw) ? raw : isObject(raw) ? [raw] : [];
  const asking = isQuestion(request);
  let purse = d.flux;

  const targets = (o: Record<string, unknown>): { which: 'selected' | 'all' | 'kind' | 'id'; tower?: TowerKind; id?: number; hits: DigestTower[] } | string => {
    const id = finite(o.id);
    const tower = kindOf(o.tower);
    let which = oneOf(o.which, ['selected', 'all', 'kind', 'id'] as const);
    if (which === undefined) which = id !== undefined ? 'id' : tower ? 'kind' : undefined;
    if (which === undefined) return 'I need to know which tower';
    if (which === 'all') return { which, hits: d.towers };
    if (which === 'id') {
      const hit = d.towers.find((t) => t.id === id);
      return hit ? { which, id: hit.id, hits: [hit] } : 'there is no such tower';
    }
    if (which === 'kind') {
      if (!tower) return 'I need to know which tower';
      const hits = d.towers.filter((t) => t.kind === tower);
      return hits.length ? { which, tower, hits } : `we have no ${name(tower)}`;
    }
    const hit = d.towers.find((t) => t.id === d.selectedTowerId);
    return hit ? { which: 'selected', hits: [hit] } : 'no tower is selected';
  };

  for (const o of list.slice(0, 12)) {
    if (!isObject(o) || commands.length >= MAX_COMMANDS) continue;
    const cmd = oneOf(o.cmd ?? o.command ?? o.action, ['build', 'upgrade', 'sell', 'ability', 'speed', 'pause', 'nextwave', 'focus'] as const);
    if (cmd === undefined) continue;
    if (asking && cmd !== 'focus') continue;

    if (cmd === 'build') {
      const tower = kindOf(o.tower);
      const offer = d.allowedTowers.find((t) => t.kind === tower);
      if (!tower) { refused.push('I do not know that tower'); continue; }
      if (!offer) { refused.push(`${a(name(tower))} is not available here`); continue; }
      if (offer.cost > purse) { refused.push(`${a(name(tower))} costs ${offer.cost} flux and we have ${Math.floor(purse)}`); continue; }
      const near = plain(o.near, 40).toLowerCase();
      const known = near && resolveNear(near, d) !== null;
      const cell = cellOf(o.cell);
      purse -= offer.cost;
      commands.push({ cmd: 'build', tower, ...(known ? { near } : {}), ...(cell && !known ? { cell } : {}) });
    } else if (cmd === 'upgrade') {
      const t = targets(o);
      if (typeof t === 'string') { refused.push(t); continue; }
      const open = t.hits.filter((x) => x.level < 2);
      if (!open.length) { refused.push(t.hits.length > 1 ? 'those are fully upgraded' : 'that one is fully upgraded'); continue; }
      const costs = open.map((x) => x.upgradeCost ?? TOWERS[x.kind].levels[x.level + 1 as 1 | 2].cost);
      const least = Math.min(...costs);
      if (least > purse) { refused.push(`the upgrade costs ${least} flux and we have ${Math.floor(purse)}`); continue; }
      purse -= least;
      commands.push({ cmd: 'upgrade', which: t.which, ...(t.tower ? { tower: t.tower } : {}), ...(t.id !== undefined ? { id: t.id } : {}) });
    } else if (cmd === 'sell') {
      if (!SELL_WORDS.test(request)) continue;
      const t = targets(o);
      if (typeof t === 'string') { refused.push(t); continue; }
      if (t.which === 'all') { refused.push('I will not sell everything at once'); continue; }
      commands.push({ cmd: 'sell', which: t.which, ...(t.tower ? { tower: t.tower } : {}), ...(t.id !== undefined ? { id: t.id } : {}) });
    } else if (cmd === 'ability') {
      const kind = oneOf(o.ability ?? o.kind, ABILITY_KINDS);
      const state = d.abilities.find((x) => x.kind === kind);
      if (!kind || !state) { refused.push(kind ? `${ABILITIES[kind].name} is not available here` : 'I do not know that ability'); continue; }
      if (!state.ready) { refused.push(`${ABILITIES[kind].name} needs another ${Math.ceil(state.cooldown)} seconds`); continue; }
      const cell = cellOf(o.cell);
      commands.push({ cmd: 'ability', ability: kind, ...(cell ? { cell } : {}) });
    } else if (cmd === 'speed') {
      const v = finite(o.value ?? o.speed);
      if (v === undefined || v < 0) continue;
      commands.push(v === 0 ? { cmd: 'pause' } : { cmd: 'speed', value: SPEEDS.reduce((x, y) => (Math.abs(y - v) < Math.abs(x - v) ? y : x)) });
    } else if (cmd === 'pause') commands.push({ cmd: 'pause' });
    else if (cmd === 'nextwave') {
      if (d.wave.inProgress) refused.push('this wave is still running');
      else commands.push({ cmd: 'nextWave' });
    } else {
      const what = oneOf(o.what, ['hearth', 'entrance', 'tower', 'threat'] as const);
      if (!what) continue;
      if (what === 'entrance') {
        const want = String(o.id ?? '').toLowerCase();
        const e = d.entrances.find((x) => x.id.toLowerCase() === want) ?? (want ? undefined : d.entrances[0]);
        const at = e ?? resolveNear(want, d);
        const hit = e ?? d.entrances.find((x) => at && x.x === at.x && x.z === at.z);
        if (hit) commands.push({ cmd: 'focus', what, id: hit.id });
      } else if (what === 'tower') {
        const kind = kindOf(o.tower ?? o.id);
        const t = d.towers.find((x) => x.id === finite(o.id)) ?? d.towers.find((x) => x.kind === kind);
        if (t) commands.push({ cmd: 'focus', what, id: t.id });
      } else commands.push({ cmd: 'focus', what });
    }
  }
  const seen = new Set<string>();
  // Several identical builds are deliberate ("two sentries"); anything else is a stutter.
  const unique = commands.filter((c) => c.cmd === 'build' || (!seen.has(JSON.stringify(c)) && seen.add(JSON.stringify(c))));
  return { commands: unique, refused: [...new Set(refused)] };
}

/** Reflex orders that must not wait for a language model. The whole message has to be the order. */
export function quickOrder(text: string): AdvisorCommand[] | null {
  const t = text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(vesta|rook|please|now|the|game)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(pause|hold|freeze|time out)$/.test(t)) return [{ cmd: 'pause' }];
  if (/^((send|call|start|bring)( on)? )?(next|new) wave$|^(send|bring) (them|it)( in| on)?$/.test(t)) return [{ cmd: 'nextWave' }];
  const speed = /^(?:(?:set )?speed |go )?(?:to )?(1|2|4|normal|double|full)(?: ?x| times)?(?: speed)?$/.exec(t);
  if (speed && t !== '1' && t !== '2' && t !== '4') return [{ cmd: 'speed', value: { normal: 1, double: 2, full: 4 }[speed[1]] ?? Number(speed[1]) }];
  if (/^(resume|unpause|continue)$/.test(t)) return [{ cmd: 'speed', value: 1 }];
  if (/^(faster|speed up)$/.test(t)) return [{ cmd: 'speed', value: 2 }];
  if (/^(slower|slow down)$/.test(t)) return [{ cmd: 'speed', value: 1 }];
  return null;
}

/** Keyword reading of an order, as raw commands for checkCommands(). */
export function parseOrder(text: string, d: GameDigest): unknown[] {
  const quick = quickOrder(text);
  if (quick) return quick;
  const t = text.toLowerCase();
  const one = String(singular(t));
  const kind = TOWER_KINDS.find((k) => new RegExp(`\\b(${k}|${name(k).toLowerCase()})s?\\b`).test(one));
  const place = /\b(?:near|by|at|around|beside|close to|next to|on)\s+(?:the\s+)?([a-z0-9 -]{2,40})/.exec(t)?.[1];
  const abilities: [RegExp, AbilityKind][] = [[/orbital|lance strike/, 'orbital_lance'], [/overclock/, 'overclock'], [/recall|pulse/, 'recall_pulse']];
  const which = (): Record<string, unknown> => {
    if (!kind) return /\b(all|everything|every)\b/.test(t) ? { which: 'all' } : { which: 'selected' };
    const near = place ? resolveNear(place, { ...d, towers: [] }) : null;
    const mine = d.towers.filter((x) => x.kind === kind);
    if (!near || mine.length < 2) return { which: 'kind', tower: kind };
    const best = mine.reduce((p, q) => (Math.hypot(q.x - near.x, q.z - near.z) < Math.hypot(p.x - near.x, p.z - near.z) ? q : p));
    return { which: 'id', id: best.id };
  };
  if (SELL_WORDS.test(t)) return [{ cmd: 'sell', ...which() }];
  if (/\bupgrade|improve|level up\b/.test(t)) return [{ cmd: 'upgrade', ...which() }];
  const hit = abilities.find(([re]) => re.test(t));
  if (hit && (/\b(fire|use|activate|call|launch|trigger)\b/.test(t) || !kind)) return [{ cmd: 'ability', ability: hit[1] }];
  if (kind && /\b(build|place|put|make|drop|add|need|want|give)\b/.test(t)) {
    const n = /\b(two|2|a pair of)\b/.test(t) ? 2 : /\b(three|3)\b/.test(t) ? 3 : 1;
    return Array.from({ length: n }, () => ({ cmd: 'build', tower: kind, near: place }));
  }
  if (/\b(show|focus|look at|take me)\b/.test(t)) {
    if (/hearth|core/.test(t)) return [{ cmd: 'focus', what: 'hearth' }];
    if (/gate|entrance/.test(t)) return [{ cmd: 'focus', what: 'entrance', id: place ?? t }];
    if (kind) return [{ cmd: 'focus', what: 'tower', tower: kind }];
    if (/enem|threat|boss|carrier/.test(t)) return [{ cmd: 'focus', what: 'threat' }];
  }
  return [];
}

/** "Building a Sentry by the north gate" for replies written without the LLM. */
export function describeCommand(c: AdvisorCommand, d: GameDigest): string {
  const one = (id: number | undefined): string => {
    const t = d.towers.find((x) => x.id === id);
    return t ? `the ${name(t.kind)} ${placeName(d, t)}` : 'that tower';
  };
  const group = (w: { which: string; tower?: string; id?: number }): string =>
    w.which === 'all' ? 'everything we can afford' : w.which === 'id' ? one(w.id)
      : w.which === 'selected' ? one(d.selectedTowerId ?? undefined)
        : (() => { const k = kindOf(w.tower); const n = d.towers.filter((t) => t.kind === k).length; return k ? `the ${name(k)}${n > 1 ? 's' : ''}` : 'those'; })();
  switch (c.cmd) {
    case 'build': return `Building ${a(kindOf(c.tower) ? name(kindOf(c.tower)!) : c.tower)}${c.near ? ` near ${/^(the|gate)\b/.test(c.near) ? '' : 'the '}${c.near}` : ''}`;
    case 'upgrade': return `Upgrading ${group(c)}`;
    case 'sell': return `Selling ${group(c)}`;
    case 'ability': { const k = oneOf(c.ability, ABILITY_KINDS); return `${k ? ABILITIES[k].name : c.ability} away`; }
    case 'speed': return c.value === 1 ? 'Normal speed' : `Running at ${c.value === 2 ? 'double' : 'four times'} speed`;
    case 'pause': return 'Holding';
    case 'nextWave': return 'Letting the next wave in';
    case 'focus': return 'On your screen';
  }
}
