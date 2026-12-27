/** The crew plays: who is asked, in which order, whose orders stand, and what the game will not carry out. */
import { afterEach, describe, expect, it } from 'vitest';
import type { AiClient, ChatRequest, ChatResult } from '../core/ai';
import { crewPlays, seatCrew, setCrew } from '../core/crew';
import { Advisor } from './advisor';
import { extractJson } from './client';
import { Council } from './council';
import { makeDigest } from './fixtures';

type Seat = 'surveyor' | 'engineer' | 'lead';
/** Answers by seat; the seat is told by the last "You are ..." of the system prompt. */
function table(answers: Partial<Record<Seat, string | null>>, names: Record<Seat, string> = { surveyor: 'ATLAS', engineer: 'ROOK', lead: 'VESTA' }, llm = true) {
  const asked: { seat: Seat; req: ChatRequest }[] = [];
  const client: AiClient = {
    status: async () => ({ server: true, llm, tts: false, stt: false }),
    async chat(req): Promise<ChatResult | null> {
      const who = /\n\nYou are ([^.]+?)(?: now)?\./.exec(req.messages[0].content)?.[1];
      const seat = (Object.keys(names) as Seat[]).find((s) => names[s] === who)!;
      asked.push({ seat, req });
      const text = answers[seat];
      if (text === null || text === undefined) return null;
      const json = req.json ? extractJson(text) : undefined;
      return { text, ms: 1, ...(json ? { json } : {}) };
    },
    tts: async () => null, stt: async () => null,
    store: { get: async () => null, set: async () => false, list: async () => [], remove: async () => false },
  };
  return { client, asked };
}
const reply = (text: string, commands: unknown[]): string => JSON.stringify({ cue: 'steady', text, commands });
const SENTRY = { cmd: 'build', tower: 'sentry', near: 'hearth' };

afterEach(() => {
  setCrew(null);
  crewPlays(false);
});

