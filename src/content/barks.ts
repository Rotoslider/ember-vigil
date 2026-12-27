/**
 * Offline fallback lines ("barks"). Written as "[cue] text"; parsed once at load.
 *
 *   pickBark('waveClear', 'rook', rng)      → { speaker: 'rook', text, cue? } or null if ROOK has no pool there
 *   pickBark('waveClear', null, rng)        → any speaker who has something to say
 *   pickBark('enemySeen.brood', null, rng)  → VESTA
 *
 * Every line is self-contained: no placeholders, no contractions (the TTS reads them more evenly and
 * it is the house style), short enough for one breath or two.
 *
 * A member of the player's own crew (src/core/crew.ts) may bring lines for a situation: while the crew plays, those are the
 * pool of the member's seat there. Where the member brings none, the seat's own lines stand.
 */
import { crewMember } from '../core/crew';
import type { DialogueLine, EnemyKind, TowerKind } from '../core/types';
import { ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import { ATLAS_BARKS } from './barks/atlas';
import { CANTOR_BARKS } from './barks/cantor';
import { ENEMY_SEEN } from './barks/enemies';
import { ROOK_BARKS } from './barks/rook';
import { SITUATIONS, type BarkPools, type BarkSituation, type BarkSpeaker, type BaseSituation } from './barks/situations';
import { TOWER_BUILT } from './barks/towers';
import { VESTA_BARKS } from './barks/vesta';

export { SITUATIONS };
export type { BarkSituation, BarkSpeaker, BaseSituation };

export const BARK_SPEAKERS: readonly BarkSpeaker[] = ['vesta', 'rook', 'atlas', 'cantor'];

/** Anything with a next() in [0, 1): core's Rng, or { next: Math.random }. */
export interface RandomSource { next(): number }

export interface BarkLine extends DialogueLine { speaker: BarkSpeaker }

type Pools = Partial<Record<BarkSpeaker, readonly BarkLine[]>>;

const CUE = /^\[([a-z]+)\]\s+/;

function parse(speaker: BarkSpeaker, raw: string): BarkLine {
  const m = CUE.exec(raw);
  return m ? { speaker, text: raw.slice(m[0].length), cue: m[1] } : { speaker, text: raw };
}

function build(): Record<BarkSituation, Pools> {
  const out: Partial<Record<BarkSituation, Pools>> = {};
  const bySpeaker: Record<BarkSpeaker, BarkPools> = {
    vesta: VESTA_BARKS, rook: ROOK_BARKS, atlas: ATLAS_BARKS, cantor: CANTOR_BARKS,
  };
  for (const situation of Object.keys(SITUATIONS) as BaseSituation[]) {
    const pools: Pools = {};
    for (const speaker of BARK_SPEAKERS) {
      const lines = bySpeaker[speaker][situation];
      if (lines) pools[speaker] = lines.map((l) => parse(speaker, l));
    }
    out[situation] = pools;
  }
  for (const k of ENEMY_KINDS) out[enemySeen(k)] = { vesta: ENEMY_SEEN[k].map((l) => parse('vesta', l)) };
  for (const k of TOWER_KINDS) out[towerBuilt(k)] = { rook: TOWER_BUILT[k].map((l) => parse('rook', l)) };
  return out as Record<BarkSituation, Pools>;
}

export const enemySeen = (kind: EnemyKind): BarkSituation => `enemySeen.${kind}`;
export const towerBuilt = (kind: TowerKind): BarkSituation => `towerBuilt.${kind}`;

/** situation → speaker → lines. */
export const BARKS: Readonly<Record<BarkSituation, Pools>> = build();

/** Speakers with a pool for this situation, in BARK_SPEAKERS order. */
export function speakersFor(situation: BarkSituation): BarkSpeaker[] {
  return BARK_SPEAKERS.filter((s) => (BARKS[situation][s]?.length ?? 0) > 0);
}

/** The lines that the crew member in this seat brought for the situation, if the crew plays and brought any. */
export function ownLines(situation: string, speaker: BarkSpeaker): readonly string[] | null {
  const lines = crewMember(speaker)?.lines;
  return lines && Object.hasOwn(lines, situation) && lines[situation].length ? lines[situation] : null;
}

/**
 * The lines that a crew member brought for one moment, taken in turn: none is said again before all the others of that moment
 * have been said since, for as long as the bag lives (a battle, not a wave). A member brings two or three lines for a moment
 * that a lost battle has seven times, so each comes round; what must not happen is the same one twice with nothing between,
 * or one of three every other time. The first round is in a random order, and from then on the lines keep it.
 * Where the first round still has a choice, it does not take the words this speaker said last for another moment.
 */
export class LineBag {
  private readonly said = new Map<string, number[]>();
  private readonly lastWords = new Map<string, string>();

  reset(): void {
    this.said.clear();
    this.lastWords.clear();
  }

  /** The index of the line to say now, or -1 for an empty pool. `key` names the pool, `who` the speaker. */
  next(key: string, pool: readonly string[], rng: RandomSource, who = ''): number {
    if (!pool.length) return -1;
    const said = this.said.get(key) ?? [];
    // Out for now: the last n - 1 that were said. One line is always left, and after the first round exactly one.
    const out = pool.length > 1 ? said.slice(-(pool.length - 1)) : [];
    const fresh = pool.map((_, i) => i).filter((i) => !out.includes(i));
    const words = (i: number): string => pool[i].trim().toLowerCase();
    const other = fresh.filter((i) => words(i) !== this.lastWords.get(who));
    const index = choose(other.length ? other : fresh, rng) ?? 0;
    this.said.set(key, [...said, index].slice(-pool.length));
    this.lastWords.set(who, words(index));
    return index;
  }
}

/** Remembers what was said. Make one per mission, or use the shared pickBark(). */
export class BarkPicker {
  private readonly recent = new Map<string, number[]>();
  private readonly own = new LineBag();

  /**
   * A line, or null when that speaker has nothing for the situation. Never repeats any of the last
   * floor(n / 2) lines of the same pool; of the lines that a crew member brought, none before all the
   * others have been said (LineBag). `exclude` drops speakers when `speaker` is null, e.g.
   * ['cantor'] before CANTOR_SPEAKS_FROM_INDEX.
   */
  pick(
    situation: BarkSituation, speaker: BarkSpeaker | null, rng: RandomSource, exclude: readonly BarkSpeaker[] = [],
  ): BarkLine | null {
    // Among several who could speak, a crew member with a line of their own for this moment goes first.
    const withOwn = BARK_SPEAKERS.filter((s) => !exclude.includes(s) && ownLines(situation, s));
    const who = speaker ?? choose(withOwn.length ? withOwn : speakersFor(situation).filter((s) => !exclude.includes(s)), rng);
    const own = who && ownLines(situation, who);
    const pool = own ? own.map((raw) => parse(who, raw)) : who && BARKS[situation][who];
    if (!pool?.length) return null;
    const key = `${situation}:${who}${own ? ':own' : ''}`;
    if (own) return pool[this.own.next(key, own, rng, who)];
    const recent = this.recent.get(key) ?? [];
    const fresh = pool.map((_, i) => i).filter((i) => !recent.includes(i));
    const index = choose(fresh, rng) ?? 0;
    this.recent.set(key, [...recent, index].slice(-Math.floor(pool.length / 2)));
    return pool[index];
  }

  reset(): void {
    this.recent.clear();
    this.own.reset();
  }
}

function choose<T>(items: readonly T[], rng: RandomSource): T | undefined {
  return items[Math.min(items.length - 1, Math.floor(rng.next() * items.length))];
}

const shared = new BarkPicker();

/** pick() on a picker shared by the whole app. */
export function pickBark(
  situation: BarkSituation, speaker: BarkSpeaker | null, rng: RandomSource, exclude?: readonly BarkSpeaker[],
): BarkLine | null {
  return shared.pick(situation, speaker, rng, exclude);
}
