/** A crew of the player's own: what the file may say, who gets which seat, and when it speaks. */
import { afterEach, describe, expect, it } from 'vitest';
import { sanitizeSettings } from '../game/app/persist';
import { crewNote } from '../ui/lib/crew';
import { CREW_LIMITS, battleCrew, crewIsPlaying, crewMember, crewNames, crewPlays, hasCrew, readCrew, readMember, seatCrew, setCrew, toSeatNames } from './crew';

const mara = { name: 'Mara', persona: 'Steady and quick, a little wry. She calls the player Warden.', voice: { voice: 'af_one', engine: 'plain' } };
const tobias = { name: 'Tobias', persona: 'Blunt, practical, fond of machines and suspicious of waste.', voice: 'am_two', contractions: true };
const file = { seats: { vesta: 'mara', rook: 'tobias' }, members: { mara, tobias } };

afterEach(() => {
  setCrew(null);
  crewPlays(false);
});

describe('the crew file', () => {
  it('seats the members that are named and leaves the other seats alone', () => {
    const { crew, voices, problems } = seatCrew(file);
    expect(problems).toEqual([]);
    expect(Object.keys(crew)).toEqual(['vesta', 'rook']);
    expect(crew.vesta).toEqual({ name: 'Mara', role: '', persona: mara.persona, cues: [], samples: [], contractions: false, lines: {}, bond: '', others: {}, volume: 0 });
    expect(crew.rook?.contractions).toBe(true);
    expect(voices).toEqual({ vesta: { voice: 'af_one', engine: 'plain' }, rook: { voice: 'am_two', engine: 'expressive' } });
  });

  it('moves a member to another seat by changing the seats alone', () => {
    const swapped = seatCrew({ ...file, seats: { vesta: 'tobias', rook: 'mara' } });
    expect(swapped.crew.vesta?.name).toBe('Tobias');
    expect(swapped.voices.rook?.voice).toBe('af_one');
  });

  it('says what it left out, and why', () => {
    expect(seatCrew({ members: {} }).problems).toEqual(['The crew file needs "seats" and "members".']);
    expect(seatCrew(undefined)).toEqual({ crew: {}, voices: {}, problems: [] });
    const odd = seatCrew({
      seats: { vesta: 'nobody', rook: 'mara', atlas: 'mara', cantor: 'short' },
      members: { mara, short: { name: 'Ilse', persona: 'Too short.' } },
    });
    expect(Object.keys(odd.crew)).toEqual(['rook']);
    expect(odd.problems).toEqual([
      'The seat "vesta" names someone who is not among the members.',
      'The member "mara" already has the seat "rook"; "atlas" keeps its own character.',
      `The member "short" needs a "persona" of 20 to ${CREW_LIMITS.persona} letters.`,
    ]);
  });

  it('keeps out what does not belong in a prompt, on the screen or in a request', () => {
    expect(readMember({ ...mara, name: 'Ma\u0007ra\u202e' })).toMatchObject({ name: 'Ma ra' });
    expect(readMember({ ...mara, name: '<b>Mara</b>' })).toMatch(/needs a "name"/);
    expect(readMember({ ...mara, name: 'M'.repeat(CREW_LIMITS.name + 1) })).toMatch(/needs a "name"/);
    expect([2.5, -9, 9, 'x', undefined].map((volume) => (readMember({ ...mara, volume }) as { volume: number }).volume)).toEqual([2.5, -CREW_LIMITS.volume, CREW_LIMITS.volume, 0, 0]);
    const m = readMember({ ...mara, cues: ['Warm', 'very long cue indeed', 'x1'], samples: ['One.', 7, 'x'.repeat(300)], lines: { coreLost: ['Gone.', ''], 'bad key!': ['x'], victory: 'no list' } });
    expect(m).toMatchObject({ cues: ['warm'], samples: ['One.'], lines: { coreLost: ['Gone.'] } });
    // What looks like a key is no voice. Made up, and written in parts so that secret scanners do not take it for a real one.
    const keyLike = ['sk', 'test', '0123456789abcdefWXYZ0123'].join('-');
    const seated = seatCrew({ seats: { vesta: 'mara' }, members: { mara: { ...mara, voice: keyLike } } });
    expect(seated.voices).toEqual({});
    expect(seated.problems).toEqual(['The voice of "Mara" cannot be used; the seat\'s own voice speaks.']);
  });

  it('reads again what the server sent', () => {
    const { crew } = seatCrew(file);
    expect(readCrew(JSON.parse(JSON.stringify(crew)))).toEqual(crew);
    expect(readCrew({ vesta: { name: 'Mara' }, system: mara, other: mara })).toEqual({});
    expect(readCrew('no')).toEqual({});
  });
});

