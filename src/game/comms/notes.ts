/**
 * After a battle in which a crew of the player's own spoke or played: a note for each member, in plain words, of what happened
 * and what she said, so that she can be told of it and talk about it afterwards. Also for a battle that the Warden ended
 * while it was fought, once its first wave was over: the note then says so, and how far it had got. This is the game's side only. The notes are
 * kept in the game's own store (`crewNotes`, the last 30 battles). They are passed on only where the crew file switches that on
 * (`notes`, server/notes.ts).
 */
import { SEATS, crewIsPlaying, crewMember, type Seat } from '../../core/crew';
import type { EnemyKind, TowerKind } from '../../core/types';
import { ENEMIES, TOWERS } from '../../data';
import type { SimSummary } from '../../sim';
import type { MissionModule, MissionRuntime } from '../types';

export const CREW_NOTES_KEY = 'crewNotes';
const KEPT = 30;
const QUOTES = 3;

export interface BattleFacts {
  /** "27 December 2026". */
  date: string;
  mission: string;
  /** "a skirmish", "a mission of an expansion". */
  kind: string;
  difficulty: string;
  /** The crew played and the Warden watched. */
  crewPlayed: boolean;
  /** The Warden ended the battle while it was being fought: the wave it was in, counted from 1. */
  abandonedInWave?: number;
  summary: Pick<SimSummary, 'victory' | 'coresKept' | 'coresTotal' | 'wavesCleared' | 'timeSec'>;
  waveCount: number;
  /** Towers standing at the end, and the kills of each kind. */
  towers: { kind: TowerKind; count: number; kills: number }[];
  /**
   * Kinds that left the map carrying Embers: how many carriers of each, and how many Embers they took between them (a Crusher
   * leaves with two, a Cantor with three). `embers` is missing where the battle was not counted that way.
   */
  thieves: { kind: EnemyKind; carriers: number; embers?: number }[];
  /** Embers that left the map, all carriers together. */
  embersGone: number;
  /** The council's own count, when the crew played. */
  council: string;
  /** What each seat said, oldest first. */
  said: Partial<Record<Seat, string[]>>;
}

export interface BattleNotes {
  at: string;
  mission: string;
  victory: boolean;
  crewPlayed: boolean;
  /** The Warden ended it before it was decided. */
  abandoned?: true;
  /** One note a seat that a member held. */
  notes: Partial<Record<Seat, { name: string; text: string }>>;
}

const SEAT_WAS: Record<Seat, string> = {
  vesta: "the lead's seat: tactics, and the voice in the Warden's ear",
  rook: "the engineer's seat: what is built, what it costs and what is wasted",
  atlas: "the surveyor's seat: the ground, and where the defence is thin",
  cantor: 'the chair opposite: you spoke for the Chorus, the enemy, and played to take the Embers',
};

const list = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The note for one seat. Second person: it is told to the member, or read by her. */
export function battleNote(seat: Seat, f: BattleFacts): string {
  const s = f.summary;
  const lost = s.coresTotal - s.coresKept;
  const out = [
    `Ember Vigil, ${f.date}. ${f.mission}, ${f.kind} on ${f.difficulty}. You held ${SEAT_WAS[seat]}. ${f.crewPlayed ? 'The crew played this battle itself and the Warden watched.' : 'The Warden played and the crew advised.'}`,
    f.abandonedInWave
      ? `The Warden ended the battle in wave ${f.abandonedInWave} of ${f.waveCount}, before it was decided: ${s.coresKept} of ${plural(s.coresTotal, 'Ember')} were still kept, ${plural(s.wavesCleared, 'wave')} cleared, after ${Math.max(1, Math.round(s.timeSec / 60))} minutes.${seat === 'cantor' ? ` For your side that is ${lost === 0 ? 'nothing taken' : `${plural(lost, 'Ember')} taken`} so far, and no result.` : ''}`
      : `${s.victory ? 'The Hearth held' : 'The Hearth fell'}: ${s.coresKept} of ${plural(s.coresTotal, 'Ember')} kept, ${s.wavesCleared} of ${plural(f.waveCount, 'wave')} cleared, in ${Math.max(1, Math.round(s.timeSec / 60))} minutes.${seat === 'cantor' ? ` For your side that is ${lost === 0 ? 'nothing taken' : `${plural(lost, 'Ember')} taken`}${s.victory ? ', and the battle lost' : ', and the battle won'}.` : ''}`,
  ];
  if (f.towers.length) {
    const best = [...f.towers].sort((a, b) => b.kills - a.kills)[0];
    out.push(`${f.abandonedInWave ? 'Standing when it ended' : 'Standing at the end'}: ${list(f.towers.map((t) => `${t.count} ${TOWERS[t.kind].name}`))}.${best.kills > 0 ? ` The ${TOWERS[best.kind].name} did the most killing (${best.kills}).` : ''}`);
  } else out.push(f.abandonedInWave ? 'No tower stood yet.' : 'No tower stood at the end.');
  if (f.thieves.length) {
    // By Embers, so that the line adds up to what was lost: a Crusher leaves with two and a Cantor with three. Where the Embers
    // of each kind are not known, or do not account for every Ember that is gone, the carriers are named and the Embers beside them.
    const carriers = f.thieves.reduce((n, t) => n + t.carriers, 0);
    const byEmbers = f.thieves.every((t) => t.embers !== undefined) && f.thieves.reduce((n, t) => n + (t.embers ?? 0), 0) === f.embersGone;
    out.push(byEmbers
      ? `Embers carried off the field, by the kind that took them: ${list(f.thieves.map((t) => `${ENEMIES[t.kind].name} (${t.embers})`))}.`
      : `Who carried Embers off the field: ${list(f.thieves.map((t) => plural(t.carriers, ENEMIES[t.kind].name)))}${f.embersGone > 0 ? (carriers === 1 ? `, with ${plural(f.embersGone, 'Ember')}` : `, ${plural(f.embersGone, 'Ember')} between them`) : ''}.`);
  }
  if (f.crewPlayed && f.council) out.push(f.council);
  const mine = (f.said[seat] ?? []).slice(-QUOTES);
  if (mine.length) out.push(`Some of what you said: ${mine.map((t) => `"${t}"`).join(' ')}`);
  return out.join('\n');
}

