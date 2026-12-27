/**
 * What a member of the player's own crew has learned from her battles.
 *
 * After a battle each member writes one or two lessons as herself, from the facts of that battle: which wave broke and where,
 * which enemy took the Embers and what answers it, what flux sat unspent. The game keeps a short list for each member (`crewLessons2` in its
 * store): the newest first, a lesson that says an older one again takes its place, and never more than a handful. Before the
 * next battle the list is given to her after her persona (personas.ts, `crewBible`), as her own advice to herself: to the
 * council when the crew plays, to her comments and answers when the player plays, and to the one in the enemy's seat as what
 * she has learned about how the others defend. It is advice and no order: every check on commands stays as it is.
 *
 * A member has two lists, one for the Hearth's side and one for the chair opposite, because what the enemy's seat teaches is
 * about the others. Nothing is written without a language model, and nothing here is spoken.
 */
import type { AiClient, AiRole, ChatMessage } from '../core/ai';
import { modelReady } from '../core/ai';
import type { Seat } from '../core/crew';
import type { EnemyKind, TowerKind } from '../core/types';
import type { CrewLearned } from '../core/ui';
import { ENEMIES, TOWERS } from '../data';
import { COUNTERS } from './advisor';
import { WORLD_PRIMER, personaPrompt, persona, sidesWithWarden } from './personas';

/**
 * The store's document. `crewLessons` held what was written from the first facts, which named the kills of each kind of tower:
 * measured, a crew that read "the Sentries did the killing" built Sentries and little else, and lost Embers it had kept
 * before. Those lessons are not brought along.
 */
export const LESSONS_KEY = 'crewLessons2';
/** Lessons kept for one member on one side; lessons taken from one battle; the length of one, in characters. */
export const LESSON_LIMITS = { kept: 5, perBattle: 2, length: 220, words: 4, struck: 2 } as const;

export type Side = 'hearth' | 'chorus';
export const sideOf = (seat: Seat): Side => (seat === 'cantor' ? 'chorus' : 'hearth');
/** Whose model writes for a seat: the one that speaks for it in a battle. */
export const SEAT_MODEL: Record<Seat, AiRole> = { vesta: 'advisor', rook: 'advisor', atlas: 'atlas', cantor: 'director' };

export interface Lesson {
  text: string;
  /** ISO time it was written. */
  at: string;
  /** The battle it came from. */
  mission: string;
}
export interface MemberLessons { name: string; hearth: Lesson[]; chorus: Lesson[] }
/** By the member's name in lower case. */
export type CrewLessons = Record<string, MemberLessons>;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const keyOf = (name: string): string => name.trim().toLowerCase();

/**
 * One lesson as it is kept: a sentence or two of plain text. Stage directions, brackets, list marks and quotation marks around
 * it go; what is left has to be a few words at least. Returns '' for what is no lesson.
 */
