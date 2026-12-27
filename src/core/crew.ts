/**
 * A crew of the player's own in the four seats: other names, characters, lines and voices. A seat keeps its job, so the
 * member in VESTA's seat still gives the intel and takes the orders. docs/CREW.md is the player's guide.
 *
 * The file (config/crew.local.json) is read by the server (server/crew.ts). The browser is sent the seated crew without
 * the voices, puts it down here with setCrew(), and the app says with crewPlays() whether the battle at hand is theirs.
 */
import { isKeyShaped } from './keys';
import type { CrewMode, Speaker } from './types';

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
  /**
   * What binds the crew, told to every member: who they are to each other, and that this is a game they play together. The
   * file has it once (`bond`); every seated member carries it.
   */
  bond: string;
  /** A line on each of the others, by their name: how this member talks to them, what the teasing is about. */
  others: Record<string, string>;
  /**
   * Decibels up or down for this member's voice, by the player's ear: 0 is the level every voice is brought to. A voice that
   * is turned up also pushes the battle a little further down while it speaks (src/audio/voicefx.ts).
   */
  volume: number;
}

export type Crew = Partial<Record<Seat, CrewMember>>;

/** A voice of the voice server. `engine` only matters to a voice bridge with two engines. */
export interface CrewVoice { voice: string; engine: 'expressive' | 'plain' }

export interface SeatedCrew {
  crew: Crew;
  voices: Partial<Record<Seat, CrewVoice>>;
  /**
   * Where each member's note of a battle is sent afterwards, when the file switches that on (`"notes": { "send": true,
   * "url": "..." }`). Missing: the notes stay in the game's own store. Never sent to the browser.
   */
  notes?: { url: string };
  /**
   * Where a member's own playbook for this game is read before a battle, when the file switches that on (`"playbook":
   * { "read": true, "url": "...", "where": "..." }`): something she keeps at home, in her own words (src/ai/lessons.ts).
   * `where` is what her note of a battle tells her about the place to keep it. Never sent to the browser.
   */
  playbook?: { url: string; where: string };
  /** What was left out, and why: one sentence each, for the log. */
  problems: string[];
}

export const CREW_LIMITS = { name: 24, role: 60, persona: 1500, cue: 30, cues: 6, sample: 200, samples: 4, line: 200, lines: 8, situations: 60, voice: 80, bond: 800, other: 240, others: 6, volume: 6, where: 200 } as const;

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
  const others: Record<string, string> = {};
  if (isRecord(raw.others)) {
    for (const [who, line] of Object.entries(raw.others).slice(0, CREW_LIMITS.others)) {
      const said = tidy(line);
      if (tidy(who) && tidy(who).length <= 40 && said && said.length <= CREW_LIMITS.other) others[tidy(who)] = said;
    }
  }
  const volume = typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.max(-CREW_LIMITS.volume, Math.min(CREW_LIMITS.volume, Math.round(raw.volume * 10) / 10)) : 0;
  return {
    name, persona, lines, others, volume,
    bond: tidy(raw.bond).slice(0, CREW_LIMITS.bond),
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
  if (isRecord(file.notes) && file.notes.send === true) {
    const url = tidy(file.notes.url);
    if (/^https?:\/\/[^\s/]+\/\S*$/i.test(url) && url.length <= 300 && !isKeyShaped(url)) out.notes = { url };
    else out.problems.push('The notes are switched on, but "url" is not a web address; none will be sent.');
  }
  if (isRecord(file.playbook) && file.playbook.read === true) {
    const url = tidy(file.playbook.url);
    const where = tidy(file.playbook.where).replace(/[[\]{}<>]/g, '').slice(0, CREW_LIMITS.where);
    if (/^https?:\/\/[^\s/]+\/\S*$/i.test(url) && url.length <= 300 && !isKeyShaped(url)) out.playbook = { url, where };
    else out.problems.push('The playbooks are switched on, but "url" is not a web address; none will be read.');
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
    member.bond = tidy(file.bond).slice(0, CREW_LIMITS.bond);
    out.crew[seat] = member;
    const voice = isRecord(raw) && raw.voice !== undefined ? readVoice(raw.voice) : null;
    if (voice) out.voices[seat] = voice;
    else if (isRecord(raw) && raw.voice !== undefined) out.problems.push(`The voice of "${member.name}" cannot be used; the seat's own voice speaks.`);
  }
  // The file speaks of the others by their keys; the game knows them by their names, and only those who have a seat.
  const nameOf = new Map([...taken].map(([key, seat]) => [key, out.crew[seat]!.name]));
  for (const seat of SEATS) {
    const member = out.crew[seat];
    if (member) member.others = Object.fromEntries(Object.entries(member.others).flatMap(([key, line]) => (nameOf.has(key) && nameOf.get(key) !== member.name ? [[nameOf.get(key)!, line]] : [])));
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

/** There is a crew of the player's own, whether or not it is speaking now. */
export const hasCrew = (): boolean => SEATS.some((s) => seated[s]);

/** The names of the crew, lead first, for a line that says who is with the player. */
export const crewNames = (): string[] => SEATS.flatMap((s) => (seated[s] ? [seated[s].name] : []));

/**
 * Who speaks and who plays in a battle, by the player's setting. The campaign keeps its cast and is played by the player.
 * `flag`: `?crew=play` in the address, which lets whoever holds the seats play, the original cast too.
 */
export function battleCrew(mode: CrewMode, o: { campaign: boolean; flag?: boolean }): { speaks: boolean; plays: boolean } {
  if (o.campaign) return { speaks: false, plays: false };
  return { speaks: mode !== 'cast', plays: o.flag === true || (mode === 'watch' && hasCrew()) };
}

/** The member who speaks for this character now, if any. */
export function crewMember(who: string): CrewMember | undefined {
  return playing && Object.hasOwn(seated, who) ? seated[who as Seat] : undefined;
}

// ------------------------------------------------------------------------------------------------ what a member brings to the table

let learned: Partial<Record<Seat, string[]>> = {};

/**
 * What the members told themselves after earlier battles (src/ai/lessons.ts), by the seat each holds now: set before a battle,
 * and given to the language model after the member's persona. Null: nobody has learned anything, or the cast plays.
 */
export function setLearned(by: Partial<Record<Seat, string[]>> | null): void {
  learned = by ?? {};
}

/** The lessons of the member in this seat, newest first; none without a member there. */
export const learnedBy = (seat: Seat): string[] => (crewMember(seat) ? learned[seat] ?? [] : []);

let playbooks: Partial<Record<Seat, string>> = {};

/**
 * What the members keep at home for this game, in their own words, by the seat each holds now: read before a battle where the
 * crew file switches that on, kept for that battle only, and given to the language model after the lessons. Null: none.
 */
export function setPlaybooks(by: Partial<Record<Seat, string>> | null): void {
  playbooks = by ?? {};
}

/** The playbook of the member in this seat; '' without one. */
export const playbookOf = (seat: Seat): string => (crewMember(seat) ? playbooks[seat] ?? '' : '');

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
