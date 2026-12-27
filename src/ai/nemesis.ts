/**
 * Nemesis memory: what the Chorus remembers about how this Warden plays. One or two sentences per
 * battle, kept on disk through client.store and fed back into director prompts and menus.
 */
import { modelReady, type AiClient } from '../core/ai';
import type { BiomeId, DamageType, DifficultyId, EnemyKind, TowerKind } from '../core/types';
import { ENEMIES, TOWERS } from '../data';
import { WORLD_PRIMER, persona, speechRules } from './personas';
import { clampSentences, isObject, pct, plain, plural, wordCount } from './text';

export const NEMESIS_KEY = 'nemesis';
export const MAX_MEMORIES = 30;
const MEMORY_WORDS = 60;

/** What the game layer knows when a mission ends. */
export interface BattleSummary {
  missionId: string;
  mapName: string;
  biome: BiomeId;
  difficulty: DifficultyId;
  victory: boolean;
  coresKept: number;
  coresTotal: number;
  wavesCleared: number;
  waveCount: number; // 0 = endless
  towers: { kind: TowerKind; built: number; kills: number; damage: number }[];
  damageByType?: Partial<Record<DamageType, number>>;
  /** Share of towers (0-1) near the Hearth or near a gate, in words: "at the Hearth", "by the north gate". */
  favouredArea?: string;
  /** Kinds that did best against the Warden. */
  /** `escapedWithCore`: carriers that left with Embers; `coresTaken`: the Embers they left with (one carrier can take several). */
  leakers?: { kind: EnemyKind; escapedWithCore: number; reachedHearth: number; coresTaken?: number }[];
  /** Average banked flux; high values mean hoarding. */
  averageBank?: number;
  towersSold?: number;
  wavesCalledEarly?: number;
  /** Labels of the attacks that worked. */
  bestIntents?: string[];
  /** Tower kinds the Warden could build in this battle. When given, nothing is said about a tower it could not have built. */
  available?: TowerKind[];
  /** Kinds we sent. When given, nothing is said about what a missing tower let through if we never sent it. */
  sent?: EnemyKind[];
}

export interface NemesisEntry {
  text: string;
  /** ISO. */
  date: string;
  missionId: string;
  mapName: string;
  biome: BiomeId;
  difficulty: DifficultyId;
  victory: boolean;
  towers: TowerKind[];
  /** 0-1: how much there was to learn. */
  weight: number;
  source: 'llm' | 'heuristic';
}

export interface RecallContext {
  missionId?: string;
  biome?: BiomeId;
  difficulty?: DifficultyId;
  /** Kinds the Warden is using now. */
  towers?: readonly TowerKind[];
}

