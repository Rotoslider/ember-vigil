/**
 * A crew of the player's own in the four seats: other names, characters, lines and voices. A seat keeps its job, so the
 * member in VESTA's seat still gives the intel and takes the orders. docs/CREW.md is the player's guide.
 *
 * The file (config/crew.local.json) is read by the server (server/crew.ts). The browser is sent the seated crew without
 * the voices, puts it down here with setCrew(), and the app says with crewPlays() whether the battle at hand is theirs.
 */
import { isKeyShaped } from './keys';
import type { Speaker } from './types';

export type Seat = Exclude<Speaker, 'system'>;
export const SEATS: readonly Seat[] = ['vesta', 'rook', 'atlas', 'cantor'];

export interface CrewMember {
  /** As the file writes it: "Mara". The screen shows it in capitals. */
  name: string;
  /** The line under the name. Empty: the seat's own. */
  role: string;
  /** Who this is in the game and how they talk. Given to the language model in place of the seat's own character. */
  persona: string;
  /** Delivery cues that suit the voice. Empty: the seat's own. */
  cues: string[];
  /** Tone samples for the model. */
  samples: string[];
  /** May say "don't". The original cast never does. */
  contractions: boolean;
  /** Lines of their own for moments that never wait for a model, by situation (src/content/barks/situations.ts). */
  lines: Record<string, string[]>;
}

export type Crew = Partial<Record<Seat, CrewMember>>;

/** A voice of the voice server. `engine` only matters to a voice bridge with two engines. */
export interface CrewVoice { voice: string; engine: 'expressive' | 'plain' }

export interface SeatedCrew {
  crew: Crew;
  voices: Partial<Record<Seat, CrewVoice>>;
  /** What was left out, and why: one sentence each, for the log. */
  problems: string[];
}

export const CREW_LIMITS = { name: 24, role: 60, persona: 1500, cue: 30, cues: 6, sample: 200, samples: 4, line: 200, lines: 8, situations: 60, voice: 80 } as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Characters that print nothing: out of everything that reaches a prompt or the screen. */
const tidy = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim() : '');
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} .'-]*$/u;
const SITUATION = /^[A-Za-z][A-Za-z.]{0,39}$/;

function texts(v: unknown, most: number, longest: number): string[] {
  return (Array.isArray(v) ? v : []).map(tidy).filter((t) => t !== '' && t.length <= longest).slice(0, most);
}

/** One member as the game uses it, or the reason it cannot be used. */
export function readMember(raw: unknown): CrewMember | string {
  if (!isRecord(raw)) return 'is not an object';
  const name = tidy(raw.name);
  if (!name || name.length > CREW_LIMITS.name || !NAME.test(name)) return `needs a "name" of letters, at most ${CREW_LIMITS.name} long`;
  const persona = tidy(raw.persona);
  if (persona.length < 20 || persona.length > CREW_LIMITS.persona) return `needs a "persona" of 20 to ${CREW_LIMITS.persona} letters`;
  const lines: Record<string, string[]> = {};
  if (isRecord(raw.lines)) {
    for (const [situation, pool] of Object.entries(raw.lines).slice(0, CREW_LIMITS.situations)) {
      const said = texts(pool, CREW_LIMITS.lines, CREW_LIMITS.line);
      if (SITUATION.test(situation) && said.length) lines[situation] = said;
    }
  }
  return {
    name, persona, lines,
    role: tidy(raw.role).slice(0, CREW_LIMITS.role),
    cues: texts(raw.cues, CREW_LIMITS.cues, CREW_LIMITS.cue).map((c) => c.toLowerCase()).filter((c) => /^[a-z]+(?: [a-z]+){0,2}$/.test(c)),
    samples: texts(raw.samples, CREW_LIMITS.samples, CREW_LIMITS.sample),
    contractions: raw.contractions === true,
  };
}

function readVoice(raw: unknown): CrewVoice | null {
  const voice = tidy(isRecord(raw) ? raw.voice : raw);
  if (!voice || voice.length > CREW_LIMITS.voice || isKeyShaped(voice)) return null;
  return { voice, engine: isRecord(raw) && raw.engine === 'plain' ? 'plain' : 'expressive' };
}

/**
 * The file: `{ "seats": { "vesta": "mara", ... }, "members": { "mara": { "name", "persona", "voice", ... } } }`.
 * A seat that is not named, or that names nobody usable, keeps the original character.
 */
export function seatCrew(file: unknown): SeatedCrew {
  const out: SeatedCrew = { crew: {}, voices: {}, problems: [] };
  if (!isRecord(file) || !isRecord(file.seats) || !isRecord(file.members)) {
    if (file !== undefined && file !== null) out.problems.push('The crew file needs "seats" and "members".');
    return out;
  }
  const taken = new Map<string, Seat>();
  for (const seat of SEATS) {
    const key = file.seats[seat];
    if (key === undefined || key === null || key === '') continue;
    if (typeof key !== 'string' || !Object.hasOwn(file.members, key)) {
      out.problems.push(`The seat "${seat}" names someone who is not among the members.`);
      continue;
    }
    if (taken.has(key)) {
      out.problems.push(`The member "${tidy(key).slice(0, 40)}" already has the seat "${taken.get(key)}"; "${seat}" keeps its own character.`);
      continue;
    }
    const raw = file.members[key];
    const member = readMember(raw);
    if (typeof member === 'string') {
      out.problems.push(`The member "${tidy(key).slice(0, 40)}" ${member}.`);
      continue;
    }
    taken.set(key, seat);
    out.crew[seat] = member;
    const voice = isRecord(raw) && raw.voice !== undefined ? readVoice(raw.voice) : null;
    if (voice) out.voices[seat] = voice;
    else if (isRecord(raw) && raw.voice !== undefined) out.problems.push(`The voice of "${member.name}" cannot be used; the seat's own voice speaks.`);
  }
  return out;
}

/** What the server sent, checked again: it came over the network. */
export function readCrew(value: unknown): Crew {
  const crew: Crew = {};
  if (!isRecord(value)) return crew;
  for (const seat of SEATS) {
    const member = readMember(value[seat]);
    if (typeof member !== 'string') crew[seat] = member;
  }
  return crew;
}

// ------------------------------------------------------------------------------------------------ the crew at hand

let seated: Crew = {};
let playing = false;

/** The crew this player has, whether or not it speaks in the battle at hand. */
export function setCrew(crew: Crew | null): void {
  seated = crew ?? {};
}

/** Whether the crew speaks now. The published campaign keeps its own cast: its lines are written and recorded for them. */
export function crewPlays(on: boolean): void {
  playing = on;
}

export const crewIsPlaying = (): boolean => playing && SEATS.some((s) => seated[s]);

/** The member who speaks for this character now, if any. */
export function crewMember(who: string): CrewMember | undefined {
  return playing && Object.hasOwn(seated, who) ? seated[who as Seat] : undefined;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The Warden's words with the members' names turned into those of their seats ("Mara, sell it" reads "vesta, sell it"), for
 * the readers that know the original cast. Only the two who answer the radio.
 */
export function toSeatNames(text: string): string {
  let out = text;
  for (const seat of ['vesta', 'rook'] as const) {
    const m = crewMember(seat);
    if (m) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(m.name)}(?![\\p{L}\\p{N}])`, 'giu'), seat);
  }
  return out;
}
