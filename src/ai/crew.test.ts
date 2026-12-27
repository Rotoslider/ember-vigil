/** A crew of the player's own in the prompts: their names and characters while they play, the cast otherwise. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEEPEST_DUCK, crewLevel } from '../audio/voicefx';
import { BARKS, BarkPicker, LineBag, ownLines } from '../content/barks';
import type { AiClient, ChatRequest, ChatResult } from '../core/ai';
import { crewPlays, readCrew, seatCrew, setCrew } from '../core/crew';
import { Advisor } from './advisor';
import { writeExpansion } from './atlas';
import { LlmDirector } from './chorus';
import { extractJson } from './client';
import { CONTEXTS, makeDigest } from './fixtures';
import { CANTOR_BARKS } from '../content/barks/cantor';
import { TAUNTS } from '../director/taunts';
import { PERSONAS, SPEECH_RULES, persona, personaPrompt, sidesWithWarden, speechRules } from './personas';
import { toLine } from './text';

const crew = seatCrew({
  seats: { vesta: 'mara', rook: 'tobias' },
  members: {
    mara: { name: 'Mara', role: 'Tactical lead', persona: 'Steady and quick, a little wry. She calls the player Warden.', contractions: true, samples: ["North gate's thin."] },
    tobias: { name: 'Tobias', persona: 'Blunt, practical, fond of machines and suspicious of waste.', cues: ['flat'] },
  },
}).crew;

function fakeClient(answer: string): AiClient & { calls: ChatRequest[] } {
  const calls: ChatRequest[] = [];
  return {
    calls,
    status: async () => ({ server: true, llm: true, tts: false, stt: false }),
    async chat(req): Promise<ChatResult | null> {
      calls.push(req);
      const json = req.json ? extractJson(answer) : undefined;
      return { text: answer, ms: 1, ...(json ? { json } : {}) };
    },
    tts: async () => null, stt: async () => null,
    store: { get: async () => null, set: async () => false, list: async () => [], remove: async () => false },
  };
}
const system = (c: { calls: ChatRequest[] }): string => c.calls[c.calls.length - 1].messages[0].content;

beforeEach(() => {
  setCrew(crew);
  crewPlays(true);
});
afterEach(() => {
  setCrew(null);
  crewPlays(false);
});

describe('personas with a crew', () => {
  it('gives the seat to the member and keeps the job', () => {
    expect(persona('vesta')).toMatchObject({ name: 'Mara', role: 'Tactical lead', samples: ["North gate's thin."], cues: PERSONAS.vesta.cues });
    expect(persona('vesta').bible).toMatch(/^Mara is Mara, playing a seat in this game as Mara would, with people Mara knows\. Tonight Mara is the tactical lead of the Hearth .* Steady and quick/);
    expect(persona('rook')).toMatchObject({ name: 'Tobias', role: PERSONAS.rook.role, cues: ['flat'], samples: [] });
    expect(persona('atlas')).toBe(PERSONAS.atlas);
    expect(persona('system')).toBe(PERSONAS.system);
    const prompt = personaPrompt('vesta', 'rook');
    expect(prompt).toContain('Mara: Mara is Mara, playing a seat in this game');
    expect(prompt).toContain('Tonight Mara is the tactical lead');
    expect(prompt).not.toMatch(/VESTA|ROOK/);
    expect(prompt.split('\n\n')[1]).not.toContain('Tone samples');
  });

  it('lets a member talk in contractions and holds the others to the house rule', () => {
    expect(speechRules('vesta')).toContain('Contractions are fine.');
    expect(speechRules('rook')).toBe(SPEECH_RULES);
    expect(speechRules('vesta', 'rook')).toContain('Contractions are fine.');
  });

  it('is the cast again when the crew does not play', () => {
    crewPlays(false);
    expect(persona('vesta')).toBe(PERSONAS.vesta);
    expect(personaPrompt('vesta')).toContain('VESTA: VESTA is the tactical AI');
    expect(speechRules('vesta')).toBe(SPEECH_RULES);
  });

  it('takes the member\'s own name off the front of a line', () => {
    expect(toLine('Mara: [warm] Clear.', 'vesta', 20)).toEqual({ speaker: 'vesta', text: 'Clear.', cue: 'warm' });
    expect(toLine('[warm] Mara: Clear.', 'vesta', 20)).toEqual({ speaker: 'vesta', text: 'Clear.', cue: 'warm' });
    expect(toLine('Mara would say it is clear.', 'vesta', 20)?.text).toBe('Mara would say it is clear.');
  });
});

describe('the adviser with a crew', () => {
  const setup = (client: AiClient): Advisor => new Advisor(client, { onLine: () => undefined, now: () => 100, rng: { next: () => 0.1 } });

  it('asks the model as the members, by their names', async () => {
    const client = fakeClient('{"speaker":"rook","cue":"flat","text":"The Lance has earned it.","commands":[]}');
    const reply = await setup(client).ask('Tobias, is the Lance worth its flux?', makeDigest());
    expect(reply).toMatchObject({ speaker: 'rook', text: 'The Lance has earned it.' });
    const prompt = system(client);
    expect(prompt).toContain('Decide who answers: Mara for tactics');
    expect(prompt).toContain('Tobias for tower choice');
    expect(prompt).toContain('"vesta" is the seat of Mara, "rook" the seat of Tobias.');
    expect(prompt).toContain('Contractions are fine.');
    expect(prompt).not.toMatch(/VESTA|ROOK/);
    // The model hears the Warden's own words.
    expect(client.calls[0].messages.at(-1)!.content).toBe('WARDEN: Tobias, is the Lance worth its flux?');
  });

  it('reads an order to a member by name without the model', async () => {
    const client = fakeClient('{}');
    const reply = await setup(client).ask('Mara, pause', makeDigest());
    expect(reply.commands).toEqual([{ cmd: 'pause' }]);
    expect(client.calls).toHaveLength(0);
  });

  it('writes the intel as the member in the lead seat', async () => {
    const client = fakeClient("[warm] Wisps first, Warden. Have something that looks up.");
    const ctx = CONTEXTS.adaptive();
    const line = await setup(client).intel(ctx, ctx.scripted!, 1);
    expect(line).toMatchObject({ speaker: 'vesta', cue: 'warm' });
    expect(system(client)).toContain('Tonight Mara is the tactical lead');
    expect(system(client)).not.toContain('VESTA');
  });

  it('asks as the cast when no crew plays', async () => {
    crewPlays(false);
    const client = fakeClient('{"speaker":"vesta","text":"Nine cores at the Hearth.","commands":[]}');
    await setup(client).ask('how are we doing out there, all told?', makeDigest());
    expect(system(client)).toContain('Decide who answers: VESTA for tactics');
    expect(system(client)).not.toContain('is the seat of');
    expect(system(client)).toContain(SPEECH_RULES);
  });
});

describe('prepared lines with a crew', () => {
  const rng = { next: () => 0 };
  const withLines = seatCrew({
    seats: { vesta: 'mara', rook: 'tobias' },
    members: {
      mara: { name: 'Mara', persona: 'Steady and quick, a little wry. She calls the player Warden.', lines: { coreLost: ["[grave] That one's gone.", 'We keep the rest.'], victory: ['Still lit.'] } },
      tobias: { name: 'Tobias', persona: 'Blunt, practical, fond of machines and suspicious of waste.' },
    },
  }).crew;

  it('says the member\'s own line where there is one, with its cue, and the seat\'s line elsewhere', () => {
    setCrew(withLines);
    const picker = new BarkPicker();
    expect(picker.pick('coreLost', 'vesta', rng)).toEqual({ speaker: 'vesta', text: "That one's gone.", cue: 'grave' });
    expect(picker.pick('coreLost', 'vesta', rng)).toEqual({ speaker: 'vesta', text: 'We keep the rest.' }); // not the same twice
    expect(BARKS.coreLost.rook!.map((l) => l.text)).toContain(picker.pick('coreLost', 'rook', rng)!.text);
    expect(BARKS.lastCore.vesta!.map((l) => l.text)).toContain(picker.pick('lastCore', 'vesta', rng)!.text);
    // Whoever may speak: the one who brought a line does.
    expect(picker.pick('victory', null, { next: () => 0.99 })).toEqual({ speaker: 'vesta', text: 'Still lit.' });
    expect(picker.pick('victory', null, rng, ['vesta'])!.speaker).not.toBe('vesta');
  });

  it('says none of a member\'s own lines again before the others of that moment have been said, through the whole battle', () => {
    setCrew(seatCrew({
      seats: { vesta: 'mara' },
      members: { mara: { name: 'Mara', persona: 'Steady and quick, a little wry. She calls the player Warden.', lines: { coreTaken: ['One.', 'Two.', 'Three.'], coreLost: ['Gone.', 'We keep the rest.'], lastCore: ['Three.', 'Last one.'] } } },
    }).crew);
    // Any dice: a moment that comes thirty times in a lost battle, with other moments between.
    for (let seed = 1; seed <= 25; seed++) {
      let x = seed * 7919;
      const dice = { next: () => (x = (x * 48271) % 2147483647) / 2147483647 };
      const picker = new BarkPicker();
      const three: string[] = [];
      const two: string[] = [];
      for (let i = 0; i < 30; i++) {
        three.push(picker.pick('coreTaken', 'vesta', dice)!.text);
        if (i % 2) two.push(picker.pick('coreLost', 'vesta', dice)!.text);
      }
      // Of three lines, any three in a row are the three: none comes back before both others were said.
      for (let i = 0; i + 3 <= three.length; i++) expect(new Set(three.slice(i, i + 3)).size, `seed ${seed} at ${i}: ${three.slice(i, i + 3).join(' ')}`).toBe(3);
      // Of two, they take turns.
      for (let i = 1; i < two.length; i++) expect(two[i], `seed ${seed}`).not.toBe(two[i - 1]);
    }
    // Two moments in quick succession do not say the same words: "Three." was just said for one, so the other says its second line.
    const picker = new BarkPicker();
    expect(picker.pick('coreTaken', 'vesta', { next: () => 0.99 })!.text).toBe('Three.');
    expect(picker.pick('lastCore', 'vesta', rng)!.text).toBe('Last one.');
    // A single line is all there is to say.
    const bag = new LineBag();
    expect([0, 1, 2].map(() => bag.next('k', ['Only this.'], rng))).toEqual([0, 0, 0]);
    expect(bag.next('none', [], rng)).toBe(-1);
    // The enemy's seat takes its own taunts the same way: eight lines, and any eight in a row are the eight.
    const taunts = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    let y = 99;
    const dice = { next: () => (y = (y * 48271) % 2147483647) / 2147483647 };
    const said = Array.from({ length: 40 }, () => taunts[bag.next('taunt', taunts, dice, 'cantor')]);
    for (let i = 0; i + 8 <= said.length; i++) expect(new Set(said.slice(i, i + 8)).size).toBe(8);
  });

  it('is the cast\'s when the crew does not play', () => {
    setCrew(withLines);
    crewPlays(false);
    expect(ownLines('coreLost', 'vesta')).toBeNull();
    expect(BARKS.coreLost.vesta!.map((l) => l.text)).toContain(new BarkPicker().pick('coreLost', 'vesta', rng)!.text);
  });
});

describe('live comms with a crew', () => {
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  const members = (lines: Record<string, string[]> = {}) => seatCrew({
    seats: { vesta: 'mara', rook: 'tobias' },
    members: {
      mara: { name: 'Mara', persona: 'Steady and quick, a little wry. She calls the player Warden.', lines },
      tobias: { name: 'Tobias', persona: 'Blunt, practical, fond of machines and suspicious of waste.', lines },
    },
  }).crew;
  const setup = (client: AiClient) => {
    const said: { text: string; source: string }[] = [];
    const clock = { t: 100 };
    const a = new Advisor(client, { onLine: (line, meta) => said.push({ text: line.text, source: meta.source }), now: () => clock.t, rng: { next: () => 0.1 } });
    return { a, said, clock };
  };

  it('asks the model as the member for a moment that has only prepared lines of the cast', async () => {
    setCrew(members());
    const client = fakeClient('[warm] Two gates and nothing on them yet. Shall we?');
    const { a, said } = setup(client);
    a.notify('missionStart', makeDigest());
    await tick();
    expect(said).toEqual([{ text: 'Two gates and nothing on them yet. Shall we?', source: 'llm' }]);
    expect(client.calls[0].messages[1].content).toContain('SITUATION: The battle is about to begin');
    // The cast has its line at once, and no model is asked.
    crewPlays(false);
    const cast = fakeClient('[warm] Not asked.');
    const second = setup(cast);
    second.a.notify('missionStart', makeDigest());
    await tick();
    expect(second.said.map((l) => l.source)).toEqual(['bark']);
    expect(cast.calls).toHaveLength(0);
  });

  it('never waits for a model at a grave moment, and says the member\'s own line there', async () => {
    setCrew(members({ coreLost: ['We lost one.'] }));
    const client = fakeClient('[grave] Too slow.');
    const { a, said } = setup(client);
    a.update(makeDigest());
    a.update(makeDigest({ timeSec: 301, cores: { total: 10, home: 8, loose: 0, carried: 0, lost: 2 } }));
    await tick();
    expect(said).toEqual([{ text: 'We lost one.', source: 'bark' }]);
    expect(client.calls).toHaveLength(0);
  });

  it('says the member\'s own line also for a moment that the game words itself', async () => {
    setCrew(members({ weakLane: ['East road again. I keep saying.'] }));
    const { a, said } = setup(fakeClient('[warm] Not asked the first time.'));
    a.notify('weakLane', makeDigest());
    await tick();
    expect(said).toEqual([{ text: 'East road again. I keep saying.', source: 'bark' }]);
  });

  it('takes turns between the member\'s own line and the model where there is time for both', async () => {
    setCrew(members({ waveClearFlawless: ['Clean. Nothing left the Hearth.'] }));
    const client = fakeClient('[warm] The Lance by the gate did that.');
    const { a, said, clock } = setup(client);
    const wave = (inProgress: boolean, index: number, timeSec: number) => makeDigest({ timeSec, wave: { index, total: 12, inProgress, countdown: inProgress ? 0 : 18, enemiesAlive: inProgress ? 5 : 0 } });
    let now = 300;
    for (let i = 0; i < 2; i++) {
      a.update(wave(true, 6 + i, (now += 1)));
      a.update(wave(true, 6 + i, (now += 1)));
      await tick();
      clock.t += 200;
      a.update(wave(false, 6 + i, (now += 1)));
      await tick();
      clock.t += 200;
    }
    const cleared = said.filter((l) => l.text.startsWith('Clean.') || l.text.startsWith('The Lance'));
    expect(cleared.slice(0, 2)).toEqual([{ text: 'Clean. Nothing left the Hearth.', source: 'bark' }, { text: 'The Lance by the gate did that.', source: 'llm' }]);
    expect(cleared.every((l, i) => l.source === (i % 2 ? 'llm' : 'bark'))).toBe(true);
  });
});

describe('the other side with a crew', () => {
  it('plans and taunts as the member in the Cantor\'s seat, whole waves and bent ones', async () => {
    setCrew(seatCrew({ seats: { cantor: 'ilse' }, members: { ilse: { name: 'Ilse', persona: 'Plays the attack, and plays to win. Courteous, patient and amused.', contractions: true } } }).crew);
    for (const ctx of [CONTEXTS.sentries(), CONTEXTS.adaptive()]) {
      const client = fakeClient('{}');
      await new LlmDirector(client).plan(ctx);
      const prompt = system(client);
      expect(prompt).toContain('Tonight Ilse is the enemy, in earnest: the voice of the Chorus');
      expect(prompt).toContain('Never one of the defenders');
      expect(prompt).toContain('"taunt": "what Ilse says to the Warden"');
      expect(prompt).toContain('Contractions are fine.');
      expect(prompt).not.toContain('THE CANTOR');
    }
    crewPlays(false);
    const client = fakeClient('{}');
    await new LlmDirector(client).plan(CONTEXTS.sentries());
    expect(system(client)).toContain('THE CANTOR: THE CANTOR speaks for the Chorus');
    expect(system(client)).toContain('"taunt": "what the Cantor says to the Warden"');
  });
});

describe('an expansion with a crew', () => {
  const four = seatCrew({
    seats: { vesta: 'mara', rook: 'tobias', atlas: 'wren', cantor: 'ilse' },
    members: {
      mara: { name: 'Mara', persona: 'Steady and quick, a little wry. She calls the player Warden.', contractions: true },
      tobias: { name: 'Tobias', persona: 'Blunt, practical, fond of machines and suspicious of waste.' },
      wren: { name: 'Wren', persona: 'Quiet, exact, pleased by small things. She states what she saw.' },
      ilse: { name: 'Ilse', persona: 'Plays the attack, and plays to win. Courteous, patient and amused.' },
    },
  }).crew;

  it('is written for the people who hold the seats, by the one who surveys', async () => {
    setCrew(four);
    const client = fakeClient('{}');
    const log: string[] = [];
    await writeExpansion(client, 'the house on the hill, and the battery bank they come for', { seed: 7, onLog: (l) => log.push(l) });
    const plan = client.calls[0].messages[0].content;
    expect(plan).toContain('You are Wren, the surveyor of the Hearth.');
    expect(plan).toContain("The Warden's crew on this Hearth: Mara (the tactical lead), Tobias (engineering and stores), Wren (survey). Here the Chorus speaks through Ilse");
    expect(plan).toContain('The last boss is the Cantor.'); // the enemy on the field keeps its name
    expect(plan).not.toMatch(/VESTA|ROOK|ATLAS/);
    expect(log[0]).toBe('Wren is looking past the edge of the map.');
    expect(client.calls[0].messages.at(-1)!.content).toContain('the battery bank they come for');
  });

  it('is written for the cast when no crew plays', async () => {
    setCrew(four);
    crewPlays(false);
    const client = fakeClient('{}');
    const log: string[] = [];
    await writeExpansion(client, 'anything', { seed: 7, onLog: (l) => log.push(l) });
    expect(client.calls[0].messages[0].content).toContain('You are ATLAS, the survey AI.');
    expect(client.calls[0].messages[0].content).toContain("The Warden's crew: VESTA (tactics, warm and exact)");
    expect(log[0]).toBe('ATLAS is looking past the edge of the map.');
  });
});

describe('a crew that knows each other', () => {
  const sisters = (): ReturnType<typeof seatCrew> => seatCrew({
    bond: 'Mara, Tobias and Ilse have played together for years. Tonight two defend and one plays the other side.',
    seats: { vesta: 'mara', rook: 'tobias', cantor: 'ilse' },
    members: {
      mara: { name: 'Mara', persona: 'Steady and quick, a little wry. She calls the player Warden.', others: { tobias: 'Teases him for counting every shell.', ilse: 'Never lets her win an argument.', nobody: 'Not here.' } },
      tobias: { name: 'Tobias', persona: 'Blunt, practical, fond of machines and suspicious of waste.' },
      ilse: { name: 'Ilse', persona: 'Plays the attack, and plays to win. Courteous and patient.', others: { mara: 'Likes to make her count.' } },
    },
  });

  it('tells each member who the others are to her, by their names, and only of those at the table', () => {
    const { crew, problems } = sisters();
    expect(problems).toEqual([]);
    expect(crew.vesta!.others).toEqual({ Tobias: 'Teases him for counting every shell.', Ilse: 'Never lets her win an argument.' });
    expect(crew.rook!.others).toEqual({});
    expect(crew.cantor!.bond).toBe(crew.vesta!.bond);
    setCrew(crew);
    const lead = persona('vesta').bible;
    expect(lead).toContain('Mara is Mara, playing a seat in this game as Mara would, with people Mara knows. Mara, Tobias and Ilse have played together for years.');
    expect(lead).toContain('Of the others at the table: Tobias: Teases him for counting every shell. Ilse: Never lets her win an argument.');
    // The one across the table plays the enemy to the full, as one of them.
    expect(persona('cantor').bible).toContain('The enemy is a part played to the full by one of the crew: across the table from the others, teasing, never hateful');
    // A crew without a bond keeps the plain wording, and what reaches the browser is read again as it is.
    expect(readCrew(JSON.parse(JSON.stringify(crew)))).toEqual(crew);
  });

  it('lets one of the three answer the one across the table now and then, and never when something graver waits', async () => {
    setCrew(sisters().crew);
    const client = fakeClient('[amused] Keep counting, Ilse. We are.');
    const said: { text: string; priority: number }[] = [];
    const clock = { t: 1000 };
    const a = new Advisor(client, { onLine: (line, meta) => said.push({ text: line.text, priority: meta.priority }), now: () => clock.t, rng: { next: () => 0.1 } });
    a.update(makeDigest());
    expect(a.retort('You counted your towers. We counted the gaps.')).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(said).toEqual([{ text: 'Keep counting, Ilse. We are.', priority: 1 }]);
    const asked = client.calls[0].messages.map((m) => m.content).join('\n');
    expect(asked).toContain('Ilse, who plays the other side tonight, has just said over the radio: "You counted your towers. We counted the gaps."');
    // Sparingly: not again for a while, however often she speaks.
    clock.t += 30;
    expect(a.retort('We are still counting.')).toBe(false);
    clock.t += 200;
    // Never over a grave moment: a core has just been lost.
    a.update(makeDigest({ timeSec: 301, cores: { total: 10, home: 8, loose: 0, carried: 0, lost: 2 } }));
    expect(a.retort('That one sings with us now.')).toBe(false);
    // And only where a crew member holds the seat opposite: the Cantor is not answered.
    setCrew(seatCrew({ seats: { vesta: 'mara' }, members: { mara: { name: 'Mara', persona: 'Steady and quick, a little wry. She calls the player Warden.' } } }).crew);
    clock.t += 500;
    expect(a.retort('We listened to the last verse twice.')).toBe(false);
  });
});

describe('the enemy\'s seat is the enemy', () => {
  it('tells a line said from the wrong side of the field from one of the Chorus', () => {
    for (const wrong of [
      "The Cantor doesn't send waves. It sends questions. We answered with teeth.", 'We held, Warden. Barely.', 'Our towers did well tonight.',
      'You should build a Lance by the east gate.', 'Put another Sentry there by the Hearth.', "Let's keep the rest of our Embers home.",
    ]) expect(sidesWithWarden(wrong), wrong).toBe(true);
    for (const right of [
      'Your west gate sings to us, Warden.', 'We will take the rest tonight.', 'We can wait. You cannot.', 'You held. We listened to every shot.',
      'Three Sentries, all facing north. Nobody is watching the sky.', 'Our song has room for eight more voices.', 'We would rather not slow down.',
    ]) expect(sidesWithWarden(right), right).toBe(false);
  });

  it('never takes a line that the game ships for the Cantor for one of those', () => {
    const shipped = [...Object.values(CANTOR_BARKS).flat(), ...Object.values(TAUNTS).flat()].map((l) => l.replace(/^\[[a-z]+\]\s+/, ''));
    expect(shipped.length).toBeGreaterThan(60);
    expect(shipped.filter((l) => sidesWithWarden(l))).toEqual([]);
  });

  it('tells the one who writes an expansion that she is no friend of the crew in it', async () => {
    setCrew(seatCrew({
      seats: { atlas: 'wren', cantor: 'ilse' },
      members: { wren: { name: 'Wren', persona: 'Quiet, exact, pleased by small things. She states what she saw.' }, ilse: { name: 'Ilse', persona: 'Plays the attack, and plays to win. Courteous and patient.' } },
    }).crew);
    const client = fakeClient('{}');
    await writeExpansion(client, 'anything', { seed: 7 });
    expect(client.calls[0].messages[0].content).toContain('Ilse is the enemy in this story, in earnest, and not one of the crew');
  });
});

describe('how loud a crew member is', () => {
  const withVolume = (volume: unknown) => seatCrew({ seats: { cantor: 'ilse' }, members: { ilse: { name: 'Ilse', persona: 'Plays the attack, and plays to win. Courteous and patient.', volume } } }).crew;

  it('is the level of every voice unless the crew file turns her up or down, within bounds', () => {
    expect(crewLevel('cantor')).toEqual({ trimDb: 0, duck: 1 });
    setCrew(withVolume(3));
    expect(crewLevel('cantor')).toEqual({ trimDb: 3, duck: 1.25 }); // turned up: the battle steps a little further back as well
    expect(crewLevel('vesta')).toEqual({ trimDb: 0, duck: 1 });
    setCrew(withVolume(-4));
    expect(crewLevel('cantor')).toEqual({ trimDb: -4, duck: 1 }); // turned down: the duck every voice gets
    setCrew(withVolume(40));
    expect(crewLevel('cantor')).toEqual({ trimDb: 6, duck: DEEPEST_DUCK });
    setCrew(withVolume('loud'));
    expect(crewLevel('cantor').trimDb).toBe(0);
    setCrew(withVolume(3));
    crewPlays(false);
    expect(crewLevel('cantor')).toEqual({ trimDb: 0, duck: 1 }); // the cast is not touched
  });
});