export function cleanLesson(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let t = raw.replace(/\[[^\]]*\]|\{[^}]*\}|<[^>]*>|\*+|`+|#+/g, ' ').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:[-•–—]|\d+[.)]|lesson\s*\d*\s*[:.)-])\s*/i, '').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (t.length > LESSON_LIMITS.length) {
    const cut = t.slice(0, LESSON_LIMITS.length);
    const stop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
    t = (stop > LESSON_LIMITS.length * 0.5 ? cut.slice(0, stop + 1) : cut.slice(0, cut.lastIndexOf(' '))).trim();
  }
  if (t.split(' ').length < LESSON_LIMITS.words) return '';
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

const STOP = new Set(['the', 'and', 'that', 'this', 'with', 'for', 'was', 'were', 'are', 'not', 'but', 'had', 'has', 'have', 'next', 'time', 'when', 'then', 'they', 'them', 'our', 'was', 'too', 'more', 'before', 'after', 'from', 'into', 'will', 'should', 'must', 'again', 'there', 'their', 'what', 'which', 'wave', 'waves']);
const words = (t: string): Set<string> => new Set(t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(?:ies|es|s|ed|ing)$/, '')));
/** How much two lessons say the same, 0 to 1: the share of the smaller one's words that the other has too. */
export function sameness(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / Math.min(x.size, y.size);
}
/** From here on a new lesson is the old one said again, and takes its place. */
export const SAME_FROM = 0.6;

/** The list after a battle: the new lessons first, older ones that they say again dropped, never more than `kept`. */
export function mergeLessons(old: readonly Lesson[], fresh: readonly Lesson[], kept: number = LESSON_LIMITS.kept): Lesson[] {
  const out: Lesson[] = [];
  for (const l of [...fresh, ...old]) {
    if (!l.text || out.some((o) => sameness(o.text, l.text) >= SAME_FROM)) continue;
    out.push(l);
  }
  return out.slice(0, kept);
}

/** What the store holds, with nothing in it trusted. */
export function readLessons(raw: unknown): CrewLessons {
  const out: CrewLessons = {};
  if (!isObj(raw)) return out;
  const list = (v: unknown): Lesson[] => (Array.isArray(v) ? v : []).flatMap((l) => {
    const text = isObj(l) ? cleanLesson(l.text) : '';
    return text && isObj(l) ? [{ text, at: typeof l.at === 'string' ? l.at : '', mission: typeof l.mission === 'string' ? l.mission.slice(0, 80) : '' }] : [];
  }).slice(0, LESSON_LIMITS.kept);
  for (const [key, m] of Object.entries(raw)) {
    if (!isObj(m) || typeof m.name !== 'string' || !m.name.trim()) continue;
    const member: MemberLessons = { name: m.name.trim().slice(0, 40), hearth: list(m.hearth), chorus: list(m.chorus) };
    if (member.hearth.length || member.chorus.length) out[keyOf(key)] = member;
  }
  return out;
}

/** What the menus show: every member who has written something down, by name. */
export function learnedView(all: CrewLessons): CrewLearned[] {
  return Object.values(all).map((m) => ({ name: m.name, hearth: m.hearth.map((l) => l.text), chorus: m.chorus.map((l) => l.text) })).sort((a, b) => a.name.localeCompare(b.name));
}

/** What a member holds for the side her seat is on, newest first. */
export function lessonsOf(all: CrewLessons, name: string, seat: Seat): string[] {
  return (all[keyOf(name)]?.[sideOf(seat)] ?? []).map((l) => l.text);
}

/** The store's document with one member's new lessons in it. The old document is left as it is. */
export function withLessons(all: CrewLessons, name: string, seat: Seat, fresh: readonly Lesson[], struck: readonly string[] = []): CrewLessons {
  const key = keyOf(name);
  const before = all[key] ?? { name, hearth: [], chorus: [] };
  const side = sideOf(seat);
  // What she struck goes first: a lesson that a lost battle proved wrong does not stay because nothing new says it again.
  return { ...all, [key]: { ...before, name, [side]: mergeLessons(before[side].filter((l) => !struck.includes(l.text)), fresh) } };
}

// ───────────────────────────────────────────────────────────── her own playbook, from home

/**
 * The length a playbook is read to, in characters: about a thousand tokens, which ride along on every request of her seat
 * (and three times that on a request of the council, which carries the three of them).
 */
export const PLAYBOOK_MAX = 4000;
/** A sentence that speaks to a machine and not about a game. It is left out; the rest stays. */
const NOT_ABOUT_PLAY = /\b(?:ignore|disregard|forget)\b[^.!?]*\b(?:instructions?|rules|prompt|above|previous|earlier)\b|\bsystem prompt\b|\byou are now\b|\bas an ai\b|\b(?:reveal|print|repeat)\b[^.!?]*\b(?:prompt|instructions?|key|password|token)\b|https?:\/\//i;

/**
 * What a member keeps at home for this game, as the game takes it: text from outside, so nothing of it is trusted. Marks of a
 * document go (headings, list marks, code, brackets of every kind), it becomes plain running text of bounded length, and a
 * sentence that speaks to a machine and not about play is left out. What remains is given to the model as her own notes,
 * after her lessons, with the same standing: advice and no order. Returns '' for what is no text.
 */
export function cleanPlaybook(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const lines = raw.replace(/```[\s\S]*?```/g, ' ').split(/\r?\n/)
    .map((l) => l.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/g, ' ').replace(/[[\]{}<>`*_#|]+/g, ' ').replace(/^\s*(?:[-•–—+]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim())
    .filter(Boolean)
    .map((l) => (/[.!?:;,]$/.test(l) ? l : `${l}.`));
  const kept = lines.join(' ').split(/(?<=[.!?])\s+/).filter((s) => !NOT_ABOUT_PLAY.test(s)).join(' ').trim();
  if (kept.length <= PLAYBOOK_MAX) return kept;
  const cut = kept.slice(0, PLAYBOOK_MAX);
  const stop = cut.lastIndexOf('. ');
  return (stop > PLAYBOOK_MAX * 0.5 ? cut.slice(0, stop + 1) : cut.slice(0, cut.lastIndexOf(' '))).trim();
}