describe('the crew at hand', () => {
  it('speaks only while it plays', () => {
    setCrew(seatCrew(file).crew);
    expect(crewMember('vesta')).toBeUndefined();
    expect(crewIsPlaying()).toBe(false);
    crewPlays(true);
    expect(crewMember('vesta')?.name).toBe('Mara');
    expect(crewMember('atlas')).toBeUndefined();
    expect(crewMember('system')).toBeUndefined();
    expect(crewMember('toString')).toBeUndefined();
    expect(crewIsPlaying()).toBe(true);
    setCrew(null);
    expect(crewIsPlaying()).toBe(false);
  });

  it('reads a member called by name as the seat', () => {
    setCrew(seatCrew(file).crew);
    expect(toSeatNames('Mara, sell the Lance')).toBe('Mara, sell the Lance');
    crewPlays(true);
    expect(toSeatNames('Mara, sell the Lance')).toBe('vesta, sell the Lance');
    expect(toSeatNames('what does TOBIAS think, mara?')).toBe('what does rook think, vesta?');
    expect(toSeatNames('Tamara built a Sentry')).toBe('Tamara built a Sentry');
  });
});

describe('who holds the seats, by the player\'s setting', () => {
  it('gives the campaign its cast and its player, whatever is set', () => {
    setCrew(seatCrew(file).crew);
    for (const mode of ['cast', 'crew', 'watch'] as const) expect(battleCrew(mode, { campaign: true, flag: true })).toEqual({ speaks: false, plays: false });
  });

  it('seats the crew and lets it play as the setting says', () => {
    setCrew(seatCrew(file).crew);
    expect(hasCrew()).toBe(true);
    expect(crewNames()).toEqual(['Mara', 'Tobias']);
    expect(battleCrew('cast', { campaign: false })).toEqual({ speaks: false, plays: false });
    expect(battleCrew('crew', { campaign: false })).toEqual({ speaks: true, plays: false });
    expect(battleCrew('watch', { campaign: false })).toEqual({ speaks: true, plays: true });
    // The address flag lets whoever holds the seats play, the cast too.
    expect(battleCrew('cast', { campaign: false, flag: true })).toEqual({ speaks: false, plays: true });
  });

  it('never has a battle play itself for a setting that was left behind when the crew file went', () => {
    expect(hasCrew()).toBe(false);
    expect(battleCrew('watch', { campaign: false }).plays).toBe(false);
  });

  it('says at the launch what the battle will be, and nothing where there is no crew', () => {
    expect(crewNote('watch')).toBeNull();
    setCrew(seatCrew(file).crew);
    expect(crewNote('cast')).toBe('The original cast holds the seats.');
    expect(crewNote('crew')).toBe('Mara and Tobias are with you.');
    expect(crewNote('watch')).toBe('Mara and Tobias play this battle. You watch.');
  });

  it('is kept like any other setting, and an unknown value is the default', () => {
    expect(sanitizeSettings({ crewMode: 'watch' }).crewMode).toBe('watch');
    expect(sanitizeSettings({ crewMode: 'everyone' }).crewMode).toBe('crew');
    expect(sanitizeSettings({}).crewMode).toBe('crew');
  });
});
