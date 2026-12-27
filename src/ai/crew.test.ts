/** A crew of the player's own in the prompts: their names and characters while they play, the cast otherwise. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BARKS, BarkPicker, ownLines } from '../content/barks';
import type { AiClient, ChatRequest, ChatResult } from '../core/ai';
import { crewPlays, seatCrew, setCrew } from '../core/crew';
import { Advisor } from './advisor';
import { extractJson } from './client';
import { CONTEXTS, makeDigest } from './fixtures';
import { PERSONAS, SPEECH_RULES, persona, personaPrompt, speechRules } from './personas';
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
    expect(persona('vesta').bible).toMatch(/^Mara is the tactical lead of the Hearth .* Steady and quick/);
    expect(persona('rook')).toMatchObject({ name: 'Tobias', role: PERSONAS.rook.role, cues: ['flat'], samples: [] });
    expect(persona('atlas')).toBe(PERSONAS.atlas);
    expect(persona('system')).toBe(PERSONAS.system);
    const prompt = personaPrompt('vesta', 'rook');
    expect(prompt).toContain('Mara: Mara is the tactical lead');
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
    expect(system(client)).toContain('Mara: Mara is the tactical lead');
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

  it('is the cast\'s when the crew does not play', () => {
    setCrew(withLines);
    crewPlays(false);
    expect(ownLines('coreLost', 'vesta')).toBeNull();
    expect(BARKS.coreLost.vesta!.map((l) => l.text)).toContain(new BarkPicker().pick('coreLost', 'vesta', rng)!.text);
  });
});