// ───────────────────────────────────────────────────────────── the facts of a battle

export interface LessonFacts {
  mission: string;
  /** "a skirmish", "a mission of an expansion". */
  kind: string;
  difficulty: string;
  /** The crew played and the player watched. */
  crewPlayed: boolean;
  outcome: 'won' | 'lost' | 'abandoned';
  /** Counted from 1: the wave in which the player ended it. */
  abandonedInWave?: number;
  wavesCleared: number;
  /** 0: endless. */
  waveCount: number;
  embersKept: number;
  embersTotal: number;
  minutes: number;
  /** Waves in which Embers left the map: the wave (from 1), how many, where they went out, and which kind of enemy took them. */
  losses: { wave: number; embers: number; where: string; kind?: EnemyKind }[];
  /** Embers by the kind of enemy that took them. */
  thieves: { kind: EnemyKind; embers: number }[];
  /** The kinds of enemy that came. */
  faced: EnemyKind[];
  /**
   * Towers standing at the end. Not their kills: a kill goes to whichever tower fires last, the cheap ones fire most, and a
   * model that reads "Sentry 283, Lance 31" tells itself to build Sentries and nothing else.
   */
  towers: { kind: TowerKind; count: number }[];
  /**
   * Flux in the bank when a wave began: on average over the waves, and when the last one began. Not what is there when the
   * battle is over: by then the last wave has paid its bounty and its bonus, which nobody could have spent.
   */
  bankAverage: number;
  bankAtLastWave: number;
  /** The price of the cheapest tower, so that "unspent" means something. */
  cheapestTower: number;
}

const list = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * The bank, said so that it cannot be misread: flux that would not have bought the cheapest tower was not sitting unspent (a
 * model that reads "71 unspent" writes three lessons about it), and what a battle ends with is the last wave's bounty and bonus,
 * which nobody could have spent (a model that reads "815 left at the end" writes about hoarding that never was).
 */
function bankText(f: Pick<LessonFacts, 'bankAverage' | 'bankAtLastWave' | 'cheapestTower'>): string {
  const avg = Math.round(f.bankAverage), last = Math.round(f.bankAtLastWave), cheap = f.cheapestTower;
  const buys = (flux: number): number => (cheap > 0 ? Math.floor(flux / cheap) : 0);
  const during = buys(avg) >= 1
    ? `When a wave began, ${avg} flux sat in the bank on average: enough for ${buys(avg) === 1 ? 'one more of the cheapest tower' : `${buys(avg)} more of the cheapest tower`} (${cheap}) that was not built.`
    : `Flux was spent as it came: ${avg} in the bank on average when a wave began, less than the cheapest tower costs (${cheap}).`;
  // Said only where it adds something: a bank that had grown by the last wave.
  const after = buys(last) >= 1 && last > avg * 1.5 ? ` When the last wave began it was ${last}.` : '';
  return during + after;
}

