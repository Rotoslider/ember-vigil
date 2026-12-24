/** Orders: strict validation of advisor commands, and a keyword parser for when there is no LLM. */
import type { AdvisorCommand } from '../core/ai';
import { ABILITY_KINDS, ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import type { AbilityKind, TowerKind } from '../core/types';
import { ABILITIES, ENEMIES, TOWERS } from '../data';
import type { DigestTower, GameDigest } from './digest';
import { placeName, resolveNear } from './digest';
import { many } from './nemesis';
import { finite, isObject, oneOf, plain } from './text';

export const MAX_COMMANDS = 4;
const SPEEDS = [1, 2, 4];

export interface CheckedCommands {
  commands: AdvisorCommand[];
  /** Player-readable reasons for commands that were dropped, e.g. "a Rail costs 300 flux and we have 120". */
  refused: string[];
}

/** Questions never spend flux: "what should I build?" must not build anything. */
const ADDRESS = /^(?:(?:hey|hi|hello|ok(?:ay)?|yes|no|well|so|and|but|now|then|please|vesta|rook|tell me|remind me)\b[\s,.!:-]*)+/i;
const ASKS_FIRST = /^(?:\w+,\s+)?(?:what|which|where|why|how|when|who|whose|should|shall|if(?! (?:possible|you (?:can|please)|we can)\b))\b|\b(?:should|shall) (?:i|we)\b/i;
/** "Can you build a Rail?" is an order, "can you see the Rail?" is not. */
const POLITE_ORDER = /(?:^(?:can|could|would|will)|,\s*(?:please\s+)?(?:can|could|will)) you\b(?! (?:tell|explain|describe|remind|say|think|advise|recommend|suggest|rather|prefer|see|hear|afford|still|ever|even)\b)/i;
/** "Upgrade the Lance, ok?" */
const POLITE_TAG = /[\s,](?:please|ok(?:ay)?|all ?right|would you)\s*\?$/i;
const ASKING = /^(?:\w+,\s+)?(?:does|did|is|are|am|was|were|any|can|could|will|would|may|might|must|(?:do|have|has) (?:i|we|you|they|the|any|these|those))\b/i;
const ORDER_VERB = 'build|place|put|make|drop|add|upgrade|improve|sell|scrap|dismantle|salvage|recycle|refund|remove|get rid|take down|tear down|fire|use|activate|pause|resume|start|send|call|speed|slow|focus|show';
const IMPERATIVE = new RegExp(`^(?:(?:just|first|quickly|go ahead and|let['’]?s)\\s+)*(?:${ORDER_VERB})\\b`, 'i');

function asks(sentence: string): boolean {
  const t = sentence.trim().replace(ADDRESS, '');
  if (ASKS_FIRST.test(t)) return true;
  if (POLITE_ORDER.test(t) || POLITE_TAG.test(t)) return false;
  return ASKING.test(t) || /\?[!?"')]*$/.test(t);
}

/** What is left to obey: next to a question, only sentences that are plainly orders ("Build a Sentry. What else do we need?"). */
function orderPart(text: string): string {
  const all = text.split(/(?<=[.!?…])\s+|\n+/).filter((s) => s.trim());
  if (!all.some(asks)) return text;
  return all.filter((s) => { const t = s.trim().replace(ADDRESS, ''); return !asks(s) && (IMPERATIVE.test(t) || POLITE_ORDER.test(t)); }).join(' ');
}

export function isQuestion(text: string): boolean {
  return orderPart(text).trim() === '' && text.trim() !== '';
}

const anyOf = (words: readonly string[]): string => words.map((w) => w.toLowerCase()).join('|');
const TOWER_WORD = `(?:${anyOf([...TOWER_KINDS, ...TOWER_KINDS.map((k) => TOWERS[k].name)])}|sentrie)(?:e?s)?`;
const ENEMY_WORD = `(?:${anyOf([...ENEMY_KINDS, ...ENEMY_KINDS.map((k) => ENEMIES[k].name)])}|enemy|enemie|flyer|boss|thief|thieve|carrier)(?:e?s)?`;

const SURE = String.raw`(?! (?:wait|hesitate|worry|panic|forget|have|let|mind)\b)`;
/** Whatever follows is what the Warden does not want. */
const DO_NOT = new RegExp(String.raw`\b(?:do not|don['’]?t|never|no more|no need|stop (?:\w+ing|the)|not (?:to|yet|now|another|the|that|this|an?))\b${SURE}`, 'i');
const NO_SALE = new RegExp(String.raw`\b(?:do not|must not|\w+n['’]t|dont|cant|wont|cannot|never|not|no more|no need|stop|without|instead of|rather than)\b${SURE}`, 'gi');

/** Words that only ever mean a sale, and words that are also said of enemies. */
const SALE = /\b(?:(sell|scrap|dismantle|salvage|recycle|refund)|remove|get rid(?: of)?|take down|tear down)\b/gi;

interface Sale {
  /** The word can only mean a sale. */
  plain: boolean;
  /** What is to be sold, as said: "the scorch". */
  object: string;
  /** What was said before it: "The Lance is useless, sell it". */
  before: string;
  /** The order without the sale. */
  others: string;
}

/**
 * Selling is the one order that cannot be taken back, so the Warden's own words must ask for it. "Take down that
 * Husk" and "never sell the Lance" do not.
 */
function sales(request: string): Sale[] {
  const t = orderPart(request).toLowerCase();
  const out: Sale[] = [];
  for (const m of t.matchAll(SALE)) {
    const before = t.slice(0, m.index).split(/[.!?…]\s/).pop() ?? '';
    const no = [...before.matchAll(NO_SALE)].pop();
    if (no) {
      const since = before.slice(no.index + no[0].length);
      // "It does not hit anything, sell it" is over at the comma. "Do not, ever, sell it" is not, unless the "not"
      // has had its verb: "Do not sell the Lance, sell the Scorch".
      const told = /^(?:never|do not|don['’]?t|must not|mustn['’]t)$/.test(no[0]) && !/\b(?:i|we|they|you|it)\s+$/.test(before.slice(0, no.index));
      const over = new RegExp(`${told ? `\\b(?:${ORDER_VERB})\\b.*` : ''}(?:[,;:]|\\bbut\\b)`);
      if (!over.test(since) || /\b(?:or|nor|and)\s*$/.test(since)) continue;
    }
    const after = t.slice(m.index + m[0].length);
    const [object] = after.split(/[,;:.!?…]|\b(?:and|then|but|with|using|by|near|at|before|so|because|for|on|in|to|if|when)\b/);
    const first = new RegExp(`\\b(?:(${ENEMY_WORD})|${TOWER_WORD})\\b`).exec(object);
    if (first?.[1]) continue;
    const next = /(?:[,;:.!?…]|\b(?:and|then|but)\b)([\s\S]*)$/.exec(after.slice(object.length))?.[1] ?? '';
    out.push({ plain: !!m[1], object: object.trim(), before: t.slice(0, m.index), others: `${t.slice(0, m.index)} ${next}` });
  }
  return out;
}

/** "every Sentry", "the sentries", "both lances". */
export function namesSeveral(request: string, kind: string): boolean {
  const names = [kind, kindOf(kind) ? name(kindOf(kind)!) : kind].map((w) => w.toLowerCase());
  return /\b(all|every|both|each)\b/i.test(request) || names.some((w) => new RegExp(`\\b${w.replace(/y$/, '(?:y|ie)')}e?s\\b`, 'i').test(request));
}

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
  const mayBeSale = sales(request).some((x) => x.plain || !/\b(?:them|those|these|everything|everyone)\b/.test(x.object));
  let purse = d.flux;
  /** Towers this order sells; their refund pays for the rest of it. */
  const sold = new Set<number>();
  let short = false;
  const bank = (): string => `${Math.floor(purse)}${sold.size ? ' with the sale' : ''}`;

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

  const read = (o: Record<string, unknown>) => oneOf(o.cmd ?? o.command ?? o.action, ['build', 'upgrade', 'sell', 'ability', 'speed', 'pause', 'nextwave', 'focus'] as const);
  // Sales first: they pay for what is built.
  const steps = list.slice(0, 12).filter(isObject).map((o) => ({ o, cmd: read(o) })).sort((x, y) => Number(y.cmd === 'sell') - Number(x.cmd === 'sell'));
  for (const { o, cmd } of steps) {
    if (cmd === undefined || commands.length >= MAX_COMMANDS) continue;
    if (asking && cmd !== 'focus') continue;

    if (cmd === 'build') {
      const tower = kindOf(o.tower);
      const offer = d.allowedTowers.find((t) => t.kind === tower);
      if (!tower) { refused.push('I do not know that tower'); continue; }
      if (!offer) { refused.push(`${a(name(tower))} is not available here`); continue; }
      if (offer.cost > purse) { short = true; refused.push(`${a(name(tower))} costs ${offer.cost} flux and we have ${bank()}`); continue; }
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
      if (least > purse) { short = true; refused.push(`the upgrade costs ${least} flux and we have ${bank()}`); continue; }
      purse -= least;
      commands.push({ cmd: 'upgrade', which: t.which, ...(t.tower ? { tower: t.tower } : {}), ...(t.id !== undefined ? { id: t.id } : {}) });
    } else if (cmd === 'sell') {
      if (!mayBeSale) continue;
      const t = targets(o);
      if (typeof t === 'string') { refused.push(t); continue; }
      if (t.which === 'all') { refused.push('I will not sell everything at once'); continue; }
      // The executor sells the weakest one unless the Warden said several.
      const going = t.hits.filter((x) => !sold.has(x.id)).sort((x, y) => x.damage - y.damage);
      for (const x of t.which === 'kind' && t.tower && !namesSeveral(request, t.tower) ? going.slice(0, 1) : going) {
        sold.add(x.id);
        purse += x.sellValue ?? 0;
      }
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
  // "Sell the Lance and build a Rail": without the Rail, the sale would only cost us the Lance.
  const inVain = sold.size > 0 && short && !commands.some((c) => c.cmd === 'build' || c.cmd === 'upgrade');
  const seen = new Set<string>();
  // Several identical builds are deliberate ("two sentries"); anything else is a stutter.
  const unique = commands.filter((c) => !(inVain && c.cmd === 'sell')).filter((c) => c.cmd === 'build' || (!seen.has(JSON.stringify(c)) && seen.add(JSON.stringify(c))));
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
  const kindIn = (words: string): TowerKind | undefined => {
    const one = words.replace(/ies\b/g, 'y');
    return TOWER_KINDS.find((k) => new RegExp(`\\b(${k}|${name(k).toLowerCase()})(e?s)?\\b`).test(one));
  };
  const placeIn = (words: string): string | undefined => /\b(?:near|by|at|around|beside|close to|next to|on)\s+(?:the\s+)?([a-z0-9 -]{2,40})/.exec(words)?.[1];
  const pick = (kind: TowerKind, place: string | undefined): Record<string, unknown> => {
    const near = place ? resolveNear(place, { ...d, towers: [] }) : null;
    const mine = d.towers.filter((x) => x.kind === kind);
    if (!near || mine.length < 2) return { which: 'kind', tower: kind };
    const best = mine.reduce((p, q) => (Math.hypot(q.x - near.x, q.z - near.z) < Math.hypot(p.x - near.x, p.z - near.z) ? q : p));
    return { which: 'id', id: best.id };
  };
  const sale = sales(text)[0];
  if (sale) {
    const kind = kindIn(sale.object) ?? (/^it\b/.test(sale.object) ? kindIn(sale.before) : undefined);
    const thing = sale.object.replace(/\b(?:now|please|right|away|immediately|quickly|again|off|the|my|our)\b/g, ' ').replace(/\s+/g, ' ').trim();
    const pointed = /^(?:it|selected|(?:(?:this|that) )?(?:selected )?(?:one|tower|turret|gun)|this|that)$/.test(thing) && (sale.plain || !/^(?:it|this|that|that one)$/.test(thing));
    const target = kind
      ? (/\b(?:this|that|selected)\b/.test(sale.object) && d.towers.some((x) => x.id === d.selectedTowerId && x.kind === kind) ? { which: 'selected' } : pick(kind, placeIn(text.toLowerCase().split(sale.object).pop() ?? '')))
      : pointed ? { which: 'selected' }
        : /\b(?:all|everything|every)\b/.test(sale.object) && (sale.plain || /\b(?:tower|turret|gun)s?\b/.test(sale.object)) ? { which: 'all' } : {};
    // A plain "sell" without a tower gets asked which one; "get rid of those!" was not about a tower at all.
    if (sale.plain || Object.keys(target).length) return [{ cmd: 'sell', ...target }, ...parseOrder(sale.others, d)];
  }

  // Only what comes before a "do not" is wanted.
  const t = orderPart(text).toLowerCase().split(/(?<=[.!?…])\s+/).map((s) => s.split(DO_NOT)[0]).join(' ');
  const kind = kindIn(t);
  const place = placeIn(t);
  const abilities: [RegExp, AbilityKind][] = [[/orbital|lance strike/, 'orbital_lance'], [/overclock/, 'overclock'], [/recall|pulse/, 'recall_pulse']];
  const which = (): Record<string, unknown> => (kind ? pick(kind, place) : /\b(all|everything|every)\b/.test(t) ? { which: 'all' } : { which: 'selected' });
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
export function describeCommand(c: AdvisorCommand, d: GameDigest, request = ''): string {
  const one = (id: number | undefined): string => {
    const t = d.towers.find((x) => x.id === id);
    return t ? `the ${name(t.kind)} ${placeName(d, t)}` : 'that tower';
  };
  const group = (w: { which: string; tower?: string; id?: number }): string =>
    w.which === 'all' ? 'everything we can afford' : w.which === 'id' ? one(w.id)
      : w.which === 'selected' ? one(d.selectedTowerId ?? undefined)
        : (() => { const k = kindOf(w.tower); const n = d.towers.filter((t) => t.kind === k).length; return k ? `the ${n > 1 && namesSeveral(request, k) ? many(k) : name(k)}` : 'those'; })();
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