describe('the council between waves', () => {
  it('hears the surveyor, then the engineer, then the lead, whose orders stand', async () => {
    const { client, asked } = table({
      surveyor: '[quiet] The east gate is thin. The road bends twice before the Hearth.',
      engineer: reply('A Scorch at the east gate, then.', [{ cmd: 'build', tower: 'scorch', near: 'gate B' }]),
      lead: reply('Sentry by the Hearth first. The Scorch can wait.', [SENTRY]),
    });
    const turn = await new Council(client).decide('build', makeDigest());
    expect(asked.map((a) => a.seat)).toEqual(['surveyor', 'engineer', 'lead']);
    expect(turn!.lines.map((l) => `${l.speaker}: ${l.text}`)).toEqual([
      'atlas: The east gate is thin. The road bends twice before the Hearth.', 'rook: A Scorch at the east gate, then.', 'vesta: Sentry by the Hearth first. The Scorch can wait.',
    ]);
    expect(turn).toMatchObject({ by: 'vesta', commands: [{ cmd: 'build', tower: 'sentry' }], refused: [] });
    // Each hears those before: the engineer the survey, the lead both and the proposal as the game checked it.
    expect(asked[1].req.messages[1].content).toContain('ATLAS: The east gate is thin.');
    expect(asked[2].req.messages[1].content).toContain("ROOK's orders: [{");
    expect(asked[0].req.json).toBeUndefined();
    // Counted together, answered each by the model of the seat: the surveyor's is ATLAS's, the other two the adviser's.
    expect(asked.map((x) => [x.req.tag, x.req.as])).toEqual([['council', 'atlas'], ['council', 'advisor'], ['council', 'advisor']]);
    expect(asked[2].req.messages[0].content).toContain('The Warden watches and does not play.');
  });

  it('carries out the proposal when the lead sends nothing that can be used, and says whose it is', async () => {
    const { client } = table({ surveyor: null, engineer: reply('Sentry by the Hearth.', [SENTRY]), lead: 'I think we should hold.' });
    const turn = await new Council(client).decide('build', makeDigest());
    expect(turn).toMatchObject({ by: 'rook', commands: [{ cmd: 'build', tower: 'sentry' }] });
    expect(turn!.lines.map((l) => l.speaker)).toEqual(['rook']);
  });

  it('lets the lead write the orders alone when the engineer is silent', async () => {
    const { client, asked } = table({ surveyor: '[quiet] Thin at the east gate.', engineer: null, lead: reply('Sentry by the Hearth.', [SENTRY]) });
    const turn = await new Council(client).decide('build', makeDigest());
    expect(turn).toMatchObject({ by: 'vesta', commands: [{ cmd: 'build', tower: 'sentry' }] });
    expect(asked[2].req.messages[1].content).toContain('ROOK has not answered. The orders are yours to write.');
  });

  it('gives the hands back when nobody who gives orders answers, or there is no model', async () => {
    const silent = table({ surveyor: '[quiet] Thin at the east gate.', engineer: null, lead: null });
    expect(await new Council(silent.client).decide('build', makeDigest())).toBeNull();
    const off = table({ lead: reply('Sentry.', [SENTRY]) }, undefined, false);
    expect(await new Council(off.client).decide('build', makeDigest())).toBeNull();
    expect(off.asked).toHaveLength(0);
  });

  it('holds the orders to the field: what we cannot pay for or may not do is dropped, with the reason', async () => {
    const { client } = table({
      surveyor: null, engineer: null,
      lead: reply('Rails everywhere, and sell that idle Scorch.', [{ cmd: 'build', tower: 'rail', near: 'hearth' }, { cmd: 'sell', which: 'id', id: 4 }, { cmd: 'speed', value: 4 }, SENTRY]),
    });
    const turn = await new Council(client).decide('build', makeDigest({ flux: 150 }));
    expect(turn!.commands).toEqual([expect.objectContaining({ cmd: 'build', tower: 'sentry' })]);
    expect(turn!.refused.join(' | ')).toMatch(/Rail/);
    expect(turn!.refused.join(' | ')).toContain('the council does not sell');
  });

  it('says outright what the box can pay for, and carries out the proposal when none of the lead\'s orders can be done', async () => {
    const { client, asked } = table({
      surveyor: null,
      engineer: reply('Sentry by the Hearth.', [SENTRY]),
      lead: reply('No. A Rail at the Hearth.', [{ cmd: 'build', tower: 'rail', near: 'hearth' }]),
    });
    const turn = await new Council(client).decide('build', makeDigest({ flux: 150 }));
    expect(asked[1].req.messages[1].content).toMatch(/We can pay for now, with 150 flux in the box: build sentry \(\d+\); build scorch \(\d+\)/);
    expect(asked[1].req.messages[1].content).not.toMatch(/We can pay for now[^\n]*build rail/);
    expect(turn).toMatchObject({ by: 'rook', commands: [{ cmd: 'build', tower: 'sentry' }] });
    expect(turn!.refused.at(-1)).toBe("so ROOK's proposal is carried out instead");
    // A lead who orders nothing has decided to hold: that stands.
    const hold = table({ surveyor: null, engineer: reply('Sentry by the Hearth.', [SENTRY]), lead: reply('Hold. We save for the Lance.', []) });
    expect(await new Council(hold.client).decide('build', makeDigest({ flux: 150 }))).toMatchObject({ by: 'vesta', commands: [], refused: [] });
  });

  it('is asked as the members of a crew of the player\'s own', async () => {
    setCrew(seatCrew({
      seats: { vesta: 'mara', rook: 'tobias', atlas: 'wren' },
      members: {
        mara: { name: 'Mara', persona: 'Steady and quick, a little wry. She calls the player Warden.', contractions: true },
        tobias: { name: 'Tobias', persona: 'Blunt, practical, fond of machines and suspicious of waste.' },
        wren: { name: 'Wren', persona: 'Quiet, exact, pleased by small things. She states what she saw.' },
      },
    }).crew);
    crewPlays(true);
    const { client, asked } = table({ surveyor: '[quiet] Thin at the east gate.', engineer: reply('Sentry.', [SENTRY]), lead: reply("Do it. I'll watch the east road.", [SENTRY]) }, { surveyor: 'Wren', engineer: 'Tobias', lead: 'Mara' });
    const turn = await new Council(client).decide('build', makeDigest());
    expect(turn!.lines.at(-1)).toMatchObject({ speaker: 'vesta', text: "Do it. I'll watch the east road." });
    const lead = asked[2].req.messages[0].content;
    expect(lead).toContain('Mara leads and decides, Tobias builds, Wren reads the ground.');
    expect(lead).toContain('Contractions are fine.');
    expect(lead).not.toMatch(/VESTA|ROOK|ATLAS/);
    expect(asked[2].req.messages[1].content).toContain("Tobias's orders:");
  });
});

describe('the council at an alarm', () => {
  it('asks the lead alone, and an ability that is ready is hers to fire', async () => {
    const { client, asked } = table({ lead: reply('Pulse it home. Now.', [{ cmd: 'ability', ability: 'recall_pulse' }]) });
    const turn = await new Council(client).decide('firstCoreTaken', makeDigest({ cores: { total: 10, home: 8, loose: 0, carried: 1, lost: 1 } }));
    expect(asked.map((a) => a.seat)).toEqual(['lead']);
    expect(asked[0].req.messages[0].content).toContain('ALARM: The first core has just been taken');
    expect(turn).toMatchObject({ by: 'vesta', commands: [{ cmd: 'ability', ability: 'recall_pulse' }] });
  });
});

describe('the adviser while the crew plays', () => {
  it('speaks as one who is doing the work, not to a Warden who should', async () => {
    const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
    const systems: string[] = [];
    const client: AiClient = {
      status: async () => ({ server: true, llm: true, tts: false, stt: false }),
      chat: async (req) => { systems.push(req.messages[0].content); return { text: '[warm] The Lance held the gate.', ms: 1 }; },
      tts: async () => null, stt: async () => null,
      store: { get: async () => null, set: async () => false, list: async () => [], remove: async () => false },
    };
    for (const crewPlays of [true, false]) {
      const a = new Advisor(client, { onLine: () => undefined, now: () => 100, rng: { next: () => 0.1 }, crewPlays });
      a.update(makeDigest({ wave: { index: 6, total: 12, inProgress: true, countdown: 0, enemiesAlive: 4 } }));
      a.update(makeDigest({ timeSec: 301 }));
      await tick();
    }
    expect(systems).toHaveLength(2);
    expect(systems[0]).toContain('the Warden only watches');
    expect(systems[1]).not.toContain('the Warden only watches');
  });
});