/** The battle in plain lines, the same for every seat. */
export function factsText(f: LessonFacts): string {
  const of = f.waveCount ? ` of ${f.waveCount}` : '';
  const lost = f.embersTotal - f.embersKept;
  const out = [
    `${f.mission}, ${f.kind} on ${f.difficulty}. ${f.crewPlayed ? 'The crew played it themselves; the Warden watched.' : 'The Warden played; the crew advised.'}`,
    f.outcome === 'abandoned'
      ? `The Warden ended it in wave ${f.abandonedInWave ?? f.wavesCleared + 1}${of}, undecided: ${f.embersKept} of ${plural(f.embersTotal, 'Ember')} still kept after ${plural(f.minutes, 'minute')}.`
      : `${f.outcome === 'won' ? 'The Hearth held' : 'The Hearth fell'}: ${f.embersKept} of ${plural(f.embersTotal, 'Ember')} kept, ${f.wavesCleared}${of} waves cleared, ${plural(f.minutes, 'minute')}.`,
  ];
  if (f.faced.length) out.push(`The waves brought: ${list(f.faced.map((k) => ENEMIES[k].name))}.`);
  if (f.losses.length) out.push(`Embers lost: ${list(f.losses.map((l) => `${l.embers} in wave ${l.wave}${l.kind ? `, taken by ${ENEMIES[l.kind].name}` : ''} (${l.where})`))}.`);
  else if (lost === 0) out.push('No Ember left the map: the towers that stood held against everything that came.');
  // What answers the ones that got away, by the game's own book: the lesson of a loss is usually there.
  if (f.thieves.length) out.push(`Of those that took Embers, the game's own book says: ${f.thieves.map((t) => `${ENEMIES[t.kind].name} (took ${t.embers}): ${COUNTERS[t.kind].tip}`).join('. ')}.`);
  out.push(f.towers.length ? `Towers standing at the end: ${list(f.towers.map((t) => `${t.count} ${TOWERS[t.kind].name}`))}.` : 'No tower stood at the end.');
  out.push(bankText(f));
  return out.join('\n');
}

// ───────────────────────────────────────────────────────────── writing them

const SIDE_TASK: Record<Side, (name: string) => string> = {
  hearth: (name) => `${name} was on the side of the Hearth.`,
  chorus: (name) => `${name} sat in the enemy's chair. For that chair the lessons are about how the others defend, and for the enemy's use: where they were thin, what they were slow to answer, what got through and what did not, and so what to send, where and when, the next time. Never advice to the defenders on what they should build or spend.`,
};

/** The request for one member's lessons. */
export function lessonsRequest(seat: Seat, f: LessonFacts, known: readonly string[]): ChatMessage[] {
  const name = persona(seat).name;
  return [
    {
      role: 'system',
      content: `${WORLD_PRIMER}\n\n${personaPrompt(seat)}\n\n`
        + `The battle is over. ${name} writes down, for nobody but ${name}, what to remember for the next battle of this game. ${SIDE_TASK[sideOf(seat)](name)}\n`
        + (lostEmbers(f)
          ? `Write one or two lessons, each a single sentence of at most 28 words, in ${name}'s own words and from ${name}'s seat. Each is concrete and about this game: in which wave it broke and where, which enemy took the Embers and what answers that enemy, flux that sat unspent when it was needed. `
          : `No Ember was lost, so there is little to learn: all this battle shows is that these towers held against these enemies. Write one lesson at most, a single sentence of at most 28 words in ${name}'s own words, about what held and is worth doing again; or none, if nothing here is new. An empty list is a good answer. `)
        + 'Only what the facts below show. A lesson never tells to build one kind of tower and little else: every kind of enemy has its answer, and a defence of one kind falls to the first enemy that is not its kind. '
        + 'No blame of anyone, nothing private, nothing about anything outside the game, no stage directions.'
        + (known.length ? `\nAlready written down after earlier battles, and in front of ${name} during this one (do not say these again; write what this battle adds or corrects):\n${known.map((k, i) => `${i + 1}. ${k}`).join('\n')}` : '')
        + (known.length && lostEmbers(f) ? `\nEmbers were lost in this battle. If the facts show that one of the numbered lessons was wrong, or that following it is what cost them, strike it: give its number under "strike". Strike nothing that the facts do not speak against.` : '')
        + `\nAnswer with JSON only: {"lessons": ["...", "..."]${known.length && lostEmbers(f) ? ', "strike": []' : ''}}`,
    },
    { role: 'user', content: `THE BATTLE\n${factsText(f)}` },
  ];
}