/** A note for every seat that a member of the crew holds. */
export function battleNotes(f: BattleFacts): BattleNotes['notes'] {
  const notes: BattleNotes['notes'] = {};
  for (const seat of SEATS) {
    const member = crewMember(seat);
    if (member) notes[seat] = { name: member.name, text: battleNote(seat, f) };
  }
  return notes;
}

const IDLE: MissionModule = { onEvents() {}, update() {}, resync() {}, dispose() {} };

export function createNotesModule(rt: MissionRuntime): MissionModule {
  // Only where a crew of the player's own speaks: the cast has nobody to tell.
  if (!crewIsPlaying()) return IDLE;
  const { sim, launch } = rt;
  /** The notes of this battle: kept, and passed on where the crew file says so. `abandonedInWave`: the Warden ended it there. */
  async function write(summary: SimSummary, abandonedInWave?: number): Promise<void> {
    const stats = sim.state.stats;
    const standing = new Map<TowerKind, number>();
    for (const t of sim.state.towers) standing.set(t.kind, (standing.get(t.kind) ?? 0) + 1);
    const comms = rt.services.ui.hud.peek().comms;
    const said: BattleFacts['said'] = {};
    for (const c of comms) {
      if (c.kind === 'system' || c.kind === 'player' || c.speaker === 'warden' || c.speaker === 'system') continue;
      (said[c.speaker] ??= []).push(c.text);
    }
    const facts: BattleFacts = {
      date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
      mission: launch.mission.name, kind: launch.mode === 'skirmish' ? 'a skirmish' : 'a mission of an expansion', difficulty: launch.difficulty,
      crewPlayed: launch.crewPlays === true, summary, waveCount: launch.waveCount || summary.wavesCleared,
      ...(abandonedInWave ? { abandonedInWave } : {}),
      towers: [...standing].map(([kind, count]) => ({ kind, count, kills: stats.byTower[kind]?.kills ?? 0 })),
      thieves: (Object.keys(stats.byEnemy) as EnemyKind[]).filter((k) => stats.byEnemy[k].escapedWithCore > 0).map((kind) => ({ kind, carriers: stats.byEnemy[kind].escapedWithCore, embers: stats.byEnemy[kind].coresTaken })),
      embersGone: stats.coresLost,
      council: comms.find((c) => c.kind === 'system' && c.text.startsWith('The crew made '))?.text ?? '',
      said,
    };
    const entry: BattleNotes = { at: new Date().toISOString(), mission: facts.mission, victory: !abandonedInWave && summary.victory, crewPlayed: facts.crewPlayed, ...(abandonedInWave ? { abandoned: true as const } : {}), notes: battleNotes(facts) };
    try {
      const { store } = rt.services.ai;
      const before = await store.get(CREW_NOTES_KEY);
      await store.set(CREW_NOTES_KEY, [entry, ...(Array.isArray(before) ? before : [])].slice(0, KEPT));
    } catch {
      // a note that could not be kept is no reason to hold the debrief
    }
    // Passed on to where the crew file says, if it says so (server/notes.ts). Not waited for, and nothing is said of it.
    const pass = (rt.services.ai as { leaveNotes?: (notes: Record<string, string>) => Promise<void> }).leaveNotes;
    if (pass) void pass(Object.fromEntries(Object.entries(entry.notes).map(([seat, n]) => [seat, n.text]))).catch(() => undefined);
  }
  return {
    ...IDLE,
    onEnd: ({ summary }) => write(summary),
    // The Warden ended it. A battle that was left before its first wave was over is no battle to tell of.
    onAbandon({ summary }) {
      if (summary.wavesCleared < 1) return;
      void write(summary, Math.max(1, sim.state.wave.index + 1));
    },
  };
}