const list = (items: string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const byDamage = (s: BattleSummary): BattleSummary['towers'] => [...s.towers].filter((t) => t.built > 0).sort((a, b) => b.damage - a.damage);

/** "Sentries", "Scorches", "Drone Bays". */
export const many = (k: TowerKind): string => (/s$/.test(TOWERS[k].name) ? `${TOWERS[k].name} towers` : `${TOWERS[k].name}s`.replace(/([^aeiou])ys$/, '$1ies').replace(/(ch|sh|x)s$/, '$1es'));

/** Habits worth remembering, most telling first. Facts for the LLM and material for the template. */
export function readHabits(s: BattleSummary): string[] {
  const out: string[] = [];
  const used = byDamage(s);
  const total = used.reduce((n, t) => n + t.damage, 0);
  const built = used.reduce((n, t) => n + t.built, 0);
  if (used.length && total > 0) {
    const share = used[0].damage / total;
    if (share > 0.45) out.push(`leaned on its ${many(used[0].kind)} for ${pct(share)} of the killing`);
    else out.push(`spread its work between ${list(used.slice(0, 3).map((t) => many(t.kind)))}`);
  }
  if (s.favouredArea) out.push(`kept most of its guns ${s.favouredArea}`);
  // A tower it was not offered, or a threat we never sent, is no habit.
  const could = (k: TowerKind): boolean => !s.available || s.available.includes(k);
  const has = (k: TowerKind): boolean => used.some((t) => t.kind === k);
  const flew = !s.sent || s.sent.some((k) => ENEMIES[k].flying);
  if (built >= 5 && flew && (could('javelin') || could('arc')) && !has('javelin') && !has('arc')) out.push('built nothing made for the sky');
  if (built >= 6 && could('beacon') && !has('beacon')) out.push('built no Beacon');
  if (built >= 6 && could('stasis') && !has('stasis')) out.push('never slowed us');
  if ((s.averageBank ?? 0) > 500) out.push(`hoarded its flux, about ${Math.round((s.averageBank ?? 0) / 50) * 50} at a time`);
  if ((s.wavesCalledEarly ?? 0) >= 3) out.push('called us in early, again and again');
  if ((s.towersSold ?? 0) >= 4) out.push('kept selling and rebuilding');
  return out;
}

/** Memory written without the LLM. */
export function heuristicMemory(s: BattleSummary): string {
  const habits = readHabits(s).slice(0, 2);
  // By Embers, not by carriers: one Cantor that left with three took more than two Skitters.
  const took = (l: NonNullable<BattleSummary['leakers']>[number]): number => l.coresTaken ?? l.escapedWithCore;
  const thief = [...(s.leakers ?? [])].filter((l) => l.escapedWithCore > 0).sort((a, b) => took(b) - took(a))[0];
  const lost = s.coresTotal - s.coresKept;
  const first = `At ${s.mapName} the Warden ${habits.length ? list(habits) : 'gave us little to study'}.`;
  const second = thief
    ? `Our ${ENEMIES[thief.kind].name}s took ${plural(took(thief), 'Ember')} from it.`
    : s.victory ? (lost > 0 ? `It kept ${s.coresKept} of ${s.coresTotal} Embers.` : 'We left with nothing.')
      : `Its light went out on verse ${s.wavesCleared + 1}.`;
  return `${first} ${second}`;
}

/** Close, lost and high-difficulty battles teach the most; short ones teach little. */
function weigh(s: BattleSummary): number {
  const kept = s.coresTotal > 0 ? s.coresKept / s.coresTotal : 0;
  const played = s.waveCount > 0 ? Math.min(1, s.wavesCleared / s.waveCount) : Math.min(1, s.wavesCleared / 15);
  const level = { recruit: 0, warden: 0.1, veteran: 0.2, nightmare: 0.3 }[s.difficulty] ?? 0.1;
  return Math.min(1, 0.2 + 0.3 * played + 0.2 * (1 - kept) + level);
}

/** A function: who holds the Cantor's seat is known when the memory is written (src/core/crew.ts). */
const SYSTEM = (): string => `${WORLD_PRIMER}

${persona('cantor').name}: ${persona('cantor').bible}

After each battle the Chorus stores one memory of HOW this Warden plays, so that it can counter the habit next time.
Write that memory: one or two sentences, at most 38 words, in our voice ("we"), past tense, calling the player "the Warden" or "it".
Name the place, the habit (tower names, where they stood, what was neglected) and what worked against it. Concrete and useful for planning, with one quiet, unsettling touch.
Use only what the report says; never guess at what was not reported. Name no tower and no kind of ours that the report does not name, and speak of flying or the sky only if the report does. Do not address the Warden. Do not mention waves as "waves"; we call them verses.
${speechRules('cantor')}
Reply with the memory only.`;

function facts(s: BattleSummary): string {
  const lines = [
    `Place: ${s.mapName} (${s.biome}), difficulty ${s.difficulty}.`,
    `Outcome: ${s.victory ? 'the Warden held' : 'the Hearth fell to us'}; it kept ${s.coresKept} of ${s.coresTotal} Embers; ${s.wavesCleared} verses survived${s.waveCount ? ` of ${s.waveCount}` : ''}.`,
    `Its towers: ${byDamage(s).slice(0, 7).map((t) => `${t.built} ${TOWERS[t.kind].name} (${t.kills} kills)`).join(', ') || 'none'}.`,
  ];
  const habits = readHabits(s);
  if (habits.length) lines.push(`Habits: it ${habits.join('; it ')}.`);
  const leak = (s.leakers ?? []).filter((l) => l.escapedWithCore || l.reachedHearth);
  lines.push(leak.length ? `What worked: ${leak.slice(0, 3).map((l) => `${ENEMIES[l.kind].name}s (${ENEMIES[l.kind].flying ? 'flyers' : l.kind === 'burrower' ? 'they tunnel under the guns' : 'on foot'}; ${l.reachedHearth} reached the Hearth, ${l.escapedWithCore} left with an Ember)`).join(', ')}.` : 'Nothing of ours reached the Hearth.');
  if (s.sent?.length) lines.push(`We sent: ${s.sent.map((k) => `${ENEMIES[k].name}s${ENEMIES[k].flying ? ' (flyers)' : ''}`).join(', ')}${s.sent.some((k) => ENEMIES[k].flying) ? '' : `. ${GROUNDED_ONLY}`}.`);
  if (s.bestIntents?.length) lines.push(`Attacks that got furthest: ${s.bestIntents.slice(0, 3).map((x) => plain(x, 100)).join('; ')}.`);
  return lines.join('\n');
}

/** Said in the report when no flyer was sent. */
const GROUNDED_ONLY = 'All of ours went on foot';
const FLIGHT = /\b(fl(y|ies|ew|own|yers?|ying|ight)|wings?|winged|sky|skies|air|airborne|overhead)\b/i;
const names = (text: string, table: Record<string, { name: string }>): string[] =>
  Object.values(table).map((d) => d.name).filter((n) => new RegExp(`\\b${n.replace(/ /g, '\\s+')}(s|es)?\\b`).test(text) || (n.endsWith('y') && new RegExp(`\\b${n.slice(0, -1)}ies\\b`).test(text)));

/**
 * Does the memory only speak of what the report holds? A model that hears "built no Beacon" likes to add what
 * flew past it. Towers and our kinds it names must be named in the report, and flight needs a flyer in it.
 * A memory that fails is replaced by the template, which states facts only.
 */
export function grounded(text: string, report: string): boolean {
  const told = (table: Record<string, { name: string }>): boolean => { const known = names(report, table); return names(text, table).every((n) => known.includes(n)); };
  return told(TOWERS) && told(ENEMIES) && (!FLIGHT.test(text) || FLIGHT.test(report));
}

function readEntry(v: unknown): NemesisEntry | null {
  if (!isObject(v) || typeof v.text !== 'string') return null;
  const text = plain(v.text, 400);
  if (!text) return null;
  const e = v as Partial<NemesisEntry>;
  return {
    text,
    date: typeof e.date === 'string' && !Number.isNaN(Date.parse(e.date)) ? e.date : new Date(0).toISOString(),
    missionId: String(e.missionId ?? ''),
    mapName: String(e.mapName ?? ''),
    biome: e.biome ?? 'verdant',
    difficulty: e.difficulty ?? 'warden',
    victory: e.victory === true,
    towers: Array.isArray(e.towers) ? e.towers.filter((k) => Object.hasOwn(TOWERS, k)) : [],
    weight: typeof e.weight === 'number' && Number.isFinite(e.weight) ? Math.min(1, Math.max(0, e.weight)) : 0.4,
    source: e.source === 'llm' ? 'llm' : 'heuristic',
  };
}

const readEntries = (raw: unknown): NemesisEntry[] =>
  (isObject(raw) && Array.isArray(raw.entries) ? raw.entries : Array.isArray(raw) ? raw : []).slice(0, 200).map(readEntry).filter((e): e is NemesisEntry => e !== null);

/** One document out of two that grew apart (see StoreOptions.reconcile in client.ts). */
export function mergeMemories(server: unknown, mine: unknown): { version: number; entries: NemesisEntry[] } {
  const all = new Map([...readEntries(server), ...readEntries(mine)].map((e) => [`${e.date}|${e.text}`, e]));
  return { version: 1, entries: prune([...all.values()].sort((a, b) => a.date.localeCompare(b.date)), Date.now()) };
}

/** Drop the least valuable memories, thinning out a place that has many before others. */
function prune(list: NemesisEntry[], now: number): NemesisEntry[] {
  const kept = [...list];
  const newest = kept[kept.length - 1];
  while (kept.length > MAX_MEMORIES) {
    let worst = -1;
    let low = Infinity;
    kept.forEach((e, i) => {
      if (e === newest) return;
      const crowd = kept.filter((o) => o.missionId === e.missionId).length;
      const value = e.weight + freshness(e, now) - 0.15 * (crowd - 1);
      if (value < low) { low = value; worst = i; }
    });
    kept.splice(worst, 1);
  }
  return kept;
}

export class NemesisMemory {
  private entries: NemesisEntry[] = [];
  private loading: Promise<void> | null = null;

  constructor(private readonly client: AiClient, private readonly opts: { timeoutMs?: number; useLlm?: () => boolean } = {}) {}

  /** Read the stored memories. Safe to call often; record() and all async methods call it themselves. */
  load(): Promise<void> {
    this.loading ??= this.read();
    return this.loading;
  }

  private async read(): Promise<void> {
    try {
      this.entries = readEntries(await this.client.store.get<unknown>(NEMESIS_KEY));
    } catch {
      // keep what we have
    }
  }

  /** Newest first. Empty until load() has finished. */
  all(): readonly NemesisEntry[] {
    return [...this.entries].sort((a, b) => b.date.localeCompare(a.date));
  }

  /** Write and store the memory of a finished battle. Resolves to the new entry; never rejects. */
  async record(s: BattleSummary, date = new Date()): Promise<NemesisEntry> {
    const written = await this.write(s);
    // Read again: the Warden may have erased the profile, or another instance written, since the mission began.
    await this.read();
    this.loading = Promise.resolve();
    const entry: NemesisEntry = {
      text: written ?? heuristicMemory(s),
      date: date.toISOString(),
      missionId: s.missionId, mapName: s.mapName, biome: s.biome, difficulty: s.difficulty, victory: s.victory,
      towers: byDamage(s).slice(0, 4).map((t) => t.kind),
      weight: weigh(s),
      source: written ? 'llm' : 'heuristic',
    };
    this.entries = prune([...this.entries, entry], date.getTime());
    try {
      await this.client.store.set(NEMESIS_KEY, { version: 1, entries: this.entries });
    } catch {
      // kept in memory for this session
    }
    return entry;
  }

  /**
   * Up to n memories, most relevant first: same place and biome, towers in use now, recent and
   * instructive ones. Feed the result to WaveContext.memory.
   */
  recall(n: number, ctx: RecallContext = {}): string[] {
    const now = Date.now();
    const score = (e: NemesisEntry): number =>
      e.weight + freshness(e, now) + (ctx.missionId && e.missionId === ctx.missionId ? 1 : 0) + (ctx.biome === e.biome ? 0.3 : 0) +
      0.25 * (ctx.towers ? new Set(ctx.towers.filter((k) => e.towers.includes(k))).size : 0);
    return [...this.entries].sort((a, b) => score(b) - score(a)).slice(0, Math.max(0, n)).map((e) => e.text);
  }

  async clear(): Promise<void> {
    await this.load();
    this.entries = [];
    await this.client.store.remove(NEMESIS_KEY);
  }

  private async write(s: BattleSummary): Promise<string | null> {
    try {
      if (this.opts.useLlm && !this.opts.useLlm()) return null;
      if (!modelReady(await this.client.status(), 'memory')) return null;
      const report = facts(s);
      const reply = await this.client.chat({
        messages: [{ role: 'system', content: SYSTEM() }, { role: 'user', content: report }],
        maxTokens: 160, temperature: 0.7, timeoutMs: this.opts.timeoutMs ?? 10_000, tag: 'memory',
      });
      if (!reply) return null;
      const text = clampSentences(plain(reply.text).replace(/^"|"$/g, ''), MEMORY_WORDS);
      return wordCount(text) >= 8 && grounded(text, report) ? text : null;
    } catch {
      return null;
    }
  }
}

/** 0.6 today, half that after two weeks. */
function freshness(e: NemesisEntry, now: number): number {
  const days = Math.max(0, now - Date.parse(e.date)) / 86_400_000;
  return 0.6 * 0.5 ** (days / 14);
}