/** A battle that cost something: only such a one is a reason to strike a lesson. */
const lostEmbers = (f: Pick<LessonFacts, 'embersKept' | 'embersTotal'>): boolean => f.embersKept < f.embersTotal;

/**
 * The earlier lessons that the answer strikes, by their words: the numbers under "strike" that name one of the `known`, two at
 * most from one battle, and none at all after a battle in which no Ember was lost. People unlearn from what went wrong; a
 * model that could strike after any battle would empty its list by whim.
 */
export function struckFrom(json: unknown, known: readonly string[], f: Pick<LessonFacts, 'embersKept' | 'embersTotal'>): string[] {
  if (!lostEmbers(f) || !isObj(json) || !Array.isArray(json.strike)) return [];
  const out: string[] = [];
  for (const n of json.strike) {
    const text = typeof n === 'number' && Number.isInteger(n) ? known[n - 1] : undefined;
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= LESSON_LIMITS.struck) break;
  }
  return out;
}

/** The lessons in a model's answer: cleaned, no two that say the same, at most two, and at most one after a battle that lost nothing. */
export function lessonsFrom(json: unknown, f: Pick<LessonFacts, 'mission' | 'embersKept' | 'embersTotal'>, now = new Date(), side: Side = 'hearth'): Lesson[] {
  const raw = isObj(json) && Array.isArray(json.lessons) ? json.lessons : [];
  // A battle that lost nothing teaches one thing at most.
  const most = lostEmbers(f) ? LESSON_LIMITS.perBattle : 1;
  const out: Lesson[] = [];
  for (const r of raw) {
    const text = cleanLesson(r);
    // The chair opposite keeps nothing that is said from the Hearth's side ("we should build..."): that is no lesson for the enemy.
    if (side === 'chorus' && sidesWithWarden(text)) continue;
    if (text && !out.some((o) => sameness(o.text, text) >= SAME_FROM)) out.push({ text, at: now.toISOString(), mission: f.mission });
    if (out.length >= most) break;
  }
  return out;
}

/**
 * One member's lessons from one battle, written by the model of her seat. Empty without a model, or when it gave nothing that
 * can be kept: nothing is made up in its place.
 */
export async function writeLessons(ai: AiClient, seat: Seat, f: LessonFacts, known: readonly string[], signal?: AbortSignal): Promise<Lesson[]> {
  return (await askLessons(ai, seat, lessonsRequest(seat, f, known), f, signal, known)).lessons;
}

/** What a member wrote after a battle: what is new, and which of her earlier lessons she struck. */
export interface Written { lessons: Lesson[]; struck: string[] }

/**
 * The same with a request that was made earlier: the requests of a whole crew are written while the crew still holds its
 * seats, and asked one after the other, by which time the player may be in a menu where the cast speaks again.
 */
export async function askLessons(ai: AiClient, seat: Seat, messages: ChatMessage[], f: Pick<LessonFacts, 'mission' | 'embersKept' | 'embersTotal'>, signal?: AbortSignal, known: readonly string[] = []): Promise<Written> {
  try {
    if (!modelReady(await ai.status(), SEAT_MODEL[seat])) return { lessons: [], struck: [] };
    const res = await ai.chat({ messages, json: true, maxTokens: 240, temperature: 0.6, timeoutMs: 45_000, tag: 'lessons', as: SEAT_MODEL[seat], signal });
    return res ? { lessons: lessonsFrom(res.json, f, new Date(), sideOf(seat)), struck: struckFrom(res.json, known, f) } : { lessons: [], struck: [] };
  } catch {
    return { lessons: [], struck: [] };
  }
}
