/** Parsing, validation and fallback paths, against a fake AiClient. Live quality: tools/ai-probe.ts. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiClient, ChatRequest, ChatResult } from '../core/ai';
import type { AudioApi, VoicePlayback } from '../core/engine';
import { TOWER_KINDS, type DialogueLine, type EnemyKind, type WavePlan } from '../core/types';
import { BARKS } from '../content';
import { HeuristicDirector, missionContext, planCost } from '../director';
import { ENEMIES, TOWERS } from '../data';
import { Advisor, recommend, type AdvisorLineMeta } from './advisor';
import { progression, templateExpansion, writeExpansion } from './atlas';
import { LlmDirector, TAUNT_MAX_WORDS, buildDirectorPrompt, finishTaunt, sharesToCounts } from './chorus';
import { extractJson, type SpeechRequest } from './client';
import { digestText, gateName, resolveNear } from './digest';
import { CONTEXTS, makeContext, makeDigest, makeSummary } from './fixtures';
import { MAX_MEMORIES, NEMESIS_KEY, NemesisMemory, grounded, heuristicMemory, mergeMemories, readHabits } from './nemesis';
import { checkCommands, claimsDeed, claimsNow, describeCommand, describeCommands, fits, hedgedSale, isOrder, isQuestion, isRemark, namesSeveral, numberSaid, parseOrder, plainOrder, quickOrder } from './orders';
import { cleanCue, clampSentences, toLine, wordCount } from './text';
import { VOICE_PRIORITY, VoiceDirector, speechParts, subtitleMs, wavMs, type Subtitle } from './voice';

type Answer = string | null | ((req: ChatRequest) => string | null | Promise<string | null>);

function fakeClient(answer: Answer, over: { llm?: boolean; tts?: AiClient['tts'] } = {}): AiClient & { calls: ChatRequest[]; saved: Map<string, unknown> } {
  const calls: ChatRequest[] = [];
  const saved = new Map<string, unknown>();
  return {
    calls,
    saved,
    status: async () => ({ server: true, llm: over.llm ?? true, tts: !!over.tts, stt: false }),
    async chat(req): Promise<ChatResult | null> {
      calls.push(req);
      const text = typeof answer === 'function' ? await answer(req) : answer;
      if (text === null) return null;
      const json = req.json ? extractJson(text) : undefined;
      return { text, ms: 1, ...(json ? { json } : {}) };
    },
    tts: over.tts ?? (async () => null),
    stt: async () => null,
    store: {
      get: async <T>(k: string) => (saved.has(k) ? (structuredClone(saved.get(k)) as T) : null),
      set: async (k, v) => (saved.set(k, structuredClone(v)), true),
      list: async (p) => [...saved.keys()].filter((k) => k.startsWith(p)),
      remove: async (k) => saved.delete(k),
    },
  };
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('text', () => {
  it('reads cues in every form models use', () => {
    for (const raw of ['[warm] The road is quiet.', 'warm\nThe road is quiet.', '[Warm]\nThe road is quiet.', '"[warm] The road is quiet."', 'VESTA: [warm] The road is quiet.']) {
      expect(toLine(raw, 'vesta', 20)?.text).toBe('The road is quiet.');
    }
    expect(toLine('[warm] All clear. [dry] For now.', 'vesta', 20)).toEqual({ speaker: 'vesta', text: 'All clear. For now.', cue: 'warm' });
    expect(cleanCue('very slow and extremely sad')).toBeUndefined();
  });
  it('strips markup and enforces length at sentence ends', () => {
    expect(toLine('**Hold** the _line_ \u{1F525}<b>now</b>', 'rook', 20)?.text).toBe('Hold the line now.');
    expect(clampSentences('One two three. Four five six.', 4)).toBe('One two three.');
    expect(wordCount(toLine('word '.repeat(90), 'rook', 12)!.text)).toBeLessThanOrEqual(12);
    expect(toLine('...', 'rook', 12)).toBeNull();
    expect(toLine(42, 'rook', 12)).toBeNull();
  });
});

describe('LlmDirector', () => {
  const good = (over: object = {}): string => JSON.stringify({
    reasoning: 'We saw guns that look down.', groups: [{ kind: 'wisp', share: 60, interval: 0.5, delay: 4, entrance: 'air1' }, { kind: 'thrall', share: 40, interval: 1, delay: 0, entrance: 'B' }],
    stratagems: [], intent: 'Wings over walkers', taunt: 'You have so many sentries at the north gate, Warden. We looked up instead.', ...over,
  });

  it('turns shares into a legal plan that spends the budget', async () => {
    const d = new LlmDirector(fakeClient(good()));
    const ctx = CONTEXTS.sentries();
    const plan = await d.plan(ctx);
    expect(plan.source).toBe('llm');
    expect(plan.index).toBe(ctx.waveIndex);
    const cost = planCost(plan).threat;
    expect(cost).toBeLessThanOrEqual(ctx.budget);
    expect(cost).toBeGreaterThan(ctx.budget * 0.88);
    expect(plan.taunt).toContain('sentries');
    expect(d.lastTrace).toMatchObject({ ok: true, source: 'llm' });
  });
  it('accepts plain counts, tops up small plans and trims greedy ones', async () => {
    const ctx = CONTEXTS.sentries();
    for (const count of [2, 500]) {
      const plan = await new LlmDirector(fakeClient(good({ groups: [{ kind: 'thrall', count, interval: 1, delay: 0, entrance: 'A' }, { kind: 'dart', count: 1, delay: 5, entrance: 'B' }] }))).plan(ctx);
      expect(plan.source).toBe('llm');
      expect(planCost(plan).threat).toBeLessThanOrEqual(ctx.budget);
      expect(planCost(plan).threat).toBeGreaterThan(ctx.budget * 0.7);
    }
  });
  it('normalises shares that do not add up', () => {
    const r = sharesToCounts({ groups: [{ kind: 'thrall', share: 100 }, { kind: 'thrall', share: '100' }] }, 100) as { groups: { count: number }[] };
    expect(r.groups.map((g) => g.count)).toEqual([10, 10]);
    expect(sharesToCounts('x', 10)).toBe('x');
  });
  it('falls back on timeouts, garbage, a missing LLM, exceptions and a broken fallback', async () => {
    const mark: WavePlan = { ...new HeuristicDirector().plan(makeContext()), intent: 'mine' };
    const fallback = { id: 'x', plan: () => mark };
    const reasons: [AiClient, string][] = [
      [fakeClient(null), 'timeout'], [fakeClient('I would rather not.'), 'unusable'], [fakeClient('{"groups": []}'), 'unusable'],
      [fakeClient('{"groups": [{"kind": "dragon", "share": 100}]}'), 'unusable'], [fakeClient(good(), { llm: false }), 'offline'],
      [fakeClient(() => { throw new Error('boom'); }), 'error'],
    ];
    for (const [client, reason] of reasons) {
      const d = new LlmDirector(client, { fallback });
      expect((await d.plan(makeContext())).intent).toBe('mine');
      expect(d.lastTrace?.reason).toBe(reason);
    }
    const broken = new LlmDirector(fakeClient(null), { fallback: { id: 'b', plan: () => Promise.reject(new Error('no')) } });
    expect((await broken.plan(makeContext())).groups.length).toBeGreaterThan(0);
  });
  it('keeps the boss of an authored wave out of the model\'s hands', async () => {
    const ctx = makeContext({ waveIndex: 14, waveCount: 15, budget: 1000, allowedEnemies: ['thrall', 'wisp', 'cantor'], scripted: { index: 14, source: 'script', stratagems: [], groups: [{ kind: 'cantor', count: 1, interval: 8, delay: 10, entrance: 'A' }] } });
    const plan = await new LlmDirector(fakeClient(good())).plan(ctx);
    expect(plan.groups.filter((g) => g.kind === 'cantor')).toHaveLength(1);
    expect(planCost(plan).threat).toBeLessThanOrEqual(1000);
    expect(buildDirectorPrompt(ctx)).not.toMatch(/^cantor:/m);
  });
  it('adapts an authored wave instead of writing its own', async () => {
    const waves: WavePlan[] = Array.from({ length: 12 }, (_, index) => ({
      index, source: 'script', stratagems: [], groups: [
        { kind: 'thrall', count: 14, interval: 1.2, delay: 0, entrance: 'A' }, { kind: 'husk', count: 3, interval: 3, delay: 8, entrance: 'A' },
        ...(index > 6 ? [{ kind: 'crusher' as const, count: 1, interval: 3, delay: 8, entrance: 'A' }] : []),
      ],
    }));
    const raw = { ...CONTEXTS.adaptive(), difficulty: 'veteran' as const, flyersSent: 4, scripted: waves[6] };
    const ctx = missionContext(raw, { directorMode: 'adaptive', waves, bannedStratagems: ['blitz'] }, 'llm');
    const prompt = buildDirectorPrompt(ctx);
    expect(prompt).toContain('THE COMPOSED WAVE');
    expect(prompt).toContain('14 thrall at A');
    expect(prompt).toMatch(/BUDGET: \d+ threat for counter-picks/);
    expect(prompt).toMatch(/^husk: \d+;/m);
    expect(prompt).not.toMatch(/^(crusher|wisp|blitz): \d+;/m);
    const reply = good({ thin: ['thrall'], groups: [{ kind: 'husk', share: 70, interval: 2, delay: 3, entrance: 'A' }, { kind: 'crusher', share: 30, delay: 0, entrance: 'A' }] });
    const d = new LlmDirector(fakeClient(reply));
    const plan = await d.plan(ctx);
    expect(d.lastTrace).toMatchObject({ ok: true, source: 'llm' });
    const own = planCost(waves[6]).threat;
    expect(Math.abs(planCost(plan).threat - own)).toBeLessThanOrEqual(own * 0.1);
    const count = (k: string): number => plan.groups.filter((g) => g.kind === k).reduce((n, g) => n + g.count, 0);
    expect(count('husk')).toBeGreaterThan(3);
    expect(count('thrall')).toBeGreaterThanOrEqual(3);
    expect(count('thrall')).toBeLessThan(14);
    expect(count('crusher')).toBe(0);
  });
  it('only offers what this wave may use', () => {
    const p = buildDirectorPrompt(CONTEXTS.opening());
    expect(p).toMatch(/^skitter:/m);
    expect(p).not.toMatch(/^(husk|wisp|burrower):/m);
    expect(p).toContain('STRATAGEMS: none');
  });
  it('replaces taunts that are too long, repeated or out of character', () => {
    const ctx = CONTEXTS.sentries();
    for (const bad of ['', undefined, 'I will crush you, Warden, tonight.', 'Our threat budget is large this time.', 'Twenty-four0 flux sits in your bank.', 'word '.repeat(40)]) {
      const t = finishTaunt(bad, ctx);
      expect(t.length).toBeGreaterThan(10);
      expect(t).not.toBe(bad);
      expect(wordCount(t)).toBeLessThanOrEqual(TAUNT_MAX_WORDS);
    }
    const said = 'Your walls at the north gate are magnificent, Warden.';
    expect(finishTaunt('Your walls at the north gate are magnificent.', ctx, [said])).not.toContain('magnificent');
    expect(finishTaunt(said, ctx)).toBe(said);
  });
});

describe('orders', () => {
  const d = makeDigest();
  const check = (raw: unknown, said = 'do it') => checkCommands(raw, d, said);

  it('drops everything malformed', () => {
    for (const raw of [null, 'build', 5, [null, 1, 'x'], [{ cmd: 'nuke' }], { cmd: 'speed', value: 'fast' }, [{ cmd: 'focus', what: 'moon' }]]) expect(check(raw).commands).toEqual([]);
  });
  it('validates builds against the mission and the purse', () => {
    expect(check([{ cmd: 'build', tower: 'Sentries', near: 'North gate' }]).commands).toEqual([{ cmd: 'build', tower: 'sentry', near: 'north gate' }]);
    expect(check([{ cmd: 'build', tower: 'sentry', near: 'the moon' }]).commands).toEqual([{ cmd: 'build', tower: 'sentry' }]);
    expect(check([{ cmd: 'build', tower: 'quake' }]).refused[0]).toMatch(/not available/);
    const two = check([{ cmd: 'build', tower: 'rail' }, { cmd: 'build', tower: 'rail' }]);
    expect(two.commands).toHaveLength(1);
    expect(two.refused[0]).toMatch(/costs 300 flux and we have 40/);
  });
  it('sells only on request, and only what exists', () => {
    const sell = [{ cmd: 'sell', which: 'id', id: 4 }];
    expect(check(sell, 'how are we doing').commands).toEqual([]);
    expect(check(sell, 'tidy up a bit').commands).toEqual([]);
    expect(check(sell, 'sell the east scorch').commands).toEqual([{ cmd: 'sell', which: 'id', id: 4 }]);
    expect(check([{ cmd: 'sell', which: 'id', id: 99 }], 'sell it').commands).toEqual([]);
    expect(check([{ cmd: 'sell', which: 'all' }], 'sell everything').commands).toEqual([]);
    expect(check([{ cmd: 'sell', which: 'selected' }], 'sell this').refused[0]).toMatch(/selected/);
  });
  it('says so when it is given more than it does at once', () => {
    const six = d.towers.map((t) => ({ cmd: 'sell', which: 'id', id: t.id })).concat([{ cmd: 'sell', which: 'id', id: 1 }]);
    const r = check(six, 'sell everything');
    expect(r.commands).toHaveLength(4);
    expect(r.refused).toEqual(['I can take 4 orders at a time']);
    expect(check(six.slice(0, 4), 'sell everything').refused).toEqual([]);
    expect(check(six, 'Should I sell everything?')).toEqual({ commands: [], refused: [] });
    // "Upgrade everything", sent once for each tower, is one order: nothing is left over.
    const each = d.towers.map((t) => ({ cmd: 'upgrade', which: 'all', id: t.id, tower: t.kind }));
    expect(checkCommands(each, makeDigest({ flux: 2500 }), 'upgrade everything')).toEqual({ commands: [{ cmd: 'upgrade', which: 'all' }], refused: [] });
    // With flux for a part of it, that is said.
    expect(check(each, 'upgrade everything')).toEqual({ commands: [{ cmd: 'upgrade', which: 'all' }], refused: ['there is not enough flux for all of them'] });
  });
  it('never spends flux on a question', () => {
    expect(checkCommands([{ cmd: 'build', tower: 'sentry' }], d, 'What should I build next?').commands).toEqual([]);
    for (const q of ['what should I build?', 'Vesta, should we sell the scorch', 'are the cores safe', 'can I afford a rail?']) expect(isQuestion(q)).toBe(true);
    for (const q of ['can you upgrade the lance?', 'build a sentry', 'please could you pause', 'upgrade the lance, ok?']) expect(isQuestion(q)).toBe(false);
  });
  it('checks abilities, waves and upgrades', () => {
    expect(check({ cmd: 'ability', ability: 'recall pulse' }).commands).toEqual([{ cmd: 'ability', ability: 'recall_pulse' }]);
    expect(check({ cmd: 'ability', ability: 'orbital_lance' }).refused[0]).toMatch(/22 seconds/);
    expect(checkCommands({ cmd: 'nextWave' }, makeDigest({ wave: { ...d.wave, inProgress: true } }), 'next wave').commands).toEqual([]);
    const maxed = makeDigest({ towers: d.towers.map((t) => ({ ...t, level: 2, upgradeCost: null })) });
    expect(checkCommands({ cmd: 'upgrade', which: 'all' }, maxed, 'upgrade all').refused[0]).toMatch(/fully upgraded/);
  });
  it('reads orders without a model', () => {
    expect(quickOrder('Vesta, pause!')).toEqual([{ cmd: 'pause' }]);
    expect(quickOrder('2x speed')).toEqual([{ cmd: 'speed', value: 2 }]);
    expect(quickOrder('send the next wave')).toEqual([{ cmd: 'nextWave' }]);
    expect(quickOrder('do not pause the game yet')).toBeNull();
    const run = (s: string) => checkCommands(parseOrder(s, d), d, s).commands;
    expect(run('sell the scorch by the east gate')).toEqual([{ cmd: 'sell', which: 'id', id: 4 }]);
    expect(run('build two sentries near the north gate')).toHaveLength(2);
    expect(run('upgrade the lance')).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'lance' }]);
    expect(run('fire the recall pulse')).toEqual([{ cmd: 'ability', ability: 'recall_pulse' }]);
  });
  it('never reads talk about enemies, or a "do not", as a sale', () => {
    const sel = makeDigest({ selectedTowerId: 3 });
    const run = (s: string) => checkCommands(isQuestion(s) ? [] : parseOrder(s, sel), sel, s).commands;
    for (const s of [
      'Take down that Husk!', 'Get rid of those Wisps', 'Take down the Crusher', 'Get rid of it!', 'Take down that thing with the Lance', 'Scrap that Husk',
      "Don't sell the Lance", 'Don\u2019t sell the Lance', 'Never sell the Lance', 'Do not, under any circumstances, sell the Lance', "Don't upgrade or sell the Lance",
      'Do not build any more Sentries', 'Stop building Sentries',
    ]) expect(run(s), s).toEqual([]);
    // Nor does a model get to sell on such words.
    for (const s of ['Take down that Husk!', 'Never sell the Lance']) expect(checkCommands([{ cmd: 'sell', which: 'selected' }], sel, s).commands, s).toEqual([]);
    expect(run('Sell this one')).toEqual([{ cmd: 'sell', which: 'selected' }]);
    expect(run('Get rid of the Lance')).toEqual([{ cmd: 'sell', which: 'kind', tower: 'lance' }]);
    expect(run('The Scorch is useless, sell it')).toEqual([{ cmd: 'sell', which: 'kind', tower: 'scorch' }]);
    expect(run("Don't sell the Lance, sell the Scorch")).toEqual([{ cmd: 'sell', which: 'kind', tower: 'scorch' }]);
    for (const s of ['The Scorch does not hit anything, sell it', "We don't need the Scorch, sell it", 'Never mind, sell the Scorch']) expect(run(s), s).toEqual([{ cmd: 'sell', which: 'kind', tower: 'scorch' }]);
    expect(run("Don't wait, build a Rail now!")).toEqual([{ cmd: 'build', tower: 'rail' }]);
    expect(run('Upgrade the Lance, not the Sentry')).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'lance' }]);
    expect(checkCommands(parseOrder('Sell', sel), sel, 'Sell').refused).toEqual(['I need to know which tower']);
  });
  it('tells advice from orders', () => {
    for (const q of [
      'Where would you put a Sentry?', 'What would you sell?', 'Which would you upgrade?', 'Hey VESTA, what should I build, a Rail?', 'Shall we build a Rail?',
      'How would you use the recall pulse?', 'Rook what should I build', 'If we sell the Lance, can we afford a Rail?', 'Build a Rail?', 'Could you tell me whether to sell the Lance',
      'I have flux to build a Rail. What should I do?',
    ]) expect(isQuestion(q), q).toBe(true);
    for (const q of ['Can you build a Rail?', 'VESTA, could you sell the Lance?', 'Quickly, can you build a Rail?', 'Build a Rail, please?', 'Build a Sentry. What else do we need?', 'If you can, build a Rail']) expect(isQuestion(q), q).toBe(false);
    expect(parseOrder('Build a Sentry. Should we sell the Lance?', d)).toEqual([{ cmd: 'build', tower: 'sentry' }]);
  });
  it('lets a sale pay for what is built with it, and does not sell in vain', () => {
    const both = [{ cmd: 'build', tower: 'rail' }, { cmd: 'sell', which: 'kind', tower: 'lance' }];
    const said = 'Sell the Lance and build a Rail';
    const refund = d.towers.find((t) => t.kind === 'lance')!.sellValue!;
    const rail = d.allowedTowers.find((t) => t.kind === 'rail')!.cost;
    for (const raw of [both, [...both].reverse(), parseOrder(said, d)]) {
      expect(checkCommands(raw, makeDigest({ flux: rail - refund }), said).commands).toEqual([{ cmd: 'sell', which: 'kind', tower: 'lance' }, { cmd: 'build', tower: 'rail' }]);
      const poor = checkCommands(raw, makeDigest({ flux: rail - refund - 1 }), said);
      expect(poor.commands).toEqual([]);
      expect(poor.refused[0]).toMatch(/a Rail costs 300 flux and we have \d+ with the sale/);
    }
    // One Sentry of two is sold, so only one refund counts.
    const sentries = d.towers.filter((t) => t.kind === 'sentry');
    const flux = rail - sentries[0].sellValue! - 1;
    const sellSentry = [{ cmd: 'sell', which: 'kind', tower: 'sentry' }, { cmd: 'build', tower: 'rail' }];
    expect(checkCommands(sellSentry, makeDigest({ flux }), 'sell the sentry and build a rail').commands).toEqual([]);
    expect(checkCommands(sellSentry, makeDigest({ flux }), 'sell the sentries and build a rail').commands).toHaveLength(2);
  });
  it('names the place of a build as the Warden knows it', () => {
    const say = (near: string) => describeCommand({ cmd: 'build', tower: 'sentry', near }, d);
    expect([say('north gate'), say('gate B'), say('the hearth'), say('hearth'), say('scorch'), say('the lance')]).toEqual([
      'Building a Sentry near the north gate', 'Building a Sentry near the east gate', 'Building a Sentry near the Hearth', 'Building a Sentry near the Hearth',
      'Building a Sentry near the Scorch', 'Building a Sentry near the Lance',
    ]);
    // What is not a place on this map is not repeated as one: there are two gates here, and no Javelin.
    expect([say('gate'), say('javelin'), say('left side')]).toEqual(['Building a Sentry', 'Building a Sentry', 'Building a Sentry']);
    expect(describeCommand({ cmd: 'build', tower: 'sentry', near: 'gate' }, makeDigest({ entrances: [d.entrances[0]] }))).toBe('Building a Sentry near the gate');
  });
  it('names one tower or several as the Warden did', () => {
    const up = { cmd: 'upgrade', which: 'kind', tower: 'sentry' } as const;
    expect(describeCommand(up, d, 'upgrade the sentry')).toBe('Upgrading the Sentry');
    expect(describeCommand(up, d, 'upgrade the sentries')).toBe('Upgrading the Sentries');
  });
  it('goes by the tower named when the id is not one of its kind', () => {
    // The Lance is id 3: a model that counts wrongly has still named the tower.
    expect(check([{ cmd: 'upgrade', which: 'id', id: 7, tower: 'lance' }], 'upgrade the lance')).toEqual({ commands: [{ cmd: 'upgrade', which: 'id', id: 3 }], refused: [] });
    expect(check([{ cmd: 'sell', which: 'id', id: 1, tower: 'lance' }], 'sell the lance').commands).toEqual([{ cmd: 'sell', which: 'id', id: 3 }]);
    expect(check([{ cmd: 'upgrade', which: 'id', id: 7, tower: 'sentry' }], 'upgrade the sentry')).toEqual({ commands: [], refused: ['I need to know which tower'] });
    // Towers of the kind at different places are named by them (seen with the real model: "I need to know which tower").
    expect(check([{ cmd: 'sell', which: 'id', id: 9, tower: 'scorch' }], 'Sell that one you just built').refused).toEqual(['I need to know which Scorch, the one by the east gate or the one by the north gate']);
    expect(check([{ cmd: 'upgrade', which: 'id', id: 7, tower: 'javelin' }], 'upgrade the javelin').refused).toEqual(['we have no Javelin']);
    // A number that is no tower's, and no kind with it: the game does not know which tower is meant, and says that (seen in the
    // page for "Sell that one you just built": "there is no such tower").
    expect(check([{ cmd: 'upgrade', which: 'id', id: 7 }], 'upgrade it').refused).toEqual(['I need to know which tower']);
    expect(check([{ cmd: 'sell', which: 'id', id: 9 }], 'Sell that one you just built').refused).toEqual(['I need to know which tower']);
    // "One of the Sentries" is one of them, not all of them (seen in the page: both Sentries were sold).
    for (const q of ['Sell one of the Sentries', 'sell two of the sentries', 'Upgrade either of the Sentries', 'Sell one of them']) expect(namesSeveral(q, 'sentry', true), q).toBe(false);
    for (const q of ['Sell the Sentries', 'Sell all of the Sentries', 'upgrade both', 'Upgrade every Sentry']) expect(namesSeveral(q, 'sentry'), q).toBe(true);
    expect(check([{ cmd: 'sell', which: 'kind', id: 2, tower: 'sentry' }], 'Sell one of the Sentries').commands).toEqual([{ cmd: 'sell', which: 'id', id: 2 }]);
    // A kind with the number of one tower of that kind is that tower (seen in the page: the right Scorch, and the game asked which).
    expect(check([{ cmd: 'sell', which: 'kind', id: 5, tower: 'scorch' }], 'Sell that one you just built').commands).toEqual([{ cmd: 'sell', which: 'id', id: 5 }]);
    expect(check([{ cmd: 'upgrade', which: 'kind', id: 4, tower: 'scorch' }], 'Upgrade the Scorch').commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 4 }]);
    // Not where the Warden named several, and not with the number of another kind of tower.
    expect(check([{ cmd: 'upgrade', which: 'kind', id: 4, tower: 'scorch' }], 'Upgrade the Scorches').commands).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'scorch' }]);
    expect(check([{ cmd: 'upgrade', which: 'kind', id: 3, tower: 'scorch' }], 'Upgrade the Scorch').commands).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'scorch' }]);
  });
  it('does not take a tower that is being built or upgraded for a finished one', () => {
    const busy = makeDigest({ towers: d.towers.map((t) => (t.id === 3 ? { ...t, upgradeCost: null, busy: 'upgrading' as const } : t.id === 4 ? { ...t, busy: 'building' as const } : t)) });
    expect(digestText(busy)).toMatch(/id 3: Lance Mk I [^\n]*, upgrading to Mk II\n/);
    expect(digestText(busy)).toMatch(/id 4: Scorch Mk I [^\n]*, being built\n/);
    expect(digestText(busy)).not.toContain('fully upgraded');
    expect(checkCommands([{ cmd: 'upgrade', which: 'kind', tower: 'lance' }], busy, 'upgrade the lance')).toEqual({ commands: [], refused: ['the Lance north of the Hearth is still being upgraded'] });
    expect(checkCommands([{ cmd: 'upgrade', which: 'id', id: 4 }], busy, 'upgrade that scorch').refused).toEqual(['the Scorch by the east gate is still being built']);
    // One of two is free: that one is upgraded.
    expect(checkCommands([{ cmd: 'upgrade', which: 'kind', tower: 'scorch' }], busy, 'upgrade the scorches').commands).toHaveLength(1);
  });
  it('moves the view without a model, and says what it cannot show', () => {
    const look = (s: string) => checkCommands(quickOrder(s), d, s);
    expect(look('Show me the Hearth').commands).toEqual([{ cmd: 'focus', what: 'hearth' }]);
    expect(look('VESTA, show me the east gate, please.').commands).toEqual([{ cmd: 'focus', what: 'entrance', id: 'B' }]);
    expect(look('Focus on gate A').commands).toEqual([{ cmd: 'focus', what: 'entrance', id: 'A' }]);
    expect(look('Show me the Lance').commands).toEqual([{ cmd: 'focus', what: 'tower', id: 3 }]);
    expect(look('Look at the biggest threat').commands).toEqual([{ cmd: 'focus', what: 'threat' }]);
    expect(look('Show me the Javelin')).toEqual({ commands: [], refused: ['we have no Javelin'] });
    expect(look('Show me the gate')).toEqual({ commands: [], refused: ['I need to know which gate'] });
    for (const s of ['Show me what the Lance can do', 'Show me the settings', 'Show me the Hearth?', 'Show me how many cores are left']) expect(quickOrder(s), s).toBeNull();
    // What a model sends: the report speaks of gates, and an id may be a name.
    expect(check([{ cmd: 'focus', what: 'gate', id: 'B' }], 'show me that gate').commands).toEqual([{ cmd: 'focus', what: 'entrance', id: 'B' }]);
    expect(check([{ cmd: 'focus', what: 'tower', id: 'lance' }], 'where is it?').commands).toEqual([{ cmd: 'focus', what: 'tower', id: 3 }]);
    // A look is for words about looking: no other message moves the view, or changes which tower is selected with it (the
    // tester's cases: "Camera on the Lance" for a targeting order, and the Lance selected in place of the Sentry).
    for (const said of ['do it', 'tell the Lance to go for the big ones', 'have this one shoot the thieves first', 'focus fire on the thieves', 'warn me when they reach the gate', 'The Lance is doing well']) {
      expect(check([{ cmd: 'focus', what: 'tower', id: 3 }, { cmd: 'focus', what: 'threat' }], said), said).toEqual({ commands: [], refused: [] });
    }
    expect(check([{ cmd: 'focus', what: 'tower', id: 9, tower: 'quake' }], 'show me the quake tower').refused).toEqual(['we have no Quake']);
    expect(check([{ cmd: 'focus', what: 'tower', id: 'quake' }], 'where is the quake?')).toEqual({ commands: [], refused: [] });
    // A "threat" with a gate for its id is that gate, where the Warden spoke of a gate or nothing is on the field (seen in the page:
    // "there is no threat in sight").
    expect(check([{ cmd: 'focus', what: 'threat', id: 'B' }], 'show me the other gate').commands).toEqual([{ cmd: 'focus', what: 'entrance', id: 'B' }]);
    expect(check([{ cmd: 'focus', what: 'threat', id: 'gate B' }], 'show me the leak').commands).toEqual([{ cmd: 'focus', what: 'entrance', id: 'B' }]);
    const fight = makeDigest({ wave: { ...d.wave, inProgress: true, enemiesAlive: 6 } });
    expect(checkCommands([{ cmd: 'focus', what: 'threat', id: 'B' }], fight, 'show me the leak').commands).toEqual([{ cmd: 'focus', what: 'threat' }]);
    expect(check([{ cmd: 'focus', what: 'threat', id: 'the big one' }], 'show me the leak').commands).toEqual([{ cmd: 'focus', what: 'threat' }]);
    // So is a "tower" that is a gate by its id (seen in the page: "there is no such tower" for "show me the northwest gate").
    expect(check([{ cmd: 'focus', what: 'tower', id: 'gate B' }], 'Build a Sentry by the Hearth, then show me the east gate')).toEqual({ commands: [{ cmd: 'focus', what: 'entrance', id: 'B' }], refused: [] });
    expect(check([{ cmd: 'focus', what: 'tower', id: 'gate Z' }], 'show me that').refused).toEqual(['there is no such tower']);
  });
  it('knows an order in so many words from a remark that names a tower', () => {
    for (const s of ['Build a Sentry by the Hearth', 'ROOK, upgrade the Lance', 'Could you sell the Scorch by the east gate?', 'Show me the Lance', 'Just put a Rail near the north gate', 'Cancel that', 'Move the Scorch to the Hearth', 'VESTA, set the Sentry to target the strongest', 'ROOK, I want a Scorch at the Hearth', 'We need another Lance']) expect(isOrder(s), s).toBe(true);
    for (const s of ['Thank you', 'Good', 'Well done ROOK', 'Good, that Sentry will make a difference', 'Thank you for the Sentry you put by the gate', 'I should have built a Lance', 'Should I upgrade the Sentry?', 'Do that', 'I want to thank you for the Scorch', 'We need to talk']) expect(isOrder(s), s).toBe(false);
  });
  it('reads an order only when every word of it is one: a request about a tower that stands is not a new tower', () => {
    const plainly = (s: string) => plainOrder(s);
    // What the tester typed. Without a model too, none of these may build.
    for (const s of [
      'make the lance shoot the boss first', 'can you make the scorch reach further?', 'ROOK, make the Lance aim at the ones carrying cores', 'put the Lance on first target',
      'Can you make the Scorch target the thieves first?', 'Make sure the Scorch is firing', 'Put the Scorch closer to the gate', 'Make the Scorch hit harder', 'Add some armour to the Scorch',
      'Drop the Sentry', 'Place the Sentry somewhere better', 'Make the Sentry shoot the strongest first', 'Put the Sentry on strongest', 'Move the Sentry to the Hearth', 'Let the Sentry rest',
      'Good, that Sentry will make a difference', 'Thanks, that Sentry you put by the gate is a good one', 'I want to thank you for the Scorch',
    ]) {
      expect(plainly(s), s).toBeNull();
      expect(parseOrder(s, d).filter((c) => (c as { cmd: string }).cmd === 'build'), s).toEqual([]);
    }
    // Something is left over that this reader does not know: not an order in so many words.
    for (const s of ['Build a Sentry on the left side', 'Build a Sentry if we can afford the Rail too', 'Upgrade the other Sentry', 'upgrade them', 'upgrade both', 'Sell the next one', 'Build a Sentry and a Scorch there', 'No, sell that', 'No']) {
      expect(plainly(s), s).toBeNull();
    }
    expect(plainly('Build a Sentry by the Hearth')).toEqual([{ cmd: 'build', tower: 'sentry', near: 'hearth' }]);
    expect(plainly('ROOK, could you put two Sentries at the north gate, please?')).toEqual([{ cmd: 'build', tower: 'sentry', near: 'north gate' }, { cmd: 'build', tower: 'sentry', near: 'north gate' }]);
    expect(plainly('now build that scorch by gate B')).toEqual([{ cmd: 'build', tower: 'scorch', near: 'gate b' }]);
    expect(plainly('Two Sentries by the Hearth')).toHaveLength(2);
    expect(plainOrder('Two Sentries by the Hearth', true)).toBeNull(); // the answer to "Which towers?" is not an order to build
    expect(plainly('Give me a Javelin near the Hearth')).toEqual([{ cmd: 'build', tower: 'javelin', near: 'hearth' }]);
    // A wish is an order in so many words only with its place: without it, it may be a remark, and a model may ask where.
    expect(plainly('ROOK, I want a Scorch at the Hearth')).toEqual([{ cmd: 'build', tower: 'scorch', near: 'hearth' }]);
    for (const s of ['We need another Lance', 'I want a Sentry', 'I would like two Sentries']) expect(plainly(s), s).toBeNull();
    expect(parseOrder('We need another Lance', d)).toEqual([{ cmd: 'build', tower: 'lance' }]); // the keyword reader, when there is no model
    // Telegraphic orders are for the keyword reader only, and nothing may follow the tower but its place.
    expect(parseOrder('place sentry by the north gate', d)).toEqual([{ cmd: 'build', tower: 'sentry', near: 'north gate' }]);
    expect(parseOrder('Add scorch.', d)).toEqual([{ cmd: 'build', tower: 'scorch' }]);
    for (const s of ['place sentry by the north gate', 'add scorch']) expect(plainly(s), s).toBeNull();
    for (const s of ['put sentry on strongest', 'make scorch reach further', 'drop sentry', 'put scorch closer to the gate', 'add scorch armour']) expect(parseOrder(s, d), s).toEqual([]);
    // "Build up the Sentry" is about the Sentry that stands, for either reader.
    expect(plainly('Build up the Sentry')).toBeNull();
    expect(parseOrder('Build up the Sentry', d)).toEqual([]);
    expect(plainly('Put down a Sentry by the Hearth')).toEqual([{ cmd: 'build', tower: 'sentry', near: 'hearth' }]);
    // "This one" points at the tower that is selected. "It" and "that one" may be the tower just spoken of: that is for a model to know.
    expect(plainly('upgrade this one again')).toEqual([{ cmd: 'upgrade', which: 'selected' }]);
    for (const s of ['upgrade it again', 'Upgrade it', 'Sell that one', 'sell it']) expect(plainly(s), s).toBeNull();
    expect(plainly('Not this one, upgrade the Lance')).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'lance' }]);
    // A "no" after the order takes it back: that is not an order in so many words.
    for (const s of ['Upgrade the Lance. No.', 'Build a Sentry by the Hearth, no', 'Sell the Lance, not that one']) expect(plainly(s), s).toBeNull();
    expect(plainly('Upgrade the Scorch by the Hearth and the Sentry by the north gate')).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'scorch', at: 'the hearth' }, { cmd: 'upgrade', which: 'kind', tower: 'sentry', at: 'the north gate' }]);
    expect(plainly('Sell the Lance, then put a Rail by the north gate')).toEqual([{ cmd: 'sell', which: 'kind', tower: 'lance' }, { cmd: 'build', tower: 'rail', near: 'north gate' }]);
    expect(plainly('Pause and build a Sentry by the north gate')).toEqual([{ cmd: 'pause' }, { cmd: 'build', tower: 'sentry', near: 'north gate' }]);
    expect(plainly('Use Overclock and build a Stasis by the Hearth')).toEqual([{ cmd: 'ability', ability: 'overclock' }, { cmd: 'build', tower: 'stasis', near: 'hearth' }]);
    expect(plainly('Fire the Orbital Lance')).toEqual([{ cmd: 'ability', ability: 'orbital_lance' }]);
    expect(plainly('Should I build a Sentry by the Hearth?')).toBeNull();
  });
  it('builds the tower that is ordered, beside the tower that is named as the place', () => {
    expect(parseOrder('Build a Scorch near the Sentry', d)).toEqual([{ cmd: 'build', tower: 'scorch', near: 'sentry' }]);
    expect(parseOrder('Put a Javelin beside the Scorch', d)).toEqual([{ cmd: 'build', tower: 'javelin', near: 'scorch' }]);
    expect(parseOrder('Can you put a Rail beside the Scorch?', d)).toEqual([{ cmd: 'build', tower: 'rail', near: 'scorch' }]);
    expect(parseOrder('Build a Lance next to the Sentry by the Hearth', d)).toEqual([{ cmd: 'build', tower: 'lance', near: 'sentry by the hearth' }]);
    // The keyword reader, where the order has more words than the strict one takes.
    expect(parseOrder('Quick, we need a Rail near the Lance before the wave', d)).toEqual([{ cmd: 'build', tower: 'rail', near: 'lance' }]);
    expect(parseOrder('Upgrade the Lance near the Sentry at once', d)).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'lance' }]);
  });
  it('takes "the Scorch by the east gate" for the one that stands there, and no other', () => {
    const run = (s: string, over = {}) => { const dd = makeDigest(over); return checkCommands(parseOrder(s, dd), dd, s); };
    expect(run('Sell the Scorch by the east gate')).toEqual({ commands: [{ cmd: 'sell', which: 'id', id: 4 }], refused: [] });
    expect(run('Upgrade the Lance by the Hearth').commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 3 }]); // "north of the Hearth" in the report
    // There is a Sentry, but not there: the nearest one is not sold in its place.
    expect(run('Sell the Sentry by the Hearth')).toEqual({ commands: [], refused: ['there is no Sentry by the Hearth'] });
    expect(run('Upgrade the Scorch by the south gate')).toEqual({ commands: [], refused: ['I do not know that place'] });
    expect(run('Upgrade the Sentry by the north gate')).toEqual({ commands: [], refused: ['I need to know which of the 2 Sentries by the north gate'] });
    // "That one by the east gate" is the tower at that gate, whatever is selected.
    expect(run('Sell that one by the east gate', { selectedTowerId: 1 }).commands).toEqual([{ cmd: 'sell', which: 'id', id: 4 }]);
    expect(run('Upgrade that tower at the east gate', { selectedTowerId: 1 }).commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 4 }]);
    expect(run('upgrade that one by the north gate', { selectedTowerId: 3 })).toEqual({ commands: [], refused: ['I need to know which of the 3 towers by the north gate'] });
    expect(run('Upgrade this one', { selectedTowerId: 3 }).commands).toEqual([{ cmd: 'upgrade', which: 'selected' }]);
    // "This Sentry" is the selected one if it is a Sentry, and otherwise a Sentry by its name.
    expect(run('Upgrade this Sentry', { selectedTowerId: 2 }).commands).toEqual([{ cmd: 'upgrade', which: 'selected' }]);
    expect(run('Upgrade this Lance', { selectedTowerId: 2 }).commands).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'lance' }]);
  });
  it('names the tower in the reason when an upgrade cannot be done', () => {
    const maxed = makeDigest({ selectedTowerId: 1, towers: d.towers.map((t) => (t.id === 1 ? { ...t, level: 2, upgradeCost: null } : t)) });
    expect(checkCommands(parseOrder('upgrade it again', maxed), maxed, 'upgrade it again')).toEqual({ commands: [], refused: ['the Sentry by the north gate is fully upgraded'] });
  });
  it('refuses a sale that the Warden did not ask for in words, and the move it was part of', () => {
    const sell = { cmd: 'sell', which: 'id', id: 1, tower: 'sentry' };
    expect(check([sell], 'Drop the Sentry')).toEqual({ commands: [], refused: ['I sell nothing unless you say sell'] });
    expect(check([sell, { cmd: 'build', tower: 'sentry', near: 'hearth' }], 'Place the Sentry somewhere better')).toEqual({ commands: [], refused: ['a tower cannot be moved, only sold and built again'] });
    // Next to an order that was given, the sale is dropped and the order stands. That nothing was sold is said (the tester's case:
    // "swap the scorches for a Lance" built the Lance and dropped the sale without a word).
    expect(check([sell, { cmd: 'build', tower: 'scorch', near: 'hearth' }], 'A Scorch by the Hearth, we have too many Sentries')).toEqual({ commands: [{ cmd: 'build', tower: 'scorch', near: 'hearth' }], refused: ['I sell nothing unless you say sell'] });
    // A tower that is not there is the reason, not the word that was missing (the tester's case: "I do not need the Scorch any more").
    expect(check([{ cmd: 'sell', which: 'kind', tower: 'javelin' }], 'I do not need the Javelin any more')).toEqual({ commands: [], refused: ['we have no Javelin'] });
    expect(check([sell], 'Should I drop the Sentry?')).toEqual({ commands: [], refused: [] });
    // An answer to "Which one?" belongs to the order that was asked about.
    expect(checkCommands([{ cmd: 'sell', which: 'id', id: 4 }], d, 'The one by the east gate').commands).toEqual([]);
    expect(checkCommands([{ cmd: 'sell', which: 'id', id: 4 }], d, 'The one by the east gate', 'Sell the Scorch').commands).toEqual([{ cmd: 'sell', which: 'id', id: 4 }]);
    expect(checkCommands([{ cmd: 'sell', which: 'id', id: 4 }], d, 'The one by the east gate', 'Upgrade the Scorch').commands).toEqual([]);
  });
  it('builds nothing elsewhere when the Warden names a place that is not on the map', () => {
    expect(check([{ cmd: 'build', tower: 'sentry', near: 'left side' }], 'Put a Sentry on the left side')).toEqual({ commands: [], refused: ['I do not know that place'] });
    expect(check([{ cmd: 'build', tower: 'sentry', near: 'south gate' }], 'Build a Sentry by the south gate').refused).toEqual(['I do not know that place']);
    // A place only the model thought of is dropped, as before.
    expect(check([{ cmd: 'build', tower: 'sentry', near: 'the choke point' }], 'Build a Sentry').commands).toEqual([{ cmd: 'build', tower: 'sentry' }]);
  });
  it('knows a reply that speaks of a deed from one that does not', () => {
    for (const s of [
      'Targeting priority set to strongest first on that Sentry. Done, Warden.', 'Sentry is already set to strongest first, Warden.', 'Scorch is placed by the Hearth.', 'Lance is up at the northeast gate.',
      'Two hundred flux spent, both Sentries placed by the Hearth.', 'Javelin upgraded.', 'One hundred and fifty flux. Placing it now.', 'Sold. The Sentry is gone from the field.', 'Orbital Lance away. The strip is burning.',
      'Shifting focus to the northwest gate.', 'Stasis going up by the northwest gate.', 'Sentry standing by the Hearth. Two guns now.',
    ]) expect(claimsDeed(s), s).toBe(true);
    for (const s of [
      'Cannot shift towers on this hardware, Warden. They are bolted down once placed.', 'I cannot move a tower once it is placed. The Scorch sits where it was built.', 'No Rail in the stores. Nothing built.',
      'That empties the field entirely, Warden. Every tower sold. Confirm and I will clear them.', 'The Scorch does not take armour. Flux spent on plating it would be flux wasted.', 'Which Scorch, Warden? We have two.',
      'That is up to Vesta, not my soldering iron.', 'Not without upgrading it. The Scorch has a fixed short range.', 'Nothing was done, Warden. There is nothing to undo.', 'Standing by, Warden.', 'Well done, Warden.',
      'It still looks up at the sky.', 'One hundred and eighty flux well spent, well placed.',
      'I cannot move towers, Warden. They are planted and stay put. I can sell and rebuild, but that costs flux twice.', 'I cannot move towers, Warden. They are bolted where they are built.',
      'Sentry towers are bolted down where we place them, Warden.', 'The Lance will fire at whatever enters its range.',
      'It is built and powered, Warden. It will fire when something walks into range. Nothing more I can toggle from here.',
      'Upgrading the Scorch will sharpen its burn. One hundred and eighty flux and it hits noticeably harder.',
      'Understood, Warden. The Sentry will hold its current position and fire as normal. I have no command to stand it down.', 'Understood, Warden. We hold.',
      // A tower at its limit is the reason why nothing is done (seen in the page, replaced by "Nothing was done").
      'Lance is already fully upgraded, Warden. Nothing left to bolt on. It is as sharp as it gets.', 'That Lance is fully upgraded already. Nothing left to spend on it.', 'That Lance is at its limit, Warden.',
      // What a reply asks is not what it says is done (seen with the real model, replaced by "Nothing was done").
      'Another Lance, two hundred and twenty flux. Where do you want it placed, Warden?',
    ]) expect(claimsDeed(s), s).toBe(false);
    for (const s of [
      'Noted, Warden. The Lance will track priority targets.', 'Understood. The Sentry will prioritise the strongest threat in range.', 'Understood, Warden. The Sentry will hold fire until you give the word.',
      'One hundred and twenty flux. Upgrading the Sentry now.',
      // Seen in the page after "Sell everything": nothing was sold, and the question at the end let the reply stand.
      'Both Scorch towers sold. We are down to bare walls and flux. What are you planning?',
    ]) expect(claimsDeed(s), s).toBe(true);
    const sold = [{ cmd: 'sell', which: 'selected' }] as const;
    const picked = makeDigest({ selectedTowerId: 2 });
    expect(fits('Done. The Scorch by the Hearth is gone.', sold, picked, 'sell this one')).toBe(false);
    expect(fits('Done. That Sentry is gone.', sold, picked, 'sell this one')).toBe(true);
    expect(fits('Sold. We are down to two towers that look up.', sold, picked, 'sell this one')).toBe(true);
    expect(fits('Understood, Warden. Selling and rebuilding.', [{ cmd: 'build', tower: 'sentry', near: 'hearth' }], d, 'Build a Sentry by the Hearth')).toBe(false);
    expect(fits('Upgraded. One hundred and twenty flux spent, well placed.', [{ cmd: 'upgrade', which: 'id', id: 2 }], d, 'Upgrade the Sentry')).toBe(true);
    expect(fits('It will share the bend with the Lance.', [{ cmd: 'build', tower: 'scorch', near: 'lance' }], d, 'Build a Scorch near the Lance')).toBe(true);
    // What the reply asks is not what it says is done.
    expect(fits('Sentry is up by the Hearth. Which Scorch are we upgrading, Warden?', [{ cmd: 'build', tower: 'sentry', near: 'hearth' }], d, 'Build a Sentry by the Hearth and upgrade the Scorch')).toBe(true);
    expect(fits('Sentry is up by the Hearth. Scorch upgraded. Anything else?', [{ cmd: 'build', tower: 'sentry', near: 'hearth' }], d, 'Build a Sentry by the Hearth and upgrade the Scorch')).toBe(false);
    const look = [{ cmd: 'focus', what: 'tower', id: 1 }] as const;
    expect(fits('Targeting priority set to strongest first on that Sentry.', look, d, 'Make the Sentry shoot the strongest first')).toBe(false);
    expect(fits('The Sentry has nineteen kills. It is upgraded and busy.', look, d, 'Show me what the Sentry is doing')).toBe(true);
  });
  it('takes a polite request and an order with a condition for orders', () => {
    // The tester's wordings: the model sent the right command 32 times of 32, and the game dropped it as the answer to a question.
    for (const q of [
      'Can I have another Sentry at the Hearth?', 'can we get a Lance by the north gate?', 'could we put a Scorch by the east gate?', 'may I have a Rail by the north gate',
      'could we have two Scorches at the north gate?', 'could I get the Sentry upgraded please?', 'if we have enough flux build a Rail by the north gate', 'If we can afford it, build a Rail',
      'have the Sentry go for flyers first',
    ]) expect(isQuestion(q), q).toBe(false);
    for (const q of [
      'can we upgrade the Sentry?', 'Can we afford a Rail?', 'how about a Scorch by the east gate?', 'shall we sell the Scorch then?', 'If we have enough flux, should we build a Rail?',
      'do we want one more Sentry there?', 'has the Lance fired yet', 'have we lost a core', 'If we sell the Lance, can we afford a Rail?',
    ]) expect(isQuestion(q), q).toBe(true);
    expect(plainOrder('Can I have another Sentry at the Hearth?')).toEqual([{ cmd: 'build', tower: 'sentry', near: 'hearth' }]);
    expect(plainOrder('could we have two Scorches at the north gate?')).toEqual([{ cmd: 'build', tower: 'scorch', near: 'north gate' }, { cmd: 'build', tower: 'scorch', near: 'north gate' }]);
    expect(plainOrder('ROOK, could we put a Scorch by the east gate?')).toEqual([{ cmd: 'build', tower: 'scorch', near: 'east gate' }]);
    expect(plainOrder('if we have enough flux build a Rail by the north gate')).toEqual([{ cmd: 'build', tower: 'rail', near: 'north gate' }]);
    expect(plainOrder('If we have the flux, upgrade the Lance')).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'lance' }]);
    expect(plainOrder('Build a Rail by the north gate if we can afford it')).toEqual([{ cmd: 'build', tower: 'rail', near: 'north gate' }]);
    expect(plainOrder('could I get the Sentry upgraded please?')).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }]);
    expect(plainOrder('Can we pause for a moment?')).toEqual([{ cmd: 'pause' }]);
    expect(isQuestion('can we speed this up?')).toBe(false);
    expect(plainOrder('Build a Lance by the north gate with a Stasis in front of it')).toEqual([{ cmd: 'build', tower: 'lance', near: 'north gate' }, { cmd: 'build', tower: 'stasis', near: 'north gate' }]);
    expect(plainOrder('Build a Sentry with the flux we have')).toBeNull();
    // Like a wish, a polite request is an order in so many words only with its place.
    for (const s of ['Can we get a Lance?', 'May I have two Sentries?', 'Can I have a status report?', 'can we get through this wave']) expect(plainOrder(s), s).toBeNull();
  });
  it('reads a tower with its place, two towers at one place, and a tower beside the one before', () => {
    // The telegraphic orders of a Warden in a hurry (seen in the page: "Rail by the Hearth now" was refused with a reason that was not so).
    expect(plainOrder('Sentry by the Hearth')).toEqual([{ cmd: 'build', tower: 'sentry', near: 'hearth' }]);
    expect(plainOrder('Rail by the Hearth now')).toEqual([{ cmd: 'build', tower: 'rail', near: 'hearth' }]);
    expect(plainOrder('stasis in front of the lance')).toEqual([{ cmd: 'build', tower: 'stasis', near: 'lance' }]);
    expect(plainOrder('Sentry by the Hearth', true)).toBeNull(); // the answer to "Which Sentry?" is not an order to build one
    for (const s of ['sentry', 'the Sentry by the Hearth', 'Sentries by the Hearth', 'Sentry on strongest', 'Lance at the other gate']) expect(plainOrder(s), s).toBeNull();
    // "A Sentry and a Scorch by the gate" puts both by the gate (the tester's case: without a model the place was lost and one was built).
    const both = [{ cmd: 'build', tower: 'sentry', near: 'north gate' }, { cmd: 'build', tower: 'scorch', near: 'north gate' }];
    expect(plainOrder('Build a Sentry and a Scorch by the north gate')).toEqual(both);
    expect(parseOrder('build a sentry and a scorch by the north gate', d)).toEqual(both);
    expect(plainOrder('I want a Sentry and a Scorch by the north gate')).toEqual(both);
    expect(plainOrder('Build a Sentry, then build a Scorch by the north gate')).toEqual([{ cmd: 'build', tower: 'sentry' }, both[1]]);
    expect(plainOrder('Build a Sentry by the north gate and a Scorch')).toEqual([both[0], { cmd: 'build', tower: 'scorch' }]);
    // "Next to it" is beside the tower just ordered: on the same ground where that was named, else beside that tower. New with the
    // mend before this one: the second half was refused with "I do not know that place".
    expect(plainOrder('Quake by the north gate and a Stasis next to it')).toEqual([{ cmd: 'build', tower: 'quake', near: 'north gate' }, { cmd: 'build', tower: 'stasis', near: 'north gate' }]);
    expect(plainOrder('Build a Lance by the Hearth and two Sentries there')).toEqual([{ cmd: 'build', tower: 'lance', near: 'hearth' }, { cmd: 'build', tower: 'sentry', near: 'hearth' }, { cmd: 'build', tower: 'sentry', near: 'hearth' }]);
    expect(plainOrder('Build a Rail and a Stasis beside it')).toEqual([{ cmd: 'build', tower: 'rail' }, { cmd: 'build', tower: 'stasis', near: 'rail' }]);
    for (const s of ['Build a Stasis next to it', 'A Stasis next to it', 'Upgrade the Lance and a Stasis next to it']) expect(plainOrder(s), s).toBeNull();
    const rich = makeDigest({ flux: 2500 });
    const pair = checkCommands(plainOrder('Build a Rail and a Stasis beside it'), rich, 'Build a Rail and a Stasis beside it', '', { own: true });
    expect(pair).toEqual({ commands: [{ cmd: 'build', tower: 'rail' }, { cmd: 'build', tower: 'stasis', near: 'rail' }], refused: [] });
    expect(describeCommands(pair.commands, rich)).toEqual(['Building a Rail', 'Building a Stasis near the Rail']);
    // What a model sends for it, where the words are more than the strict reader takes.
    const said = 'ok, a Rail by the north gate with a Stasis right beside it';
    expect(checkCommands([{ cmd: 'build', tower: 'rail', near: 'north gate' }, { cmd: 'build', tower: 'stasis', near: 'rail' }], rich, said)).toEqual({ commands: [{ cmd: 'build', tower: 'rail', near: 'north gate' }, { cmd: 'build', tower: 'stasis', near: 'rail' }], refused: [] });
  });
  it('reads several towers at one place, and the tower that was built last', () => {
    const rich = makeDigest({ flux: 2500 });
    const run = (s: string) => checkCommands(plainOrder(s), rich, s, '', { own: true });
    expect(run('Upgrade the Sentries by the north gate')).toEqual({ commands: [{ cmd: 'upgrade', which: 'id', id: 1 }, { cmd: 'upgrade', which: 'id', id: 2 }], refused: [] });
    expect(run('upgrade the two by the north gate').refused).toEqual(['there are three towers by the north gate, not two']);
    // "By" a place is what the report puts by it, and failing that what it tells by it ("north of the Hearth").
    expect(run('Upgrade the Lances at the Hearth').commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 3 }]);
    expect(run('Upgrade the Lance at the Hearth').commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 3 }]);
    // With a number, the place is as wide as the number says: one Scorch by the east gate and one on the road from it are "both
    // Scorches at the east gate" (seen with the real model: "there is one Lance by the northeast gate, not two").
    const road = makeDigest({ flux: 2500, towers: rich.towers.map((t) => (t.id === 5 ? { ...t, x: 37, z: 16 } : t)) });
    expect(digestText(road)).toContain('id 5: Scorch Mk II on the road from the east gate');
    expect(checkCommands(plainOrder('Upgrade both Scorches at the east gate'), road, 'Upgrade both Scorches at the east gate', '', { own: true }).commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 4 }, { cmd: 'upgrade', which: 'id', id: 5 }]);
    expect(checkCommands(plainOrder('Sell everything by the east gate'), road, 'Sell everything by the east gate', '', { own: true }).commands).toEqual([{ cmd: 'sell', which: 'id', id: 4 }]);
    expect(run('Upgrade both Sentries at the north gate').commands).toHaveLength(2);
    expect(run('sell both Scorches at the north gate')).toEqual({ commands: [], refused: ['there is one Scorch by the north gate, not two'] });
    expect(run('sell the two Sentries by the north gate').commands).toEqual([{ cmd: 'sell', which: 'id', id: 1 }, { cmd: 'sell', which: 'id', id: 2 }]);
    // "Everything by the east gate" is the towers there, not every tower (the tester's case: "I will not sell everything at once").
    expect(run('Sell everything by the east gate')).toEqual({ commands: [{ cmd: 'sell', which: 'id', id: 4 }], refused: [] });
    expect(run('Sell everything').refused).toEqual(['I will not sell everything at once']);
    expect(run('Sell the Sentries by the east gate').refused).toEqual(['there is no Sentry by the east gate']);
    // The tower built last is the one with the highest number.
    expect(run('Sell that one you just built').commands).toEqual([{ cmd: 'sell', which: 'id', id: 5 }]);
    expect(run('Upgrade the Sentry you just placed').commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 2 }]);
    expect(run('sell the newest one').commands).toEqual([{ cmd: 'sell', which: 'id', id: 5 }]);
    expect(run('Sell the last one').commands).toEqual([{ cmd: 'sell', which: 'id', id: 5 }]);
    // And the tower built first is the one with the lowest (seen in the page: "scrap the oldest one" sold the tower a model took for it).
    expect(run('scrap the oldest one').commands).toEqual([{ cmd: 'sell', which: 'id', id: 1 }]);
    expect(run('Upgrade the first Scorch we built').commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 4 }]);
    expect(numberSaid('sell two Sentries')).toBe(2);
    expect(run('Sell the Javelin we just built').refused).toEqual(['we have no Javelin']);
    expect(numberSaid('upgrade both')).toBe(2);
    expect(numberSaid('sell the two by the gate')).toBe(2);
    expect(numberSaid('upgrade those three')).toBe(3);
    expect(numberSaid('build two sentries and upgrade the lance')).toBeUndefined();
  });
  it('holds what a model sends against what the Warden said', () => {
    const rich = makeDigest({ flux: 2500, towers: makeDigest().towers.map((t) => ({ ...t, level: 0, upgradeCost: 100 })) });
    const model = (raw: unknown, said: string, over = {}) => checkCommands(raw, { ...rich, ...over }, said);
    // Another kind of order than the one that was given (the tester's case: "Put a Sentry on the left" upgraded a Sentry).
    expect(model([{ cmd: 'upgrade', which: 'id', id: 2 }], 'Put a Sentry by the east gate')).toEqual({ commands: [], refused: [] });
    expect(model([{ cmd: 'build', tower: 'sentry', near: 'hearth' }], 'Upgrade the Lance')).toEqual({ commands: [], refused: [] });
    expect(model([{ cmd: 'nextWave' }, { cmd: 'build', tower: 'sentry', near: 'east gate' }], 'Put a Sentry by the east gate').commands).toEqual([{ cmd: 'build', tower: 'sentry', near: 'east gate' }]);
    // Words that name no kind of order lean on what was said before: there the model's reading stands.
    for (const said of ['yes', 'do it', 'the same for the others', 'one more, same spot', 'ok and now the other one']) expect(model([{ cmd: 'upgrade', which: 'id', id: 2 }], said).commands, said).toHaveLength(1);
    // "All" with a kind is that kind (the tester's case: "upgrade them" after two Scorches upgraded four Sentries as well), and
    // "them" is not everything.
    expect(model([{ cmd: 'upgrade', which: 'all', tower: 'scorch' }], 'upgrade them').commands).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'scorch' }]);
    expect(model([{ cmd: 'upgrade', which: 'all' }], 'upgrade them')).toEqual({ commands: [], refused: ['I need to know which towers'] });
    expect(model([{ cmd: 'upgrade', which: 'all' }], 'upgrade them all').commands).toEqual([{ cmd: 'upgrade', which: 'all' }]);
    expect(model([{ cmd: 'upgrade', which: 'all' }], 'yes').commands).toEqual([{ cmd: 'upgrade', which: 'all' }]);
    // "Both" is two towers: with three Sentries to choose from, none is touched (the tester's case: seven were upgraded).
    const three = { towers: [...rich.towers, { ...rich.towers[1], id: 6, x: 27, z: 15 }] };
    const each = three.towers.filter((t) => t.kind === 'sentry').map((t) => ({ cmd: 'upgrade', which: 'all', id: t.id, tower: 'sentry' }));
    expect(model([{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }], 'upgrade both', three)).toEqual({ commands: [], refused: ['I need to know which two of the 3 Sentries'] });
    expect(model(each, 'upgrade both', three)).toEqual({ commands: [], refused: ['I need to know which two of the 3 Sentries'] });
    expect(model([{ cmd: 'upgrade', which: 'id', id: 6 }], 'upgrade those two', three)).toEqual({ commands: [], refused: ['I need to know which two'] });
    // One of the two has a number that is no tower's: the other is not upgraded alone (seen with the real model).
    expect(model([{ cmd: 'upgrade', which: 'id', id: 6 }, { cmd: 'upgrade', which: 'id', id: 19 }], 'both of them, upgrade', three)).toEqual({ commands: [], refused: ['I need to know which two'] });
    expect(model([{ cmd: 'upgrade', which: 'id', id: 1 }, { cmd: 'upgrade', which: 'id', id: 6 }], 'upgrade both', three).commands).toHaveLength(2);
    expect(model([{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }], 'upgrade both').commands).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }]);
    expect(model([{ cmd: 'sell', which: 'kind', tower: 'sentry' }], 'sell both sentries', three).refused).toEqual(['I need to know which two of the 3 Sentries']);
    // A swap is a sale and a new tower. Neither is done on that word (the tester's cases: the new tower was built, the old one
    // kept, and once the reply said it was sold).
    const swapped = { commands: [], refused: ['a tower cannot be swapped, only sold and built again'] };
    expect(model([{ cmd: 'sell', which: 'kind', tower: 'scorch' }, { cmd: 'build', tower: 'lance', near: 'hearth' }], 'swap the scorches for a Lance')).toEqual(swapped);
    expect(model([{ cmd: 'build', tower: 'rail', near: 'scorch' }], 'replace this one with a Rail', { selectedTowerId: 1 })).toEqual(swapped);
    expect(model([{ cmd: 'build', tower: 'lance', near: 'east gate' }], 'Move the Lance to the east gate')).toEqual({ commands: [], refused: ['a tower cannot be moved, only sold and built again'] });
    expect(model([{ cmd: 'sell', which: 'kind', tower: 'lance' }, { cmd: 'build', tower: 'rail', near: 'hearth' }], 'Sell the Lance and replace it with a Rail by the Hearth').commands).toHaveLength(2);
    // A place that is not on this map: nothing is built somewhere else, whatever place the model put in its stead (the tester's
    // cases: "on the left" and "between the gates" went to the Hearth and to one gate).
    const nowhere = { commands: [], refused: ['I do not know that place'] };
    for (const said of ['Put a Sentry on the left', 'Build a Sentry on the left side', 'put a Sentry between the gates', 'Put a Sentry at the front', 'Sentry on the high ground then', 'put a sentry at the southern gate']) {
      expect(model([{ cmd: 'build', tower: 'sentry', near: 'hearth' }], said), said).toEqual(nowhere);
    }
    // One of two towers has a place that is on the map: that one is built (seen with the real model: "Lance placed at the north
    // gate. There is no south gate" reached the Warden, and nothing was built).
    const half = model([{ cmd: 'build', tower: 'lance', near: 'north gate' }, { cmd: 'build', tower: 'lance', near: 'east gate' }], 'put a Lance at the north gate and one at the south gate');
    expect(half).toEqual({ commands: [{ cmd: 'build', tower: 'lance', near: 'north gate' }], refused: ['I do not know that place'] });
    expect(claimsDeed('Lance placed at the north gate. There is no south gate, Warden. Shall I put the second one by the east gate?')).toBe(true);
    // Words after "on", "at" and "by" that are no place are none.
    for (const said of ['ok build me a Sentry at once', 'a Sentry on the double, by the way', 'another Sentry in a hurry']) expect(model([{ cmd: 'build', tower: 'sentry', near: 'hearth' }], said).commands, said).toHaveLength(1);
    // A place that is on the map is where it goes: the model's other place gives way. A place from the talk before is the model's to know.
    expect(model([{ cmd: 'build', tower: 'sentry', near: 'east gate' }], 'ok put a Sentry by the north gate then').commands).toEqual([{ cmd: 'build', tower: 'sentry', near: 'north gate' }]);
    expect(model([{ cmd: 'build', tower: 'sentry' }], 'ok, one more Sentry close to the Hearth').commands).toEqual([{ cmd: 'build', tower: 'sentry', near: 'hearth' }]);
    expect(model([{ cmd: 'build', tower: 'sentry', near: 'east gate' }], 'one more Sentry at the other gate').commands).toEqual([{ cmd: 'build', tower: 'sentry', near: 'east gate' }]);
    // "The gate" where there are two, and "the north gate" where one is to the northwest and one to the northeast: which is not said.
    expect(checkCommands(plainOrder('Build a Sentry by the gate'), rich, 'Build a Sentry by the gate', '', { own: true })).toEqual({ commands: [], refused: ['I need to know which gate'] });
    const forked = makeDigest({ flux: 2500, entrances: [{ id: 'A', x: 27, z: 4 }, { id: 'B', x: 3, z: 4 }] });
    expect(gateName(forked, 'A')).toBe('the northeast gate');
    expect(checkCommands(plainOrder('Build a Sentry by the north gate'), forked, 'Build a Sentry by the north gate', '', { own: true }).refused).toEqual(['I need to know which gate']);
    expect(checkCommands(plainOrder('Build a Sentry by the northern west gate'), forked, 'Build a Sentry by the northern west gate', '', { own: true }).commands).toHaveLength(0);
    expect(checkCommands(plainOrder('Build a Sentry by the north-western gate'), forked, 'Build a Sentry by the north-western gate', '', { own: true }).commands).toEqual([{ cmd: 'build', tower: 'sentry', near: 'north-western gate' }]);
    // A model builds the towers the words name, and as many of them: not another kind, and not one more (seen with the real model
    // before this: two Sentries for "a Sentry near the gate").
    expect(model([{ cmd: 'build', tower: 'sentry', near: 'hearth' }], 'ok, a scorch then')).toEqual({ commands: [], refused: [] });
    expect(model([{ cmd: 'build', tower: 'scorch', near: 'hearth' }, { cmd: 'build', tower: 'scorch', near: 'north gate' }], 'ok, a scorch then').commands).toEqual([{ cmd: 'build', tower: 'scorch', near: 'hearth' }]);
    expect(model([{ cmd: 'build', tower: 'scorch', near: 'hearth' }, { cmd: 'build', tower: 'scorch', near: 'hearth' }, { cmd: 'build', tower: 'scorch', near: 'hearth' }], 'two more scorches there please, quickly now').commands).toHaveLength(2);
    expect(model([{ cmd: 'build', tower: 'lance', near: 'sentry' }], 'ok put a Lance next to the Sentry, would you').commands).toHaveLength(1);
    // Words that name no new tower leave the kind to the model.
    for (const said of ['another one there', 'two of those by the east gate', 'something cheaper then', 'put it back']) expect(model([{ cmd: 'build', tower: 'sentry', near: 'east gate' }], said).commands, said).toHaveLength(1);
    // The tower is of a kind the words name, if they name one, and not one they rule out (seen with the real model: "not this one,
    // the Scorch" with the Sentry selected upgraded the Sentry).
    expect(model([{ cmd: 'upgrade', which: 'id', id: 1 }], 'not this one, the Scorch', { selectedTowerId: 1 })).toEqual({ commands: [], refused: ['I need to know which tower'] });
    expect(model([{ cmd: 'upgrade', which: 'id', id: 4 }], 'not this one, the Scorch', { selectedTowerId: 1 }).commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 4 }]);
    expect(model([{ cmd: 'upgrade', which: 'id', id: 1 }], 'no, not this one', { selectedTowerId: 1 }).commands).toEqual([]);
    expect(model([{ cmd: 'upgrade', which: 'id', id: 2 }], 'ok the Lance now, not the Sentry').commands).toEqual([]);
    expect(model([{ cmd: 'upgrade', which: 'id', id: 3 }], 'ok the Lance now, not the Sentry').commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 3 }]);
    expect(model([{ cmd: 'sell', which: 'id', id: 3 }], 'get rid of that useless Scorch').refused).toEqual(['I need to know which tower']);
    // A tower that is said to stand somewhere stands there, or the model's choice is not taken.
    expect(model([{ cmd: 'upgrade', which: 'id', id: 5 }], 'upgrade that one there by the east gate')).toEqual({ commands: [], refused: ['I need to know which tower'] });
    expect(model([{ cmd: 'upgrade', which: 'id', id: 4 }], 'upgrade that one there by the east gate').commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 4 }]);
    expect(model([{ cmd: 'sell', which: 'id', id: 4 }], 'sell the one on the left')).toEqual({ commands: [], refused: ['I do not know that place'] });
    // The speeds are 1, 2 and 4 (seen in the page: "Speed set to half" with the game at normal speed), and a strike needs something to hit.
    expect(model([{ cmd: 'speed', value: 0.5 }], 'half speed')).toEqual({ commands: [], refused: ['the game runs at normal, double or four times speed'] });
    expect(model([{ cmd: 'speed', value: 4 }], 'go as fast as you can').commands).toEqual([{ cmd: 'speed', value: 4 }]);
    // Nor is the nearest speed set in place of one the game does not have (seen with the real model: "Speed set to triple" at 4x).
    expect(model([{ cmd: 'speed', value: 4 }], 'triple speed')).toEqual({ commands: [], refused: ['the game runs at normal, double or four times speed'] });
    expect(model([{ cmd: 'speed', value: 1 }], 'half speed').commands).toEqual([]);
    expect(fits('Speed set to triple. Wave one arrives shortly.', [{ cmd: 'speed', value: 4 }], rich, 'faster')).toBe(false);
    expect(fits('Speed set to four times. Wave four is incoming.', [{ cmd: 'speed', value: 4 }], rich, 'faster')).toBe(true);
    expect(fits('Double speed, Warden.', [{ cmd: 'speed', value: 4 }], rich, 'faster')).toBe(false);
    const armed = { abilities: [{ kind: 'orbital_lance' as const, ready: true, cooldown: 0 }] };
    expect(model([{ cmd: 'ability', ability: 'orbital_lance' }], 'fire the orbital lance', armed)).toEqual({ commands: [], refused: ['there is nothing in sight to strike'] });
    expect(model([{ cmd: 'ability', ability: 'orbital_lance' }], 'fire the orbital lance', { ...armed, wave: { ...rich.wave, inProgress: true, enemiesAlive: 3 } }).commands).toHaveLength(1);
  });
  it('lets a reply stand only if the tower, the place and the number in it are those of what is done', () => {
    const rich = makeDigest({ flux: 2500 });
    const hearth = [{ cmd: 'build', tower: 'sentry', near: 'hearth' }] as const;
    expect(fits('Sentry is up on the left.', hearth, rich, 'x')).toBe(false);
    expect(fits('Placed between the gates.', hearth, rich, 'x')).toBe(false);
    expect(fits('Sentry is up by the north gate.', hearth, rich, 'x')).toBe(false);
    expect(fits('Sentry is up by the Hearth. The north gate is still thin.', hearth, rich, 'x')).toBe(true);
    expect(fits('One hundred flux. It will hold.', hearth, rich, 'x')).toBe(true);
    // A tower ordered without a place goes where the game finds ground for it: the reply cannot know where that is.
    expect(fits('Sentry going up by the north gate.', [{ cmd: 'build', tower: 'sentry' }], rich, 'x')).toBe(false);
    expect(fits('Lance is up by the Hearth.', hearth, rich, 'x')).toBe(false);
    expect(fits('The Scorch by the north gate is sold.', [{ cmd: 'sell', which: 'id', id: 4 }], rich, 'x')).toBe(false);
    expect(fits('The Scorch by the east gate is sold.', [{ cmd: 'sell', which: 'id', id: 4 }], rich, 'x')).toBe(true);
    // Each command is held against the sentences that speak of it.
    expect(fits('Rail is up at the north gate. Lance upgraded.', [{ cmd: 'build', tower: 'rail', near: 'north gate' }, { cmd: 'upgrade', which: 'kind', tower: 'lance' }], rich, 'x')).toBe(true);
    const sentries = [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }] as const;
    expect(fits('All six upgraded. Seven hundred and twenty flux gone.', sentries, rich, 'upgrade the sentries')).toBe(false);
    expect(fits('Both Sentries upgraded. Two hundred and forty flux.', sentries, rich, 'upgrade the sentries')).toBe(true);
    expect(fits('Both Scorches planted at the Hearth.', [{ cmd: 'build', tower: 'scorch', near: 'hearth' }], rich, 'x')).toBe(false);
    expect(fits('Sentries going up.', hearth, rich, 'x')).toBe(false);
    expect(fits('Sentries going up.', [hearth[0], hearth[0]], rich, 'x')).toBe(true);
    // A deed that is promised for later and done at once (seen in the page: the next wave, "once the current one is cleared").
    expect(fits('Understood. I will call the next wave once the current one is cleared.', [{ cmd: 'nextWave' }], rich, 'call the next wave when this one is done')).toBe(false);
    expect(claimsDeed('Acknowledged, Warden. The Lance will be upgraded the moment the wave ends. I will remind you.')).toBe(true);
    // There is no command that undoes anything (seen in the page beside a build: "Sentry by the Hearth cancelled").
    expect(fits('Sentry by the Hearth cancelled. A Scorch by the Hearth, one hundred and fifty flux.', [{ cmd: 'build', tower: 'scorch', near: 'hearth' }], rich, 'x')).toBe(false);
    // Beside a look alone: not that a tower was told what to shoot.
    expect(fits('I have it focused on the heaviest threat.', [{ cmd: 'focus', what: 'tower', id: 3 }], rich, 'show me the Lance')).toBe(false);
    for (const s of ['There is no Stasis on the field to sell. Sentry is upgraded and ready at the north gate.', 'I have it focused on the heaviest threat.', 'The selected Lance is now prioritising the carrier.', 'Target priority set on the Sentry.', 'Targeting priority adjusted. The Sentry will favour the strongest threat it can find.', 'All towers focused on the carriers.', 'Rail goes up by the north gate.']) {
      expect(claimsDeed(s), s).toBe(true);
    }
    for (const s of ['It is where you put it. Moving it costs flux and time. Where would you like it instead?', 'There is no Scorch on the field, Warden. We never built one.', 'Noted. The Scorch will be there when you decide, Warden.']) expect(claimsDeed(s), s).toBe(false);
    // "Confirm and I will" is an offer; "Nothing further to confirm" is not (seen with the real model after a sale, for a bare "yes").
    expect(claimsDeed('Already done. That Sentry is gone from the Hearth. Nothing further to confirm.')).toBe(true);
    expect(claimsDeed('That empties the field entirely, Warden. Every tower sold. Confirm and I will clear them.')).toBe(false);
    // What a reply explains, advises or reports as going on anyway is not a claim (seen in the page: each of these was replaced
    // by "Nothing was done", and a status report by "Nothing new was done").
    for (const s of [
      'I cannot set targeting priority, Warden. That is beyond what I command from here. I can upgrade the Lance, sell it, or focus the view on it.',
      'No Arc available to place. We already have one beside the Lance, and the other Arc is still being built by the Hearth. Do you mean upgrade the one on site?',
      'It is still being upgraded, Warden. The work is not finished yet. Ask me again once it is done.',
      'A Sentry alone will not hold the gate against a swarm. I recommend placing a Scorch near the gate to burn them in numbers.',
      'I cannot sell what does not exist, Warden. There are no towers built on this station yet.',
      'Not without an upgrade. The Scorch is built short-range by design, but an upgrade will tighten the burn.',
      'Noted, Warden. They will hold position until you give the word.',
      'The Scorch by the Hearth can be upgraded for one hundred and eighty flux. That will make it hit harder. Shall I put that through?',
      'The Lance can be set to focus fire, but there is no boss in our intel for wave one.',
      'The gate Sentry is under pressure. Upgrading it may help it hold the line. Shall I upgrade it, Warden?',
      'The Lance by the Hearth was sold on your last order, Warden. There is nothing to retarget. Shall I build a new one?',
      'There is no idle command for towers, Warden. It will fire when enemies are in range and focus is set on them. Nothing to do but wait.',
      'Understood. The Rail will cost three hundred flux when the time comes. I will hold the rest.',
    ]) expect(claimsDeed(s), s).toBe(false);
    for (const s of ['Already building it, Warden. One more Sentry is already on its way to the gate.', 'Lance is up between the Scorch and the Hearth. Two hundred and twenty flux.', 'Javelin is up covering the Scorch.']) expect(claimsDeed(s), s).toBe(true);
    for (const s of [
      'Two Sentries by the gate, both upgrading to Mk II. One Scorch Mk II by the Hearth. Six hundred flux on hand.', 'Three Sentries by the gate, two upgrading to Mk II, one still building.',
      'The Scorch is mid-upgrade to Mk II already, Warden. Selling it now wastes the flux we just spent. I would keep it.', 'Consider upgrading the Javelin at the Hearth so it can reach further.',
      'Which one, Warden? We have three Sentries. Selling one might leave us blind to flyers.', 'They need orders or they need upgrading.',
    ]) expect(claimsNow(s), s).toBe(false);
    for (const s of ['A second Lance by the northeast gate, placing it now.', 'The beam ramps up. Building it by the northeast gate.', 'One hundred and eighty flux. Upgrading.', 'I will double the clock now.']) expect(claimsNow(s), s).toBe(true);
    // Why nothing can be done, in the model's own words (seen with the real model, replaced by "Nothing was done").
    expect(claimsDeed('Nothing to sell, Warden. The Scorch by the north gate was already sold. Flux is in the stores.')).toBe(false);
    // (seen with the real model, for a remark about selling, with no command: it reached the Warden)
    expect(claimsDeed('One Scorch sold. Which one of the two by the Hearth do you want gone, or shall I pick?')).toBe(true);
    for (const s of ['Building it now.', 'Two hundred and twenty flux. Placing it by the Hearth now.', 'Rail going up by the north gate.', 'Done. Wave is running faster now.', 'Three hundred flux for the pair. Building both.']) expect(claimsNow(s), s).toBe(true);
  });
  it('resolves places', () => {
    expect(gateName(d, 'A')).toBe('the north gate');
    expect(resolveNear('north gate', d)).toEqual({ x: 15, z: 0 });
    expect(resolveNear('gate B', d)).toEqual({ x: 29, z: 16 });
    expect(resolveNear('b', d)).toEqual({ x: 29, z: 16 });
    expect(resolveNear('the hearth', d)).toEqual({ x: 15, z: 16 });
    expect(resolveNear('narnia', d)).toBeNull();
  });
});

describe('Advisor', () => {
  function setup(client: AiClient) {
    const lines: { line: DialogueLine; meta: AdvisorLineMeta }[] = [];
    const clock = { t: 100 };
    const a = new Advisor(client, { onLine: (line, meta) => lines.push({ line, meta }), now: () => clock.t, rng: { next: () => 0.1 } });
    return { a, lines, clock };
  }
  const wave = (over: object) => ({ ...makeDigest().wave, ...over });

  it('speaks up at once, from the bark pool, when a core is lost', async () => {
    const client = fakeClient('[warm] Too slow.');
    const { a, lines } = setup(client);
    a.update(makeDigest());
    a.update(makeDigest({ timeSec: 301, cores: { total: 10, home: 8, loose: 0, carried: 0, lost: 2 } }));
    expect(lines).toHaveLength(1);
    expect(lines[0].meta).toMatchObject({ situation: 'coreLost', source: 'bark' });
    expect(client.calls).toHaveLength(0);
  });
  it('uses the LLM for calm events and barks when it fails', async () => {
    for (const [answer, source] of [['[dry] The Lance paid for itself.', 'llm'], [null, 'bark']] as const) {
      const { a, lines } = setup(fakeClient(answer));
      a.update(makeDigest({ wave: wave({ inProgress: true }) }));
      a.update(makeDigest({ timeSec: 301 }));
      await tick();
      expect(lines.map((l) => l.meta.source)).toEqual([source]);
    }
  });
  it('is quiet: a busy minute yields few lines', async () => {
    const { a, lines, clock } = setup(fakeClient(null));
    for (let i = 0; i < 120; i++) {
      clock.t += 0.5;
      a.update(makeDigest({ timeSec: 300 + i * 0.5, wave: wave({ inProgress: i % 8 < 4 }), cores: { total: 10, home: 9 - (i % 3), loose: 0, carried: i % 3, lost: 1 }, flux: 5000 }));
      await tick();
    }
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.length).toBeLessThan(9);
  });
  it('lets a graver event overtake a line being written', async () => {
    let release: (s: string) => void = () => undefined;
    const { a, lines, clock } = setup(fakeClient(() => new Promise<string>((r) => { release = r; })));
    a.notify('waveClear', makeDigest());
    await tick();
    clock.t += 1;
    a.notify('coreLost', makeDigest());
    release('[warm] What a lovely wave.');
    await tick();
    expect(lines.map((l) => l.meta.situation)).toEqual(['coreLost']);
  });
  it('points out a weak lane and an idle tower offline', () => {
    for (const [s, word] of [['weakLane', 'east gate'], ['towerIdle', 'Scorch']] as const) {
      const { a, lines } = setup(fakeClient(null));
      a.setUseLlm(false);
      a.notify(s, makeDigest());
      expect(lines[0].line.text).toContain(word);
    }
  });
  it('does not offer a refund where nothing can be sold', () => {
    const say = (sellValue: number, r: number): string => {
      const lines: string[] = [];
      const a = new Advisor(fakeClient(null), { onLine: (l) => lines.push(l.text), now: () => 100, rng: { next: () => r }, useLlm: false });
      const d = makeDigest();
      a.notify('towerIdle', { ...d, towers: d.towers.map((t) => ({ ...t, sellValue })) });
      return lines[0];
    };
    expect(say(112, 0)).toContain('money back');
    for (const r of [0, 0.4, 0.9]) expect(say(0, r)).not.toMatch(/money back|Move it/);
  });
  it('announces each boss with its own lines', () => {
    for (const boss of ['seraph', 'cantor'] as const) {
      const { a, lines } = setup(fakeClient(null));
      a.update(makeDigest());
      a.update(makeDigest({ timeSec: 301, enemies: { [boss]: 1 } }));
      expect(lines[0].meta).toMatchObject({ situation: 'bossSpawn', priority: 3 });
      expect((BARKS[`enemySeen.${boss}`].vesta ?? []).map((l) => l.text)).toContain(lines[0].line.text);
    }
  });
  it('recommends only what works against what is coming, or says what to save for', () => {
    const tip = (kind: EnemyKind, flux: number): string =>
      recommend(makeDigest({ flux, towers: [], lanePressure: {}, preview: [{ kind, count: 4 }], allowedTowers: TOWER_KINDS.map((k) => ({ kind: k, cost: TOWERS[k].levels[0].cost })) }))?.text ?? '';
    expect(tip('manta', 150)).toMatch(/^Save for a Javelin, 200 flux\. Mantas/);
    expect(tip('manta', 200)).toMatch(/^A Javelin/);
    expect(tip('wisp', 100)).toMatch(/^A Sentry/);
    expect(tip('burrower', 160)).toMatch(/^Save for a Quake/);
    expect(tip('burrower', 240)).toMatch(/^A Quake/);
  });
  it('gives intel without leaking what the Warden cannot know', async () => {
    const ctx = CONTEXTS.sentries();
    const plan = new HeuristicDirector().plan(ctx);
    const client = fakeClient('[grave] They are coming.');
    const { a } = setup(client);
    expect((await a.intel(ctx, plan, 0.3)).text).toBe('They are coming.');
    const prompt = client.calls[0].messages.map((m) => m.content).join('\n');
    if (plan.reasoning) expect(prompt).not.toContain(plan.reasoning);
    if (plan.taunt) expect(prompt).not.toContain(plan.taunt);
    const off = await setup(fakeClient(null)).a.intel(ctx, plan, 1);
    expect(plan.groups.some((g) => off.text.includes(ENEMIES[g.kind].name))).toBe(true);
  });

  it('answers with checked commands', async () => {
    const { a } = setup(fakeClient('{"speaker":"rook","cue":"dry","text":"Upgrading the Lance.","commands":[{"cmd":"upgrade","which":"id","id":3},{"cmd":"sell","which":"id","id":1}]}'));
    expect(await a.ask('upgrade the lance', makeDigest())).toEqual({ speaker: 'rook', cue: 'dry', text: 'Upgrading the Lance.', commands: [{ cmd: 'upgrade', which: 'id', id: 3 }] });
  });
  it('does not confirm an order it cannot carry out', async () => {
    const { a } = setup(fakeClient('{"speaker":"rook","text":"One Quake, coming up.","commands":[{"cmd":"build","tower":"quake"}]}'));
    const r = await a.ask('build a quake', makeDigest());
    expect(r.commands).toEqual([]);
    expect(r.text).toMatch(/cannot do that.*not available/);
  });
  it('does not turn a vague "on it" into a sale or advice into a building', async () => {
    const say = (text: string): Advisor => setup(fakeClient(JSON.stringify({ speaker: 'vesta', text, commands: [] }))).a;
    const digest = makeDigest({ selectedTowerId: 3 });
    expect((await say('On it, Warden.').ask('Take down that Husk!', digest)).commands).toEqual([]);
    // "This one" with a tower selected is the order in so many words: it is carried out on the Warden's word (the tester's finding).
    expect((await say('On it, Warden.').ask('Sell this one', digest))).toEqual({ speaker: 'vesta', text: 'On it, Warden.', commands: [{ cmd: 'sell', which: 'selected' }] });
    expect((await say('On it, Warden.').ask('Get rid of it', digest)).commands).toEqual([]);
    expect((await say('Selling the Lance.').ask('Sell this one', digest)).commands).toEqual([{ cmd: 'sell', which: 'selected' }]);
    expect((await say('Placing it by the east gate would cover the bend.').ask('Where would you put a Sentry?', digest)).commands).toEqual([]);
    const off = setup(fakeClient(null, { llm: false })).a;
    for (const q of ['Take down that Husk!', 'What would you sell?', 'Never sell the Lance']) expect((await off.ask(q, digest)).commands, q).toEqual([]);
  });
  it('answers reflex orders without waiting for the model', async () => {
    const client = fakeClient('{}');
    expect((await setup(client).a.ask('pause', makeDigest())).commands).toEqual([{ cmd: 'pause' }]);
    expect(await setup(client).a.ask('Show me the Lance', makeDigest())).toEqual({ speaker: 'vesta', text: 'On your screen, Warden.', commands: [{ cmd: 'focus', what: 'tower', id: 3 }] });
    expect((await setup(client).a.ask('Show me the Javelin', makeDigest())).text).toBe('I cannot do that, Warden: we have no Javelin.');
    expect(client.calls).toHaveLength(0);
  });

  /** A model that answers each message in turn; `replies` are reply objects or raw text. */
  const scripted = (replies: (object | string)[]) => {
    let i = 0;
    return fakeClient(() => { const r = replies[i++] ?? { speaker: 'vesta', text: 'Yes, Warden.', commands: [] }; return typeof r === 'string' ? r : JSON.stringify(r); });
  };
  /** The earlier exchanges as the last request replayed them. */
  const replayed = (client: ReturnType<typeof fakeClient>): { q: string; a: { speaker: string; text: string; commands: unknown[] } }[] => {
    const m = client.calls.at(-1)!.messages.slice(2, -1);
    return m.filter((x) => x.role === 'user').map((x, i) => ({ q: x.content.replace(/^WARDEN: /, ''), a: JSON.parse(m[2 * i + 1].content) as { speaker: string; text: string; commands: unknown[] } }));
  };

  it('replays earlier exchanges as they were answered: who spoke, and the commands that went to the game', async () => {
    const client = scripted([
      { speaker: 'rook', cue: 'dry', text: 'One Rail, three hundred flux.', commands: [{ cmd: 'build', tower: 'rail', near: 'North gate' }, { cmd: 'sell', which: 'id', id: 1 }] },
      { speaker: 'rook', text: 'One Quake, coming up.', commands: [{ cmd: 'build', tower: 'quake' }] },
      { speaker: 'vesta', text: 'Nine cores at the Hearth.', commands: [] },
    ]);
    const { a } = setup(client);
    await a.ask('Build a Rail by the north gate', makeDigest());
    await a.ask('Build a Quake', makeDigest());
    await a.ask('How many cores are left?', makeDigest());
    expect(replayed(client)).toEqual([
      // the sale was not asked for and never reached the game
      { q: 'Build a Rail by the north gate', a: { speaker: 'rook', text: 'One Rail, three hundred flux.', commands: [{ cmd: 'build', tower: 'rail', near: 'north gate' }] } },
      // refused: what was said in its place, by the one who had answered
      { q: 'Build a Quake', a: { speaker: 'rook', text: 'I cannot do that, Warden: a Quake is not available here.', commands: [] } },
    ]);
    // Orders that never reach the model are remembered as well, and only the last three exchanges.
    await a.ask('pause', makeDigest());
    a.setUseLlm(false);
    await a.ask('upgrade the lance', makeDigest());
    a.setUseLlm(true);
    await a.ask('And now?', makeDigest());
    expect(replayed(client)).toEqual([
      { q: 'How many cores are left?', a: { speaker: 'vesta', text: 'Nine cores at the Hearth.', commands: [] } },
      { q: 'pause', a: { speaker: 'vesta', text: 'Holding, Warden.', commands: [{ cmd: 'pause' }] } },
      { q: 'upgrade the lance', a: { speaker: 'vesta', text: 'Upgrading the Lance, Warden.', commands: [{ cmd: 'upgrade', which: 'kind', tower: 'lance' }] } },
    ]);
  });
  it('remembers what the game made of an answer, and nothing from before a restart or a rewind', async () => {
    const client = scripted([{ speaker: 'vesta', text: 'Recall pulse away.', commands: [{ cmd: 'ability', ability: 'recall_pulse' }] }]);
    const { a } = setup(client);
    const reply = await a.ask('Fire the recall pulse', makeDigest());
    a.amend(reply, 'I could not do that, Warden: there are no loose cores to recall.', []);
    await a.ask('Why not?', makeDigest());
    expect(replayed(client)).toEqual([{ q: 'Fire the recall pulse', a: { speaker: 'vesta', text: 'I could not do that, Warden: there are no loose cores to recall.', commands: [] } }]);
    a.forget();
    await a.ask('And now?', makeDigest());
    expect(replayed(client)).toEqual([]);
    // An answer that arrives after a restart, or after a rewind, belongs to a battle that is gone.
    for (const gone of ['reset', 'forget'] as const) {
      let release: (s: string) => void = () => undefined;
      const slowClient = fakeClient(() => new Promise<string>((r) => { release = r; }));
      const slow = setup(slowClient).a;
      const late = slow.ask('Build a Rail', makeDigest());
      await tick();
      slow[gone]();
      release('{"speaker":"rook","text":"One Rail.","commands":[{"cmd":"build","tower":"rail"}]}');
      expect((await late).commands).toEqual([{ cmd: 'build', tower: 'rail' }]);
      const next = slow.ask('And now?', makeDigest());
      await tick();
      release('{"speaker":"vesta","text":"Quiet.","commands":[]}');
      await next;
      expect(replayed(slowClient), gone).toEqual([]);
    }
  });
  it('does not let the reply speak for commands that were cut', async () => {
    const d = makeDigest();
    const all = d.towers.map((t) => ({ cmd: 'sell', which: 'id', id: t.id }));
    const { a } = setup(fakeClient(JSON.stringify({ speaker: 'rook', text: 'Every tower sold, Warden. The field is bare.', commands: all })));
    const r = await a.ask('Scrap the whole lot, one after the other', d);
    expect(r.commands).toHaveLength(4);
    expect(r.text).toBe('Selling 2 Sentries by the north gate. Selling the Lance north of the Hearth. Selling the Scorch by the east gate, Warden. The rest will have to wait: I can take 4 orders at a time.');
  });
  const say = (text: string, commands: unknown[] = [], speaker = 'rook'): Advisor => setup(fakeClient(JSON.stringify({ speaker, text, commands }))).a;

  it('carries out an order in plain words that the model only talked about, in the game\'s own words', async () => {
    const d = makeDigest();
    const build = { speaker: 'rook', text: 'Building a Sentry near the Hearth, Warden.', commands: [{ cmd: 'build', tower: 'sentry', near: 'hearth' }] };
    // As good as a yes, a "your call", and a refusal for a reason that is not true (there are 340 flux): the Warden's words stand.
    for (const text of ['One hundred flux for a Sentry by the Hearth. It will fire on the Wisps.', 'One hundred flux. Spend it and we have two guns there. Your call, Warden.', 'We cannot afford it, Warden. We have forty flux.']) {
      expect(await say(text).ask('Build a Sentry by the Hearth', d), text).toEqual(build);
    }
    // Commands that cannot be used as they stand count as none.
    expect(await say('Sentry placed by the Hearth.', [{ cmd: 'construct', what: 'sentry' }]).ask('Build a Sentry by the Hearth', d)).toEqual(build);
    expect((await say('Lance upgraded. It will bite harder now.', [{ cmd: 'upgrade', which: 'id', id: 9 }]).ask('Upgrade the Lance', d)).commands).toEqual([{ cmd: 'upgrade', which: 'kind', tower: 'lance' }]);
    // A plain yes at the start keeps its own words, as before.
    expect(await say('Done. One hundred flux, well spent.').ask('Build a Sentry by the Hearth', d)).toEqual({ ...build, text: 'Done. One hundred flux, well spent.' });
    // What cannot be done is refused with the true reason, whatever the model said.
    expect(await say('Quake placed by the north gate. The ground will shake.').ask('Build a Quake by the north gate', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: a Quake is not available here.', commands: [] });
    expect((await say('Rail is up by the north gate.').ask('Build a Rail by the north gate', makeDigest({ flux: 40 }))).text).toBe('I cannot do that, Warden: a Rail costs 300 flux and we have 40.');
    expect((await say('Camera on the Javelin.').ask('Show me the Javelin tower', d)).text).toBe('I cannot do that, Warden: we have no Javelin.');
    // An order without a verb, and two orders in one message.
    expect(await say('Two hundred flux spent, both Sentries placed by the Hearth.').ask('Two Sentries by the Hearth', d)).toEqual({ speaker: 'rook', text: 'Building 2 Sentries near the Hearth, Warden.', commands: [build.commands[0], build.commands[0]] });
    expect(await say('Rail going up, Lance upgraded.').ask('Build a Rail by the north gate and upgrade the Lance', makeDigest({ flux: 900 }))).toEqual({
      speaker: 'rook', text: 'Building a Rail near the north gate. Upgrading the Lance, Warden.', commands: [{ cmd: 'build', tower: 'rail', near: 'north gate' }, { cmd: 'upgrade', which: 'kind', tower: 'lance' }],
    });
  });
  it('builds nothing when the Warden speaks of a tower that stands, and the model has declined or asked', async () => {
    const d = makeDigest({ flux: 2500 });
    // The tester's sentences, with what the model answered. Each of these bought a tower.
    for (const [q, text] of [
      ['make the lance shoot the boss first', 'There is no boss on this wave, Warden. I cannot set that focus.'],
      ['can you make the scorch reach further?', 'Not without an upgrade. Say the word and I will spend it.'],
      ['ROOK, make the Lance aim at the ones carrying cores', 'The Lance can fire, but there are no carriers on the field right now. Nothing to aim at yet.'],
      ['Can you make the Scorch target the thieves first?', 'The Scorch fires at whatever is closest. No priority mode on flame.'],
      ['Make sure the Scorch is firing', 'The Scorch is active and firing. Nothing to do but watch it burn them.'],
      ['Put the Scorch closer to the gate', 'Cannot shift towers on this hardware, Warden. They are bolted down once placed.'],
      ['Make the Scorch hit harder', 'Which Scorch, Warden? We have two of them. Name one and I will upgrade it.'],
      ['Add some armour to the Scorch', 'I do not have an armour upgrade for the Scorches, Warden. They take flame upgrades only.'],
      ['put the Lance on first target', 'No targeting mode command available from here, Warden.'],
    ]) expect(await say(text).ask(q, d), q).toEqual({ speaker: 'rook', text, commands: [] });
    // A wish without its place may be a remark: the model's question stands and nothing is built. What it says is done does not stand.
    expect(await say('Agreed, Warden. Where shall I put it?').ask('We need another Lance', d)).toEqual({ speaker: 'rook', text: 'Agreed, Warden. Where shall I put it?', commands: [] });
    const where = 'Another Lance, two hundred and twenty flux. Where do you want it placed, Warden?';
    expect(await say(where).ask('We need another Lance', d)).toEqual({ speaker: 'rook', text: where, commands: [] });
    expect(await say('Lance placed by the north gate.').ask('We need another Lance', d)).toEqual({ speaker: 'rook', text: 'Nothing was done, Warden. I can build, upgrade and sell towers, fire an ability, call a wave or show you a place.', commands: [] });
    expect((await say('One hundred and fifty flux. It will burn well there.').ask('ROOK, I want a Scorch at the Hearth', d)).commands).toEqual([{ cmd: 'build', tower: 'scorch', near: 'hearth' }]);
    // The model understood a sale where the Warden did not say one: nothing is sold, nothing is built, and the reply does not say "sold".
    expect(await say('Sold. The Sentry is gone from the field.', [{ cmd: 'sell', which: 'id', id: 1 }]).ask('Drop the Sentry', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: I sell nothing unless you say sell.', commands: [] });
    // Nor without a model.
    const off = setup(fakeClient(null, { llm: false })).a;
    for (const q of ['make the lance shoot the boss first', 'Make sure the Scorch is firing', 'Drop the Sentry', 'Add some armour to the Scorch']) expect((await off.ask(q, d)).commands, q).toEqual([]);
  });
  it('builds the tower ordered beside the tower named, and asks which one where they stand at two places', async () => {
    const d = makeDigest({ flux: 2500 }); // Scorches by the east gate and by the north gate, one Lance
    expect(await say('Three hundred flux, and it will reach farther than anything we have.').ask('Build a Rail near the Lance', d)).toEqual({ speaker: 'rook', text: 'Building a Rail near the Lance, Warden.', commands: [{ cmd: 'build', tower: 'rail', near: 'lance' }] });
    // The model's own question stands; a Scorch is not built in place of the Javelin.
    expect(await say('Which Scorch, Warden? There are two on the field.').ask('Put a Javelin beside the Scorch', d)).toEqual({ speaker: 'rook', text: 'Which Scorch, Warden? There are two on the field.', commands: [] });
    expect(await say('Rail costs three hundred flux. Long-range armour-piercing shots.').ask('Can you put a Rail beside the Scorch?', d)).toEqual({ speaker: 'rook', text: 'Which Scorch shall I build beside, Warden? The one by the east gate, or the one by the north gate?', commands: [] });
    // The model's command for it is asked about in the same way, and two Sentries at one gate are one place.
    expect((await say('Javelin placed beside the Scorch.', [{ cmd: 'build', tower: 'javelin', near: 'Scorch' }]).ask('Put a Javelin beside the Scorch', d)).text).toMatch(/^Which Scorch shall I build beside, Warden\?/);
    expect((await say('Lance is up beside the Sentries.', [{ cmd: 'build', tower: 'lance', near: 'sentry' }]).ask('Put a Lance near the Sentry', d)).commands).toEqual([{ cmd: 'build', tower: 'lance', near: 'sentry' }]);
  });
  it('asks which tower where an order could mean two, and chooses none', async () => {
    const d = makeDigest(); // two Sentries at the north gate, a Scorch there and one at the east gate, one Lance
    const which = { speaker: 'rook', text: 'Which Sentry shall I upgrade, Warden? We have 2. Select one and say: upgrade this one.', commands: [] };
    const kind = [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }];
    expect(await say('One hundred and twenty flux. It will hit harder.').ask('Upgrade the Sentry', d)).toEqual(which);
    expect(await say('Both Sentries upgraded. Two hundred and forty flux.', kind).ask('Upgrade the Sentry', d)).toEqual(which);
    // Towers that stand at different places are named by them.
    expect((await say('Scorch upgraded.', [{ cmd: 'upgrade', which: 'kind', tower: 'scorch' }]).ask('Upgrade the Scorch', makeDigest({ towers: d.towers.map((t) => ({ ...t, level: 0 })) }))).text)
      .toBe('Which Scorch shall I upgrade, Warden? The one by the east gate, or the one by the north gate?');
    // The model's own question stands.
    expect(await say('Which one, Warden? We have two.').ask('Upgrade the Sentry', d)).toEqual({ speaker: 'rook', text: 'Which one, Warden? We have two.', commands: [] });
    expect(await say('Which one, Warden? We have two.', kind).ask('Upgrade the Sentry', d)).toEqual({ speaker: 'rook', text: 'Which one, Warden? We have two.', commands: [] });
    // "Them" says several, for an upgrade: the model's command for the kind stands (seen in the page: the game asked which Scorch).
    const them = [{ cmd: 'upgrade', which: 'kind', tower: 'scorch' }];
    expect(await say('Both Scorches upgraded.', them).ask('upgrade them', makeDigest({ flux: 2500, towers: d.towers.map((t) => ({ ...t, level: 0 })) }))).toEqual({ speaker: 'rook', text: 'Both Scorches upgraded.', commands: them });
    expect(describeCommand({ cmd: 'upgrade', which: 'kind', tower: 'scorch' }, d, 'upgrade them')).toBe('Upgrading the Scorches');
    // A sale is not widened like that: which Scorch is asked.
    expect((await say('Both Scorches sold.', [{ cmd: 'sell', which: 'kind', tower: 'scorch' }]).ask('sell them', d)).text).toMatch(/^Which Scorch shall I sell, Warden\?/);
    // Several were named, or the place says which: no question.
    expect(await say('Both Sentries upgraded.', kind).ask('Upgrade the Sentries', makeDigest({ flux: 2500 }))).toEqual({ speaker: 'rook', text: 'Both Sentries upgraded.', commands: kind });
    expect(await say('Scorch upgraded.', [{ cmd: 'upgrade', which: 'kind', tower: 'scorch' }]).ask('Upgrade the Scorch by the east gate', d)).toEqual({ speaker: 'rook', text: 'Upgrading the Scorch by the east gate, Warden.', commands: [{ cmd: 'upgrade', which: 'id', id: 4 }] });
    expect((await say('Scorch upgraded.', [{ cmd: 'upgrade', which: 'id', id: 5 }]).ask('Upgrade the Scorch', d)).commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 5 }]);
    // "One of the Sentries" leaves the choice to us as well: the command for the kind stands, and it is for one of them.
    const sellOne = [{ cmd: 'sell', which: 'kind', tower: 'sentry' }];
    expect(await say('Done. Freed up some flux from that Sentry.', sellOne).ask('Sell one of the Sentries', d)).toEqual({ speaker: 'rook', text: 'Done. Freed up some flux from that Sentry.', commands: sellOne });
    expect(describeCommand({ cmd: 'sell', which: 'kind', tower: 'sentry' }, d, 'Sell one of the Sentries')).toBe('Selling the Sentry');
    // "A Sentry" leaves the choice to us, and a Sentry that is fully upgraded cannot be the one meant.
    expect((await say('Sentry upgraded.', kind).ask('Upgrade a Sentry', d)).commands).toEqual(kind);
    const oneLeft = makeDigest({ towers: d.towers.map((t) => (t.id === 1 ? { ...t, level: 2, upgradeCost: null } : t)) });
    expect((await say('Sentry upgraded.', kind).ask('Upgrade the Sentry', oneLeft)).commands).toEqual(kind);
    // Where the check itself would have to ask, the model's question stands; a claim does not.
    expect((await say('Which one, Warden? Name it or select it.').ask('Upgrade it', d)).text).toBe('Which one, Warden? Name it or select it.');
    expect(await say('Upgraded. It will bite harder now.').ask('Upgrade it', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: no tower is selected.', commands: [] });
    expect(await say('That strips us bare. Are you certain, Warden?').ask('Sell everything', d)).toEqual({ speaker: 'rook', text: 'That strips us bare. Are you certain, Warden?', commands: [] });
    expect((await say('Every tower sold. We start from nothing.').ask('Sell everything', d)).text).toBe('I cannot do that, Warden: I will not sell everything at once.');
  });
  it('carries out the half of an order that is clear, and asks about the other', async () => {
    const d = makeDigest({ flux: 2500, towers: makeDigest().towers.map((t) => ({ ...t, level: 0 })) });
    const both = [{ cmd: 'build', tower: 'rail', near: 'north gate' }, { cmd: 'upgrade', which: 'kind', tower: 'scorch' }];
    // The tester's case: this was refused whole with "we have no Rail", or the upgrade was done and the Rail dropped.
    expect(await say('Rail is up at the north gate. Scorch upgraded.', both).ask('Build a Rail by the north gate and upgrade the Scorch', d)).toEqual({
      speaker: 'rook', text: 'Building a Rail near the north gate, Warden. Which Scorch shall I upgrade? The one by the east gate, or the one by the north gate?', commands: [{ cmd: 'build', tower: 'rail', near: 'north gate' }],
    });
    // The model sent the half that is clear and asked about the other itself: its question stands (seen in the page, cut off).
    const asks = 'Rail is up by the north gate. Which Scorch are we upgrading, the one by the east gate or the one by the north gate?';
    expect(await say(asks, [both[0]]).ask('Build a Rail by the north gate and upgrade the Scorch', d)).toEqual({ speaker: 'rook', text: asks, commands: [both[0]] });
    // With one tower of the kind there is nothing to ask: the model's reply stands as it is.
    const lance = [{ cmd: 'build', tower: 'rail', near: 'north gate' }, { cmd: 'upgrade', which: 'kind', tower: 'lance' }];
    expect(await say('Rail is up at the north gate. Lance upgraded.', lance).ask('Build a Rail by the north gate and upgrade the Lance', d)).toEqual({ speaker: 'rook', text: 'Rail is up at the north gate. Lance upgraded.', commands: lance });
    // "The Scorch" is one Scorch, also when the model sends an upgrade for each by its number.
    const each = [{ cmd: 'build', tower: 'rail', near: 'north gate' }, { cmd: 'upgrade', which: 'id', id: 4 }, { cmd: 'upgrade', which: 'id', id: 5 }];
    expect(await say('Rail going up. Both Scorches upgraded.', each).ask('Build a Rail by the north gate and upgrade the Scorch', d)).toEqual({
      speaker: 'rook', text: 'Building a Rail near the north gate, Warden. Which Scorch shall I upgrade? The one by the east gate, or the one by the north gate?', commands: [each[0]],
    });
    for (const q of ['Upgrade the Scorch by the east gate and the Scorch by the north gate', 'Upgrade the Scorches', 'Upgrade both', 'Upgrade them']) {
      expect((await say('Both Scorches upgraded.', each.slice(1)).ask(q, d)).commands, q).toEqual(each.slice(1));
    }
  });
  it('goes by the tower the Warden points at or names, not by another the model chose', async () => {
    const d = makeDigest({ flux: 2500 });
    // "This one" is the tower that is selected, whatever the talk was about a moment ago.
    const picked = makeDigest({ selectedTowerId: 2 });
    expect(await say('Scorch upgraded. It will burn hotter now.', [{ cmd: 'upgrade', which: 'id', id: 5, tower: 'scorch' }]).ask('Upgrade this one', picked)).toEqual({ speaker: 'rook', text: 'Upgrading the Sentry by the north gate, Warden.', commands: [{ cmd: 'upgrade', which: 'selected' }] });
    expect((await say('Scorch upgraded.', [{ cmd: 'upgrade', which: 'id', id: 5 }]).ask('Upgrade this one, before the wave is here', picked)).commands).toEqual([{ cmd: 'upgrade', which: 'selected' }]);
    expect((await say('Sentry upgraded.', [{ cmd: 'upgrade', which: 'id', id: 2 }]).ask('Upgrade this one', picked)).text).toBe('Sentry upgraded.');
    expect((await say('Scorch upgraded.', [{ cmd: 'upgrade', which: 'id', id: 5 }]).ask('Upgrade it', picked)).commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 5 }]);
    // "This one" with no tower selected points at nothing: the model's choice of a tower is not sold or upgraded in its place (seen
    // with the real model: the Scorch by the Hearth was sold). Its question stands, a claim does not.
    const none = makeDigest({ flux: 2500 });
    const unselected = { speaker: 'rook', text: 'I cannot do that, Warden: no tower is selected.', commands: [] };
    expect(await say('The Scorch by the east gate is gone. Salvaged what I could.', [{ cmd: 'sell', which: 'id', id: 4 }]).ask('Sell this one', none)).toEqual(unselected);
    expect(await say('Scorch upgraded.', [{ cmd: 'upgrade', which: 'id', id: 5 }]).ask('Upgrade this one', none)).toEqual(unselected);
    expect(await say('Selling it now.', [{ cmd: 'sell', which: 'id', id: 4 }]).ask('Sell this one, before the wave is here', none)).toEqual(unselected);
    expect(await say('Which one, Warden? Nothing is selected.', [{ cmd: 'sell', which: 'id', id: 4 }]).ask('Sell this one', none)).toEqual({ speaker: 'rook', text: 'Which one, Warden? Nothing is selected.', commands: [] });
    // "Not this one" does not point at the tower that is selected: the model's command for another stands.
    expect((await say('The Lance, then. Upgrading it.', [{ cmd: 'upgrade', which: 'id', id: 3 }]).ask('Not this one', picked)).commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 3 }]);
    // "That one by the east gate" is not the tower that is selected: the model's command for the tower there stands. The tester's cases.
    const other = makeDigest({ flux: 2500, selectedTowerId: 1 });
    expect(await say('The Scorch at the east gate is gone. Sold.', [{ cmd: 'sell', which: 'id', id: 4 }]).ask('Sell that one by the east gate', other)).toEqual({ speaker: 'rook', text: 'The Scorch at the east gate is gone. Sold.', commands: [{ cmd: 'sell', which: 'id', id: 4 }] });
    expect(await say('Upgrading the Scorch at the east gate.', [{ cmd: 'upgrade', which: 'id', id: 4, tower: 'scorch' }]).ask('Upgrade that tower at the east gate', other)).toEqual({ speaker: 'rook', text: 'Upgrading the Scorch at the east gate.', commands: [{ cmd: 'upgrade', which: 'id', id: 4 }] });
    const asked = 'Which one, Warden? There are two Sentries and a Scorch by the north gate.';
    expect(await say(asked).ask('upgrade that one by the north gate', makeDigest({ flux: 2500, selectedTowerId: 3 }))).toEqual({ speaker: 'rook', text: asked, commands: [] });
    expect(await say('Done, Warden.', [{ cmd: 'sell', which: 'id', id: 5, tower: 'scorch' }]).ask('Sell that one you just built', makeDigest({ selectedTowerId: 2 }))).toEqual({ speaker: 'rook', text: 'Done, Warden.', commands: [{ cmd: 'sell', which: 'id', id: 5 }] });
    expect(await say('It has not even fired yet. Selling it now.', [{ cmd: 'sell', which: 'kind', id: 5, tower: 'scorch' }]).ask('Sell that one you just built', makeDigest({ selectedTowerId: 2 }))).toEqual({ speaker: 'rook', text: 'It has not even fired yet. Selling it now.', commands: [{ cmd: 'sell', which: 'id', id: 5 }] });
    // The tower named with its place is that one: a command for another gives way, and where no such tower stands, no other is touched.
    expect(await say('Upgraded. That Scorch burns hotter.', [{ cmd: 'upgrade', which: 'id', id: 5 }]).ask('Upgrade the Scorch by the east gate', d)).toEqual({ speaker: 'rook', text: 'Upgrading the Scorch by the east gate, Warden.', commands: [{ cmd: 'upgrade', which: 'id', id: 4 }] });
    // A sale is not moved from one tower to another on the game's reading alone: neither is sold until the Warden has said it again.
    for (const [q, digest, text] of [
      ['Sell the Scorch by the east gate', d, 'Shall I sell the Scorch by the east gate, Warden? Say it once more to confirm.'],
      ['sell this one', makeDigest({ selectedTowerId: 4 }), 'Shall I sell the Scorch by the east gate, Warden? Say it once more to confirm.'],
      ['Sell this one, before the wave is here', makeDigest({ selectedTowerId: 4 }), 'Shall I sell the Scorch by the east gate, Warden? Say it once more to confirm.'],
    ] as const) {
      const other = { speaker: 'rook', text: 'Sold. That Scorch is gone.', commands: [{ cmd: 'sell', which: 'id', id: 5 }] };
      const a = setup(scripted([other, other])).a;
      expect(await a.ask(q, digest), q).toEqual({ speaker: 'rook', text, commands: [] });
      expect((await a.ask(q, digest)).commands, q).toEqual([q === 'Sell the Scorch by the east gate' ? { cmd: 'sell', which: 'id', id: 4 } : { cmd: 'sell', which: 'selected' }]);
    }
    expect(await say('Sold. One Sentry fewer.', [{ cmd: 'sell', which: 'id', id: 2 }]).ask('Sell the Sentry by the Hearth', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: there is no Sentry by the Hearth.', commands: [] });
    // "It" is not the tower that is selected: after an order about the Lance, the selected Sentry is not upgraded in its place (the
    // tester's case), and where the model says it is done, the reason names the tower that the words could point at.
    const sel = makeDigest({ flux: 2500, selectedTowerId: 2 });
    expect(await say('That Lance is at its limit, Warden.').ask('upgrade it again', sel)).toEqual({ speaker: 'rook', text: 'That Lance is at its limit, Warden.', commands: [] });
    const full = 'Lance is already fully upgraded, Warden. Nothing left to bolt on. It is as sharp as it gets.';
    expect(await say(full).ask('upgrade it again', sel)).toEqual({ speaker: 'rook', text: full, commands: [] });
    const maxed = makeDigest({ selectedTowerId: 1, towers: makeDigest().towers.map((t) => (t.id === 1 ? { ...t, level: 2, upgradeCost: null } : t)) });
    expect((await say('Upgraded. It will bite harder now.').ask('upgrade it again', maxed)).text).toBe('I cannot do that, Warden: the Sentry by the north gate is fully upgraded.');
    expect((await say('Upgraded. It will bite harder now.').ask('upgrade it again', sel)).text).toBe('Nothing was done, Warden. I can build, upgrade and sell towers, fire an ability, call a wave or show you a place.');
  });
  it('does not let a reply stand that speaks of another deed or another tower than the one carried out', async () => {
    const d = makeDigest({ flux: 2500 });
    // The tester's five. The words named the Scorch and the Sentry was sold:
    expect(await say('Done. The Scorch by the Hearth is gone.', [{ cmd: 'sell', which: 'selected' }]).ask('sell this one', makeDigest({ selectedTowerId: 2 }))).toEqual({ speaker: 'rook', text: 'Selling the Sentry by the north gate, Warden.', commands: [{ cmd: 'sell', which: 'selected' }] });
    // a look at the tower was sent for an order there is no command for. The view is not moved in its place, and whatever the
    // model wrote about it does not stand:
    const nothing = 'Nothing was done, Warden. I can build, upgrade and sell towers, fire an ability, call a wave or show you a place.';
    for (const [q, text, id] of [
      ['Make the Sentry shoot the strongest first', 'Targeting priority set to strongest first on that Sentry.', 1], ['put the Lance on first target', 'The Lance is set to first target, Warden.', 3],
      ['Make the Sentry shoot the strongest first', 'Targeting priority adjusted. The Sentry will favour the strongest threat it can find.', 1],
    ] as const) {
      expect(await say(text, [{ cmd: 'focus', what: 'tower', id: String(id) }]).ask(q, d), q).toEqual({ speaker: 'rook', text: nothing, commands: [] });
    }
    // (in the page this one was refused with "there is no threat in sight", or moved the view to an enemy)
    expect(await say('No boss is present. I have set focus on the current threat instead.', [{ cmd: 'focus', what: 'threat', id: 'gate A' }]).ask('make the lance shoot the boss first', d)).toEqual({ speaker: 'rook', text: nothing, commands: [] });
    // An order in so many words that got only a look is carried out as it reads.
    expect(await say('Here is the Hearth, Warden.', [{ cmd: 'focus', what: 'hearth' }]).ask('Build a Sentry by the Hearth', d)).toEqual({ speaker: 'rook', text: 'Building a Sentry near the Hearth, Warden.', commands: [{ cmd: 'build', tower: 'sentry', near: 'hearth' }] });
    // An order to look keeps its look. A remark gets none, and its answer stands.
    expect((await say('The Lance has twelve kills.', [{ cmd: 'focus', what: 'tower', id: 3 }]).ask('Show me what the Lance is doing', d)).commands).toEqual([{ cmd: 'focus', what: 'tower', id: 3 }]);
    expect(await say('It is the Lance that carries us.', [{ cmd: 'focus', what: 'tower', id: 3 }]).ask('The Lance is doing well', d)).toEqual({ speaker: 'rook', text: 'It is the Lance that carries us.', commands: [] });
    // a sale that was not asked for was dropped without a word, and a second Sentry built:
    expect(await say('Understood, Warden. Selling and rebuilding.', [{ cmd: 'sell', which: 'id', id: 1, tower: 'sentry' }, { cmd: 'build', tower: 'sentry', near: 'hearth' }]).ask('Place the Sentry somewhere better', d))
      .toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: a tower cannot be moved, only sold and built again.', commands: [] });
    // and a Sentry was built somewhere else than the place that was named.
    expect(await say('Done. Sentry placed on the left side.', [{ cmd: 'build', tower: 'sentry', near: 'left side' }]).ask('Put a Sentry on the left side', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: I do not know that place.', commands: [] });
    // Half of what the reply says is done: the game says which half.
    expect((await say('Sentry upgraded, Scorch sold.', [{ cmd: 'upgrade', which: 'id', id: 2 }]).ask('Upgrade the Sentry by the gate and get us some flux', d)).text).toBe('Upgrading the Sentry by the north gate, Warden.');
    // No command at all, for an order the game cannot read by itself: the reply must not say it is done.
    expect(await say('Targeting priority set to strongest first on that Sentry. Done, Warden.').ask('Make the Sentry shoot the strongest first', d)).toEqual({ speaker: 'rook', text: nothing, commands: [] });
    expect((await say('Focusing on the north gate. That is where they got through.').ask('show me the leak', d)).text).toBe(nothing);
    expect((await say('Cancelled. The upgrade will not proceed.').ask('cancel that', d)).text).toBe(nothing);
    // What the model declines in its own words stands.
    expect((await say('There is nothing to undo, Warden. No order was carried out.').ask('Undo that', d)).text).toBe('There is nothing to undo, Warden. No order was carried out.');
    // The reply says it cannot, and the command for it runs: the game says what is done.
    expect((await say('Sentry by the Hearth is up. The Lance is still under construction, so I cannot upgrade it yet.', [{ cmd: 'build', tower: 'sentry', near: 'hearth' }, { cmd: 'upgrade', which: 'id', id: 3 }]).ask('Build a Sentry by the Hearth and upgrade the Lance', d)).text)
      .toBe('Building a Sentry near the Hearth. Upgrading the Lance north of the Hearth, Warden.');
    // A reply that fits what is done stands, and so does an answer to a question that comes with a look.
    expect((await say('Sold. We are down to one Sentry there.', [{ cmd: 'sell', which: 'selected' }]).ask('sell this one', makeDigest({ selectedTowerId: 2 }))).text).toBe('Sold. We are down to one Sentry there.');
    expect(await say('By the east gate, Warden. It is upgraded and has not fired.', [{ cmd: 'focus', what: 'tower', id: 4 }]).ask('Where is the Scorch?', d)).toEqual({ speaker: 'rook', text: 'By the east gate, Warden. It is upgraded and has not fired.', commands: [{ cmd: 'focus', what: 'tower', id: 4 }] });
  });
  it('builds nothing elsewhere when the place named is not on the map', async () => {
    const d = makeDigest(); // a north gate and an east gate
    expect(await say('Sentry placed by the south gate. One hundred flux.').ask('Build a Sentry by the south gate', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: I do not know that place.', commands: [] });
    expect(await say('There is no south gate, Warden. North or east?').ask('Build a Sentry by the south gate', d)).toEqual({ speaker: 'rook', text: 'There is no south gate, Warden. North or east?', commands: [] });
    expect((await say('One hundred flux. It will hold.').ask('Build a Sentry near the Javelin', d)).text).toMatch(/do not know that place/);
    expect((await say('One hundred flux. It will hold.').ask('Build a Sentry near the Lance', d)).commands).toEqual([{ cmd: 'build', tower: 'sentry', near: 'lance' }]);
  });
  it('sells one tower on the Warden\'s plain words, and asks first where the model read them otherwise or put the sale to the Warden', async () => {
    const d = makeDigest();
    const sold = [{ cmd: 'sell', which: 'kind', tower: 'lance' }];
    expect((await say('Selling the Lance.').ask('Sell the Lance', d)).commands).toEqual(sold);
    // The model spoke of the sale and sent nothing, or a command that cannot be used: the Warden's words are carried out.
    for (const text of ['Lance is gone. Salvaged what flux I could.', 'Sold. Hardware recovered, flux returned.']) {
      expect(await say(text).ask('Sell the Lance', d), text).toEqual({ speaker: 'rook', text: 'Selling the Lance, Warden.', commands: sold });
    }
    expect((await say('Done.', [{ cmd: 'sell', which: 'id', id: 9 }]).ask('Sell the Lance', d)).commands).toEqual(sold);
    // So they are where the model did not understand a sale at all, declined it for a reason that is not so, or asked which tower
    // although the words say which (the tester's finding: 11 of 31 plain sales were asked back).
    expect(await say('On it, Warden.').ask('Sell the Lance', d)).toEqual({ speaker: 'rook', text: 'On it, Warden.', commands: sold });
    expect(await say('That Lance is still under construction. I cannot sell what is not yet built, Warden.').ask('Sell the Lance', d)).toEqual({ speaker: 'rook', text: 'Selling the Lance, Warden.', commands: sold });
    const picked = makeDigest({ selectedTowerId: 2 });
    const pointed = { speaker: 'rook', text: 'Selling the Sentry by the north gate, Warden.', commands: [{ cmd: 'sell', which: 'selected' }] };
    for (const text of ['Nothing is selected, Warden. Tell me which tower you mean.', 'I need a clearer pointer, Warden. Which tower are you selecting?', 'There is no tower selected, Warden. Select one and I will sell it.']) {
      expect(await say(text).ask('sell this one', picked), text).toEqual(pointed);
    }
    // The game asks, by the tower's name, where the model put the sale to the Warden,
    const confirm = { speaker: 'rook', text: 'Shall I sell the Lance, Warden? Say it once more to confirm.', commands: [] };
    expect(await say('That Lance is our best gun, Warden. Are you certain?').ask('Sell the Lance', d)).toEqual(confirm);
    // ("Your call" leaves it to the Warden as well; seen in the page: a Lance Mk III was sold on the game's reading)
    expect(await say('That is the Lance, Warden. Selling it leaves us blind to flyers from there. Your call.').ask('Sell the Lance', d)).toEqual(confirm);
    // where it spoke of another tower or sent a sale for one: its question would be about that tower, and its answer would sell it,
    const ask2 = { speaker: 'rook', text: 'Shall I sell the Sentry by the north gate, Warden? Say it once more to confirm.', commands: [] };
    expect(await say('You mean the Scorch we just placed. Confirm and I will sell it.').ask('sell this one', picked)).toEqual(ask2);
    expect(await say('The Scorch by the north gate is gone. Sold.', [{ cmd: 'sell', which: 'id', id: 5 }]).ask('sell this one', picked)).toEqual(ask2);
    // and where a part of the order cannot be done: a sale is all of what was asked or nothing, and the reason comes first.
    expect(await say('No Javelin in the tower list. The Lance is still there. Nothing done.').ask('sell the Lance and upgrade the Javelin', d))
      .toEqual({ speaker: 'rook', text: 'We have no Javelin. Shall I sell the Lance, Warden? Say it once more to confirm.', commands: [] });
    // Saying it again is enough,
    const again = { speaker: 'rook', text: 'Are you certain, Warden?', commands: [] };
    const twice = setup(scripted([again, again])).a;
    expect(await twice.ask('Sell the Lance', d)).toEqual(confirm);
    expect(await twice.ask('Sell the Lance', d)).toEqual({ speaker: 'rook', text: 'Selling the Lance, Warden.', commands: sold });
    // and the answer to the game's question sells the tower that was asked about, and no other.
    const yes = setup(scripted([{ speaker: 'rook', text: 'That is our last gun at that gate. Are you certain?', commands: [] }, { speaker: 'rook', text: 'Sold. The Scorch is gone.', commands: [{ cmd: 'sell', which: 'id', id: 5 }] }, { speaker: 'rook', text: 'Sold.', commands: [{ cmd: 'sell', which: 'id', id: 2 }] }])).a;
    expect(await yes.ask('sell this one', picked)).toEqual(ask2);
    expect(await yes.ask('Yes', picked)).toEqual(ask2);
    expect(await yes.ask('Yes, that one', picked)).toEqual({ speaker: 'rook', text: 'Sold.', commands: [{ cmd: 'sell', which: 'id', id: 2 }] });
    expect(await say('Which one, Warden? We have two.').ask('Sell the Scorch', d)).toMatchObject({ text: 'Which one, Warden? We have two.', commands: [] });
    // A sale for "the Scorch" when there are two: the Warden's words say which one, or the Warden is asked. Never the weaker one unasked.
    const anyScorch = [{ cmd: 'sell', which: 'kind', tower: 'scorch' }];
    expect(await say('Sold. That Scorch by the east gate is gone.', anyScorch).ask('Sell the Scorch by the east gate', d)).toEqual({ speaker: 'rook', text: 'Selling the Scorch by the east gate, Warden.', commands: [{ cmd: 'sell', which: 'id', id: 4 }] });
    const which = { speaker: 'rook', text: 'Which Scorch shall I sell, Warden? The one by the east gate, or the one by the north gate?', commands: [] };
    expect(await say('Sold. One Scorch fewer.', anyScorch).ask('Sell the Scorch', d)).toEqual(which);
    expect(await say('Scorch sold.').ask('Sell the Scorch', d)).toEqual(which);
    // A reply that says it is sold and ends on a question of another kind is not the model asking which (seen in the page).
    expect(await say('The Scorch by the Hearth is sold. It lasted about as long as it took me to feel smug. What next, Warden?', anyScorch).ask('Sell that Scorch', d)).toEqual(which);
    expect((await say('Both Sentries upgraded. Anything else, Warden?', [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }]).ask('Upgrade the Sentry', d)).text).toBe('Which Sentry shall I upgrade, Warden? We have 2. Select one and say: upgrade this one.');
    // The answer to that question is part of the order: the sale goes through, and "no" sells nothing.
    const sell4 = { speaker: 'rook', text: 'Sold. The Scorch by the east gate is gone.', commands: [{ cmd: 'sell', which: 'id', id: 4 }] };
    const answered = setup(scripted([{ speaker: 'rook', text: 'Scorch sold.', commands: [] }, sell4])).a;
    await answered.ask('Sell the Scorch', d);
    expect(await answered.ask('The one by the east gate', d)).toEqual(sell4);
    const declined = setup(scripted([{ speaker: 'rook', text: 'Scorch sold.', commands: [] }, sell4])).a;
    await declined.ask('Sell the Scorch', d);
    expect(await declined.ask('No', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: I sell nothing unless you say sell.', commands: [] });
    // Without the question before it, the same answer sells nothing and is not confirmed.
    expect(await say(sell4.text, sell4.commands).ask('The one by the east gate', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: I sell nothing unless you say sell.', commands: [] });
    // "The oldest one" is the tower built first of those that stand. A model that takes another for it does not get it sold (seen
    // in the page: the Javelin was sold, and the Mortar was older): the game asks, by the name of the tower the words mean.
    expect(await say('The Scorch by the east gate is the oldest remaining. Scrapping it now.', [{ cmd: 'sell', which: 'id', id: 4 }]).ask('scrap the oldest one', d))
      .toEqual({ speaker: 'rook', text: 'Shall I sell the Sentry by the north gate, Warden? Say it once more to confirm.', commands: [] });
    expect(await say('The oldest is the Sentry by the north gate. Scrapping it now.', [{ cmd: 'sell', which: 'id', id: 1 }]).ask('scrap the oldest one', d))
      .toEqual({ speaker: 'rook', text: 'The oldest is the Sentry by the north gate. Scrapping it now.', commands: [{ cmd: 'sell', which: 'id', id: 1 }] });
    // "That one you just built" is the tower built last, by the order in which they were built (the tester's case: never sold).
    expect(await say('Which Scorch, Warden? We have two.').ask('Sell that one you just built', d)).toEqual({ speaker: 'rook', text: 'Selling the Scorch by the north gate, Warden.', commands: [{ cmd: 'sell', which: 'id', id: 5 }] });
    expect((await say('Lance upgraded.').ask('Upgrade the Lance we just built', d)).commands).toEqual([{ cmd: 'upgrade', which: 'id', id: 3 }]);
  });
  it('does not sell on a remark about selling, and asks instead', async () => {
    const d = makeDigest();
    const sell3 = { speaker: 'rook', text: 'Sold. The Lance is gone.', commands: [{ cmd: 'sell', which: 'id', id: 3 }] };
    const confirm = { speaker: 'rook', text: 'Shall I sell the Lance north of the Hearth, Warden? Say it once more to confirm.', commands: [] };
    // The tester's sentences: each sold a tower once the model sent the sale.
    for (const q of ['I would sell the Lance if I were you', 'we may have to sell the Lance', 'I might sell the Lance later', 'maybe we sell the Lance', 'we could sell the Lance', 'We should sell the Lance', 'I am thinking of selling the Lance, or should we sell the Scorch']) {
      expect(hedgedSale(q) || isQuestion(q), q).toBe(true);
      expect((await say(sell3.text, sell3.commands).ask(q, d)).commands, q).toEqual([]);
    }
    expect(await say(sell3.text, sell3.commands).ask('I would sell the Lance if I were you', d)).toEqual(confirm);
    // What the model answers in its own words stands, if it does not say that anything was sold.
    expect((await say('Which Scorch? You have two. Tell me which and I will pull it.').ask('I would sell a Scorch if I were you', d)).text).toBe('Which Scorch? You have two. Tell me which and I will pull it.');
    expect((await say('Sold. The Lance is gone.').ask('we may have to sell the Lance', d)).text).toBe('Nothing was done, Warden. I can build, upgrade and sell towers, fire an ability, call a wave or show you a place.');
    // The same remark again is no answer to the question, nor is another remark; a yes is, and sells the tower that was asked about.
    const a = setup(scripted([sell3, sell3, sell3, sell3, sell3])).a;
    expect(await a.ask('I would sell the Lance if I were you', d)).toEqual(confirm);
    expect(await a.ask('we may have to sell the Lance', d)).toEqual(confirm);
    expect(await a.ask('the Lance looks lonely', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: I sell nothing unless you say sell.', commands: [] });
    expect(await a.ask('I would sell the Lance if I were you', d)).toEqual(confirm);
    expect(await a.ask('go ahead', d)).toEqual(sell3);
    // Orders stay orders: "could you", "I would like you to", and a "sell" after the comma.
    for (const q of ['Could you sell the Lance?', 'I would like you to sell the Lance', 'If you can, sell the Lance', 'We do not need it, sell the Lance', 'Sell the Lance if you must']) {
      expect(hedgedSale(q), q).toBe(false);
      expect((await say(sell3.text, sell3.commands).ask(q, d)).commands, q).toEqual(sell3.commands);
    }
    // Without a model the keyword reader does not sell on such words either (the tester's case, on both builds).
    const off = setup(fakeClient(null, { llm: false })).a;
    for (const q of ['we may have to sell the Lance', 'I would sell the Lance if I were you']) expect((await off.ask(q, d)).commands, q).toEqual([]);
  });
  it('changes nothing on a question, a thank-you or a remark, and does not let the reply say that it did', async () => {
    const d = makeDigest({ flux: 2500 });
    const sold = [{ cmd: 'sell', which: 'kind', tower: 'lance' }];
    const build = [{ cmd: 'build', tower: 'sentry', near: 'hearth' }];
    // Whatever the model sends or says.
    for (const q of ['What did you build?', 'Should I upgrade the Lance?', 'Should I sell the Lance?', 'Where would you put a Sentry?']) {
      expect((await say('Done. Building, upgrading and selling.', [...build, ...sold, { cmd: 'upgrade', which: 'id', id: 3 }]).ask(q, d)).commands, q).toEqual([]);
    }
    for (const q of ['Thank you', 'Good', 'Well done ROOK', 'Good, that Sentry will make a difference', 'Thank you for the Sentry you put by the Hearth', 'thanks, both', 'not bad at all', 'well played', 'nice']) {
      expect(isRemark(q), q).toBe(true);
      expect(await say('Done. Always a pleasure.').ask(q, d), q).toEqual({ speaker: 'rook', text: 'Done. Always a pleasure.', commands: [] });
      expect((await say('One hundred flux, well spent.').ask(q, d)).commands, q).toEqual([]);
      // The tester's case: "thanks, both" built two Scorches that an earlier reply had only talked about, for 300 flux.
      expect(await say('Done. Both Scorches planted at the north gate.', [{ cmd: 'build', tower: 'scorch', near: 'north gate' }, { cmd: 'build', tower: 'scorch', near: 'north gate' }]).ask(q, d), q)
        .toEqual({ speaker: 'rook', text: 'Nothing new was done, Warden.', commands: [] });
    }
    for (const q of ['Good. Now build a Sentry by the Hearth', 'Thanks, another one there', 'Nice, upgrade the Lance', 'Good, do it', 'Great, now the other one', 'Perfect, and one at the Hearth', 'Good, go ahead']) expect(isRemark(q), q).toBe(false);
    // A question that the model took for an order: what it would do is offered, not done, and not confirmed (the tester's finding:
    // 12 of 18 were answered as under way, and nothing was built).
    expect(await say('Yes. One hundred flux. Building it now.', build).ask('Should I build a Sentry by the Hearth?', d)).toEqual({ speaker: 'rook', text: 'Shall I build a Sentry near the Hearth, Warden?', commands: [] });
    expect(await say('Upgrading the Lance now.', [{ cmd: 'upgrade', which: 'id', id: 3 }]).ask('can we upgrade the Lance?', d)).toEqual({ speaker: 'rook', text: 'Shall I upgrade the Lance north of the Hearth, Warden?', commands: [] });
    expect(await say('Sold.', sold).ask('shall we sell the Lance then?', d)).toEqual({ speaker: 'rook', text: 'Shall I sell the Lance, Warden? Say it once more to confirm.', commands: [] });
    expect((await say('Rail is going up by the north gate.', [{ cmd: 'build', tower: 'rail', near: 'north gate' }]).ask('how about a Rail by the north gate?', makeDigest({ flux: 40 }))).text).toBe('I cannot do that, Warden: a Rail costs 300 flux and we have 40.');
    // No command, and a reply that says it is being done now.
    expect((await say('Three hundred flux for the pair. Building both.').ask('any chance of two Scorches up there?', d)).text).toBe('Nothing new was done, Warden. Give it as an order and I will carry it out.');
    expect((await say('Done. Wave is running faster now.').ask('is there a way to speed this up?', d)).text).toBe('Nothing new was done, Warden. Give it as an order and I will carry it out.');
    // Asking for the clock to be stopped or sped up is an order (seen with the real model: "Paused." and "I will double the clock
    // now", with the command dropped as the answer to a question).
    expect(await say('Paused. Take your time, Warden.', [{ cmd: 'pause' }], 'vesta').ask('Can we pause for a moment?', d)).toEqual({ speaker: 'vesta', text: 'Paused. Take your time, Warden.', commands: [{ cmd: 'pause' }] });
    expect(await say('I will double the clock now.', [{ cmd: 'speed', value: 2 }], 'vesta').ask('can we speed this up?', d)).toEqual({ speaker: 'vesta', text: 'I will double the clock now.', commands: [{ cmd: 'speed', value: 2 }] });
    for (const s of ['Paused. Sixty seconds is now indefinite.', 'Sixty seconds until the first wave. I will double the clock now.', 'Speed is at four times, Warden.', 'Next wave called in.']) expect(claimsDeed(s), s).toBe(true);
    expect((await say('Paused. Sixty seconds is now indefinite.').ask('give us a breather', d)).text).toBe('Nothing was done, Warden. I can build, upgrade and sell towers, fire an ability, call a wave or show you a place.');
    expect(fits('Paused. Scorch going up by the Hearth.', [{ cmd: 'build', tower: 'scorch', near: 'hearth' }], d, 'x')).toBe(false);
    // Advice stands, and so does what is true of the field: an answer about what was done before is not a claim for this message.
    for (const text of ['A Sentry by the Hearth would help. One hundred flux.', 'Already done, Warden. The Sentry is upgraded.', 'Sold the Sentry by the Hearth and built two Sentries at the gate.', 'The Sentry is upgrading now. It will be ready for the Wisps.']) {
      expect((await say(text).ask('What did we just do?', d)).text, text).toBe(text);
      expect(claimsNow(text), text).toBe(false);
    }
    expect((await say('A Sentry by the Hearth would help. One hundred flux.', build).ask('What should I build?', d))).toEqual({ speaker: 'rook', text: 'A Sentry by the Hearth would help. One hundred flux.', commands: [] });
    // A reply that came with a command and is no advice was written for the command (seen with the real model, for "another one there?").
    expect((await say('Another Sentry at the Hearth. One hundred flux, well spent.', build).ask('another one there?', d)).text).toBe('Shall I build a Sentry near the Hearth, Warden?');
    expect(fits('Unpaused. Wave one starts now.', [{ cmd: 'nextWave' }], d, 'go')).toBe(false);
    // The answer to the offer is an order, carried out by the model's command.
    const a = setup(scripted([{ speaker: 'rook', text: 'Building it now.', commands: build }, { speaker: 'rook', text: 'Sentry going up by the Hearth.', commands: build }])).a;
    expect((await a.ask('Should I build a Sentry by the Hearth?', d)).text).toBe('Shall I build a Sentry near the Hearth, Warden?');
    expect(await a.ask('yes', d)).toEqual({ speaker: 'rook', text: 'Sentry going up by the Hearth.', commands: build });
    // The first words of a battle that lean on words before them: there are none, and what a model makes of them was not ordered
    // (seen in the page after a restart: "same again" built a Scorch and a Sentry).
    const two = [{ cmd: 'build', tower: 'scorch', near: 'north gate' }, { cmd: 'build', tower: 'sentry', near: 'hearth' }];
    for (const q of ['same again', 'do it', 'another one there', 'yes']) {
      expect(await say('Same again. One Scorch, one Sentry. That is what we had before.', two).ask(q, d), q).toEqual({ speaker: 'rook', text: 'There is no order before this one to go by, Warden. Say what you want done.', commands: [] });
    }
    expect((await say('Which towers, Warden? Nothing stands yet.', two).ask('same again', d)).text).toBe('Which towers, Warden? Nothing stands yet.');
    expect((await say('Same as what, Warden? Nothing has been ordered yet.').ask('same again', d)).text).toBe('Same as what, Warden? Nothing has been ordered yet.');
    // After an order they are the model's to read, as before.
    const after = setup(scripted([{ speaker: 'rook', text: 'Sentry going up by the Hearth.', commands: build }, { speaker: 'rook', text: 'Another Sentry by the Hearth.', commands: build }])).a;
    await after.ask('Build a Sentry by the Hearth', d);
    expect((await after.ask('same again', d)).commands).toEqual(build);
    // A bare "yes" that gets no command, and a reply that speaks of what was done before: nothing new was done (seen with the
    // real model after a sale: "Done. The Sentry is gone.").
    const sold1 = setup(scripted([{ speaker: 'rook', text: 'Selling the Lance.', commands: sold }, { speaker: 'rook', text: 'Done. The Lance is gone. Hardware recovered, flux returned.', commands: [] }])).a;
    await sold1.ask('Sell the Lance', d);
    expect((await sold1.ask('yes', d)).text).toBe('Nothing new was done, Warden.');
  });
  it('carries out the order the Warden gave in so many words, and nothing that a model adds to it', async () => {
    const d = makeDigest({ flux: 2500, selectedTowerId: 2 });
    const rail = { speaker: 'rook', text: 'Building a Rail near the north gate, Warden.', commands: [{ cmd: 'build', tower: 'rail', near: 'north gate' }] };
    // The tester's scripted replies: another tower, another place, an upgrade on top. Each went through as it was sent.
    expect(await say('Lance is up by the north gate.', [{ cmd: 'build', tower: 'lance', near: 'north gate' }]).ask('Build a Rail by the north gate', d)).toEqual(rail);
    expect(await say('Rail is up by the east gate.', [{ cmd: 'build', tower: 'rail', near: 'east gate' }]).ask('Build a Rail by the north gate', d)).toEqual(rail);
    expect(await say('Rail is up. Lance upgraded too.', [rail.commands[0], { cmd: 'upgrade', which: 'kind', tower: 'lance' }]).ask('Build a Rail by the north gate', d)).toEqual(rail);
    // Seen in the page: a Scorch was ordered, and the Sentry that was selected was upgraded with it.
    expect(await say('Building a Scorch near the Hearth. Upgrading the Sentry by the north gate, Warden.', [{ cmd: 'build', tower: 'scorch', near: 'hearth' }, { cmd: 'upgrade', which: 'selected' }]).ask('Build a Scorch by the Hearth', d))
      .toEqual({ speaker: 'rook', text: 'Building a Scorch near the Hearth, Warden.', commands: [{ cmd: 'build', tower: 'scorch', near: 'hearth' }] });
    // One Sentry was ordered and two were built, one at each gate.
    const two = [{ cmd: 'build', tower: 'sentry', near: 'north gate' }, { cmd: 'build', tower: 'sentry', near: 'east gate' }];
    expect(await say('Sentries going up.', two).ask('Put a Sentry near the north gate.', d)).toEqual({ speaker: 'rook', text: 'Building a Sentry near the north gate, Warden.', commands: [two[0]] });
    // "The gate" with two gates: the model may know which one if it names one. If it names both, the Warden is asked.
    expect(await say('Sentry going up by the east gate.', [two[1]]).ask('Put a Sentry near the gate.', d)).toEqual({ speaker: 'rook', text: 'Sentry going up by the east gate.', commands: [two[1]] });
    expect((await say('Sentries going up.', two).ask('Put a Sentry near the gate.', d)).text).toBe('I cannot do that, Warden: I need to know which gate.');
    expect((await say('One hundred flux. It will hold.').ask('Put a Sentry near the gate.', d)).text).toBe('I cannot do that, Warden: I need to know which gate.');
    // A tower ordered without a place goes where the model puts it, and a reply that fits what is done stands.
    expect(await say('Sentry going up by the east gate. One hundred flux.', [two[1]]).ask('Build a Sentry', d)).toEqual({ speaker: 'rook', text: 'Sentry going up by the east gate. One hundred flux.', commands: [two[1]] });
    expect(await say('Rail is up by the north gate. Three hundred flux.', rail.commands).ask('Build a Rail by the north gate', d)).toEqual({ ...rail, text: 'Rail is up by the north gate. Three hundred flux.' });
    // What the model left out of a plain order is carried out all the same, and a reason that is not so does not reach the Warden
    // (seen with the real model: "Not enough flux" with 2500 in hand, and only the pause was done).
    expect(await say('Not enough flux, Warden. A Scorch costs one hundred and fifty and we are short.', [{ cmd: 'pause' }]).ask('pause and build a Scorch by the Hearth', d))
      .toEqual({ speaker: 'rook', text: 'Holding. Building a Scorch near the Hearth, Warden.', commands: [{ cmd: 'pause' }, { cmd: 'build', tower: 'scorch', near: 'hearth' }] });
    expect((await say('A Rail costs three hundred flux, Warden. We have one hundred and twenty. I cannot build what I cannot afford.').ask('Rail by the Hearth now', d)).commands).toEqual([{ cmd: 'build', tower: 'rail', near: 'hearth' }]);
    // Words the game cannot read by itself, and a model that sends the command while its reply leaves the deed to the Warden: nothing
    // is done on that, and the reply stands as the question it is (seen with the real model: a Sentry was built under "Your call").
    const yourCall = 'One hundred flux, rapid fire, hits everything in the air too. A Scorch would do more to a swarm. Your call, Warden.';
    expect(await say(yourCall, [two[0]]).ask('We could use a Sentry up by the north gate', d)).toEqual({ speaker: 'rook', text: yourCall, commands: [] });
    expect((await say('Shall I put a Sentry by the north gate, Warden?', [two[0]]).ask('the north gate needs help', d)).commands).toEqual([]);
    // A reply that says it is done and asks about something else is not such a question, and a plain order is carried out anyway.
    expect((await say('Sentry is up by the north gate. Shall I upgrade the Lance as well?', [two[0]]).ask('We could use a Sentry up by the north gate', d)).commands).toEqual([two[0]]);
    expect((await say(yourCall, [two[0]]).ask('Build a Sentry by the north gate', d)).commands).toEqual([two[0]]);
    // Words the game cannot read by itself (a place it has no name for), and the model sent an upgrade: a build order is not one.
    expect(await say('There is no Stasis on the field to sell. Sentry is upgraded and ready at the north gate.', [{ cmd: 'upgrade', which: 'id', id: 2 }]).ask('Put a Sentry on the left', d))
      .toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: I do not know that place.', commands: [] });
    // A polite request is such an order (the tester's finding: answered "Building it now", and nothing was built).
    expect(await say('One hundred flux each. Building it now.', [{ cmd: 'build', tower: 'sentry', near: 'hearth' }]).ask('Can I have another Sentry at the Hearth?', d))
      .toEqual({ speaker: 'rook', text: 'One hundred flux each. Building it now.', commands: [{ cmd: 'build', tower: 'sentry', near: 'hearth' }] });
    expect((await say('We have the flux. Building it now.').ask('if we have enough flux build a Rail by the north gate', d)).commands).toEqual(rail.commands);
    expect(await say('Three hundred flux for the pair. Building both.').ask('could we have two Scorches at the north gate?', d))
      .toEqual({ speaker: 'rook', text: 'Building 2 Scorches near the north gate, Warden.', commands: [{ cmd: 'build', tower: 'scorch', near: 'north gate' }, { cmd: 'build', tower: 'scorch', near: 'north gate' }] });
    // Without a model the keyword reader keeps the place for both towers (the tester's case).
    const off = setup(fakeClient(null, { llm: false })).a;
    expect(await off.ask('build a sentry and a scorch by the hearth', d)).toEqual({ speaker: 'vesta', text: 'Building a Sentry near the Hearth. Building a Scorch near the Hearth, Warden.', commands: [{ cmd: 'build', tower: 'sentry', near: 'hearth' }, { cmd: 'build', tower: 'scorch', near: 'hearth' }] });
    expect((await off.ask('build a sentry on the left', d)).text).toBe('I cannot do that, Warden: I do not know that place.');
  });
  it('touches as many towers as the Warden said, and no other kind', async () => {
    const base = makeDigest({ flux: 4000 });
    const fresh = base.towers.map((t) => ({ ...t, level: 0, upgradeCost: 100 }));
    // Two Sentries by the north gate, two by the east gate, two Scorches.
    const d = makeDigest({ flux: 4000, towers: [...fresh, { ...fresh[1], id: 6, x: 27, z: 15 }, { ...fresh[1], id: 7, x: 27, z: 17 }] });
    const each = d.towers.filter((t) => t.kind === 'sentry').map((t) => ({ cmd: 'upgrade', which: 'all', id: t.id, tower: 'sentry' }));
    // The tester's cases. "Upgrade both" with two pairs standing upgraded all four, and the reply spoke of six.
    expect(await say('All six upgraded. Seven hundred and twenty flux gone in one order.', each).ask('upgrade both', d)).toEqual({ speaker: 'rook', text: 'I cannot do that, Warden: I need to know which two of the 4 Sentries.', commands: [] });
    expect((await say('Both Sentries upgraded.', [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }]).ask('upgrade both', d)).commands).toEqual([]);
    // The model's own question stands, and two towers by their numbers are two.
    const asks = 'Which two, Warden? The pair by the north gate or the pair by the east gate?';
    expect(await say(asks, each).ask('upgrade both', d)).toEqual({ speaker: 'rook', text: asks, commands: [] });
    const pair = [{ cmd: 'upgrade', which: 'id', id: 6 }, { cmd: 'upgrade', which: 'id', id: 7 }];
    expect(await say('Both east gate Sentries upgraded.', pair).ask('upgrade both', d)).toEqual({ speaker: 'rook', text: 'Both east gate Sentries upgraded.', commands: pair });
    // Straight after the order that built two, "upgrade both" and "upgrade them" are those two, whatever the model sends (the
    // tester's cases were about the pair just built; seen with the real model afterwards: "Which two of the four Scorches?").
    const built = [{ cmd: 'build', tower: 'sentry', near: 'east gate' }, { cmd: 'build', tower: 'sentry', near: 'east gate' }];
    for (const q of ['upgrade both', 'upgrade them', 'Upgrade those two', 'ok, upgrade both of them please']) {
      const a = setup(scripted([{ speaker: 'rook', text: 'Two Sentries going up by the east gate.', commands: built }, { speaker: 'rook', text: 'All six upgraded.', commands: each }])).a;
      await a.ask('two Sentries by the east gate', makeDigest({ flux: 4000, towers: fresh }));
      expect(await a.ask(q, d), q).toEqual({ speaker: 'rook', text: 'Upgrading 2 Sentries by the east gate, Warden.', commands: pair });
    }
    // Not after another order, not for another number, and not for a sale.
    const other = setup(scripted([{ speaker: 'rook', text: 'Lance going up by the Hearth.', commands: [{ cmd: 'build', tower: 'lance', near: 'hearth' }] }, { speaker: 'rook', text: 'All upgraded.', commands: each }])).a;
    await other.ask('Lance by the Hearth', d);
    expect((await other.ask('upgrade both', d)).text).toBe('I cannot do that, Warden: I need to know which two of the 4 Sentries.');
    const three = setup(scripted([{ speaker: 'rook', text: 'Two Sentries going up by the east gate.', commands: built }, { speaker: 'rook', text: 'All upgraded.', commands: each }, { speaker: 'rook', text: 'Both sold.', commands: [] }])).a;
    await three.ask('two Sentries by the east gate', makeDigest({ flux: 4000, towers: fresh }));
    expect((await three.ask('upgrade those three', d)).commands).toEqual([]);
    expect((await three.ask('sell both', d)).commands).toEqual([]);
    // "Upgrade them" after two Scorches: `all` with the kind is that kind, and four Sentries are not upgraded with them.
    expect(await say('Both Scorches upgraded. Three hundred and sixty flux.', [{ cmd: 'upgrade', which: 'all', tower: 'scorch' }]).ask('upgrade them', d))
      .toEqual({ speaker: 'rook', text: 'Both Scorches upgraded. Three hundred and sixty flux.', commands: [{ cmd: 'upgrade', which: 'kind', tower: 'scorch' }] });
    expect((await say('Both Scorches upgraded.', [{ cmd: 'upgrade', which: 'all' }]).ask('upgrade them', d)).text).toBe('I cannot do that, Warden: I need to know which towers.');
    // Several at one place are read by the game itself, whatever the model sends.
    for (const q of ['Upgrade both Sentries at the east gate', 'upgrade the Sentries by the east gate', 'Upgrade the two Sentries by the east gate']) {
      expect(await say('All four upgraded.', [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }]).ask(q, d), q).toEqual({ speaker: 'rook', text: 'Upgrading 2 Sentries by the east gate, Warden.', commands: pair });
    }
    expect((await say('Both sold.').ask('sell both Sentries at the east gate', d)).commands).toEqual([{ cmd: 'sell', which: 'id', id: 6 }, { cmd: 'sell', which: 'id', id: 7 }]);
    // "The two by the north gate" with four towers there: the model may know which two, if it names two that stand there (seen
    // with the real model: the two Lances just built, and the game counted three towers at that gate).
    const two = [{ cmd: 'upgrade', which: 'id', id: 1 }, { cmd: 'upgrade', which: 'id', id: 2 }];
    expect(await say('Both Sentries by the north gate are upgrading.', two).ask('upgrade the two by the north gate', d)).toEqual({ speaker: 'rook', text: 'Both Sentries by the north gate are upgrading.', commands: two });
    expect((await say('Both upgraded.', [two[0], { cmd: 'upgrade', which: 'id', id: 6 }]).ask('upgrade the two by the north gate', d)).text).toBe('I cannot do that, Warden: there are three towers by the north gate, not two.');
    expect((await say('Both upgraded.').ask('upgrade the two by the north gate', d)).text).toBe('I cannot do that, Warden: there are three towers by the north gate, not two.');
    // Flux for one of two: one is upgraded, and the reply does not speak for both (seen with the real model: "Upgrading the
    // Sentries, Warden." and one upgrade in the log).
    const poor = makeDigest({ flux: 130, towers: fresh });
    expect(await say('Two hundred flux for both upgrades. They will hit harder.', [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }]).ask('Upgrade both Sentries', poor))
      .toEqual({ speaker: 'rook', text: 'Upgrading the Sentries, Warden. The rest will have to wait: there is not enough flux for all of them.', commands: [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }] });
    // A number in the reply that is not the number done: the game says what is done.
    expect(await say('All six upgraded.', [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }]).ask('Upgrade the Sentries', d)).toEqual({ speaker: 'rook', text: 'Upgrading the Sentries, Warden.', commands: [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }] });
    expect((await say('All four upgraded.', [{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }]).ask('Upgrade the Sentries', d)).text).toBe('All four upgraded.');
  });
  it('does not confirm an order there is no command for, and does not move the view in its place', async () => {
    const d = makeDigest({ flux: 2500, selectedTowerId: 1 });
    const nothing = { speaker: 'rook', text: 'Nothing was done, Warden. I can build, upgrade and sell towers, fire an ability, call a wave or show you a place.', commands: [] };
    // The tester's wordings, outside the verbs the mend before this one had listed. The view moved, and the Lance was selected.
    for (const [q, text, commands] of [
      ['tell the Lance to go for the big ones', 'I have it focused on the heaviest threat.', [{ cmd: 'focus', what: 'tower', id: 3 }]],
      ['have this one shoot the thieves first', 'The selected Lance is now prioritising the carrier.', [{ cmd: 'focus', what: 'threat', id: 'gate A' }]],
      ['focus fire on the thieves', 'All towers focused on the carriers.', [{ cmd: 'focus', what: 'threat' }]],
      ['the Lance should shoot bosses first', 'Lance set to prioritise bosses.', []],
      ['tell the Sentry to shoot the big ones first', 'Target priority set on the Sentry.', []],
      ['Sentry, target the weakest', 'Acknowledged. The Sentry will now prioritise the weakest target in range.', []],
      ['get the Sentry to hold its fire', 'Sentry set to hold fire. It will not engage until released.', []],
      ['the sentry needs to shoot the carriers', 'The Sentry will favour carriers from now on.', [{ cmd: 'focus', what: 'threat' }]],
    ] as const) expect(await say(text, [...commands]).ask(q, d), q).toEqual(nothing);
    // What the model declines or explains in its own words stands, without the look it sent with it.
    for (const [q, text] of [
      ['the sentry needs to shoot the carriers', 'The Sentry will engage carriers if they enter its range. I have no targeting priority to set.'],
      ['warn me when they reach the gate', 'I will call it when they arrive, Warden.'],
      ['tell the Lance to aim for the big ones', 'I cannot set targeting priorities, Warden. The Lance fires at whatever enters its range.'],
    ] as const) expect(await say(text, [{ cmd: 'focus', what: 'threat' }]).ask(q, d), q).toEqual({ speaker: 'rook', text, commands: [] });
    // Half a speed is not a speed, and what was not undone is not "cancelled".
    expect((await say('Speed set to half.', [{ cmd: 'speed', value: 0.5 }]).ask('half speed', d)).text).toBe('I cannot do that, Warden: the game runs at normal, double or four times speed.');
    expect((await say('Sentry by the Hearth cancelled. A Scorch by the Hearth, one hundred and fifty flux.', [{ cmd: 'build', tower: 'scorch', near: 'hearth' }]).ask('not this one, the Scorch', d)).text).toBe('Building a Scorch near the Hearth, Warden.');
  });
  it('does not swap or move a tower: nothing is sold on those words, and no new tower is built in its place', async () => {
    const d = makeDigest({ flux: 2500, selectedTowerId: 1 });
    const swap = { speaker: 'rook', text: 'I cannot do that, Warden: a tower cannot be swapped, only sold and built again.', commands: [] };
    // The tester's cases: the Lance was built, no Scorch was sold, and once the reply said "Sold both Scorches".
    expect(await say('Sold both Scorches. Lance is up.', [{ cmd: 'sell', which: 'kind', tower: 'scorch' }, { cmd: 'sell', which: 'kind', tower: 'scorch' }, { cmd: 'build', tower: 'lance', near: 'hearth' }]).ask('swap the scorches for a Lance', d)).toEqual(swap);
    // With the Sentry by the north gate selected, the model sold the Scorch and built the Lance by the east gate.
    expect(await say('Sold the Scorch and rebuilt a Lance in its place.', [{ cmd: 'sell', which: 'selected', id: 4, tower: 'scorch' }, { cmd: 'build', tower: 'lance', near: 'east gate' }]).ask('swap this for a Lance', d)).toEqual(swap);
    expect(await say('The Rail is three hundred flux. It reaches further than anything we have.', [{ cmd: 'build', tower: 'rail', near: 'scorch' }]).ask('replace this one with a Rail', d)).toEqual(swap);
    expect((await say('Lance is up at the east gate.', [{ cmd: 'build', tower: 'lance', near: 'east gate' }]).ask('Move the Lance to the east gate', d)).text).toBe('I cannot do that, Warden: a tower cannot be moved, only sold and built again.');
    // What the model declines in its own words stands, and a claim with no command does not.
    expect((await say('I cannot swap towers, Warden. Sell the one and I will build the other.').ask('swap this for a Lance', d)).text).toBe('I cannot swap towers, Warden. Sell the one and I will build the other.');
    expect((await say('Swapped. The Lance is up.').ask('swap this for a Lance', d)).text).toBe('Nothing was done, Warden. I can build, upgrade and sell towers, fire an ability, call a wave or show you a place.');
    // Said as a sale and a build, it is carried out.
    expect((await say('On it.').ask('Sell this one and build a Lance by the north gate', d)).commands).toEqual([{ cmd: 'sell', which: 'selected' }, { cmd: 'build', tower: 'lance', near: 'north gate' }]);
    // Beside a build the words do ask for, a sale they do not ask for is not carried out, and the Warden is told.
    expect((await say('Scorch going up by the Hearth. One Sentry sold to pay for it.', [{ cmd: 'sell', which: 'id', id: 1 }, { cmd: 'build', tower: 'scorch', near: 'hearth' }]).ask('ok, a Scorch at the Hearth, we have Sentries enough', d)).text)
      .toBe('Building a Scorch near the Hearth, Warden. The rest will have to wait: I sell nothing unless you say sell.');
  });
  it('does not let a reply name another place than the one where it is done', async () => {
    const d = makeDigest({ flux: 2500 });
    const nowhere = { speaker: 'rook', text: 'I cannot do that, Warden: I do not know that place.', commands: [] };
    // The tester's cases: built by the Hearth and at one gate, and the reply said "on the left" and "between the gates".
    expect(await say('Sentry is up on the left.', [{ cmd: 'build', tower: 'sentry', near: 'hearth' }]).ask('Put a Sentry on the left', d)).toEqual(nowhere);
    expect(await say('One hundred flux, rapid fire. Placed between the gates.', [{ cmd: 'build', tower: 'sentry', near: 'gate A' }]).ask('put a Sentry between the gates', d)).toEqual(nowhere);
    // The model's own question about the place stands.
    const which = 'There is no southern gate, Warden. We have the north gate and the east gate. Which one did you mean?';
    expect(await say(which).ask('put a sentry at the southern gate', d)).toEqual({ speaker: 'rook', text: which, commands: [] });
    // A sale is not confirmed for another place than that of the tower sold. Where the Warden's words say which tower, it is sold
    // and the game says where it stood.
    expect(await say('The Scorch by the north gate is sold.', [{ cmd: 'sell', which: 'id', id: 4 }]).ask('Sell the Scorch by the east gate', d)).toEqual({ speaker: 'rook', text: 'Selling the Scorch by the east gate, Warden.', commands: [{ cmd: 'sell', which: 'id', id: 4 }] });
    // Where they do not ("it"), the model's command and the model's words are for two towers: neither is sold, and the Warden is asked
    // (seen with the real model: "The Scorch by the Hearth is sold", and the one by the gate was).
    const it = setup(scripted([{ speaker: 'rook', text: 'Done. The Scorch by the east gate is sold.', commands: [{ cmd: 'sell', which: 'id', id: 5 }] }, { speaker: 'rook', text: 'Sold. The Scorch by the north gate is gone.', commands: [{ cmd: 'sell', which: 'id', id: 5 }] }])).a;
    expect(await it.ask('sell it then', d)).toEqual({ speaker: 'rook', text: 'Shall I sell the Scorch by the north gate, Warden? Say it once more to confirm.', commands: [] });
    expect(await it.ask('yes', d)).toEqual({ speaker: 'rook', text: 'Sold. The Scorch by the north gate is gone.', commands: [{ cmd: 'sell', which: 'id', id: 5 }] });
    expect((await say('Upgraded. The Scorch by the east gate burns hotter.', [{ cmd: 'upgrade', which: 'id', id: 5 }]).ask('upgrade it', d)).text).toBe('Upgrading the Scorch by the north gate, Warden.');
  });
  it('builds beside the tower that the same order builds first', async () => {
    const d = makeDigest({ flux: 2500 });
    const pair = [{ cmd: 'build', tower: 'rail', near: 'north gate' }, { cmd: 'build', tower: 'stasis', near: 'rail' }];
    // New with the mend before this one: "Building a Rail near the north gate, Warden. The rest will have to wait: I do not know that place."
    expect(await say('Rail at the north gate and Stasis alongside it. That is four hundred and forty flux.', pair).ask('Rail by the north gate and a Stasis next to it', d))
      .toEqual({ speaker: 'rook', text: 'Building a Rail near the north gate. Building a Stasis near the north gate, Warden.', commands: [pair[0], { cmd: 'build', tower: 'stasis', near: 'north gate' }] });
    expect(await say('Rail going up at the north gate, Stasis beside it.', pair).ask('ok, a Rail by the north gate with a Stasis right beside it', d))
      .toEqual({ speaker: 'rook', text: 'Rail going up at the north gate, Stasis beside it.', commands: pair });
    // Beside a tower that stands, as before.
    expect((await say('Stasis going up beside the Lance.', [{ cmd: 'build', tower: 'stasis', near: 'lance' }]).ask('stasis in front of the lance', d)).commands).toEqual([{ cmd: 'build', tower: 'stasis', near: 'lance' }]);
  });
  it('leaves a gate that the camera reflex cannot name to the model', async () => {
    const d = makeDigest(); // two gates
    const look = { speaker: 'vesta', text: 'The east gate, Warden.', commands: [{ cmd: 'focus', what: 'entrance', id: 'B' }] };
    for (const q of ['show me the other gate', 'Show me the second gate', 'Show me the gate']) {
      const client = fakeClient(JSON.stringify(look));
      expect(await setup(client).a.ask(q, d), q).toEqual(look);
      expect(client.calls).toHaveLength(1);
    }
    // A gate it can name, and a model that is away, as before.
    const client = fakeClient(JSON.stringify(look));
    expect((await setup(client).a.ask('Show me the north gate', d)).commands).toEqual([{ cmd: 'focus', what: 'entrance', id: 'A' }]);
    expect(client.calls).toHaveLength(0);
    expect((await setup(fakeClient(null, { llm: false })).a.ask('show me the other gate', d)).text).toBe('I cannot do that, Warden: I need to know which gate.');
    expect((await say('Shifting the view.', [], 'vesta').ask('show me the other gate', d)).text).toBe('I cannot do that, Warden: I need to know which gate.');
  });
  it('obeys only an order in so many words when the model was asked and did not answer', async () => {
    const d = makeDigest({ flux: 2500, selectedTowerId: 2 });
    // It timed out, wrote no JSON, or sent a bare command without a reply around it.
    for (const client of [fakeClient(null), fakeClient('no json here'), fakeClient('{"cmd":"upgrade","which":"selected"}')]) {
      // The keyword reader would upgrade or sell the tower that is selected, and build a Rail: none of that is the order in so many words.
      for (const q of ['upgrade it again', 'Sell that one', 'Quick, we need a Rail near the Lance before the wave', 'Make the Sentry shoot the strongest first']) {
        expect(await setup(client).a.ask(q, d), q).toEqual({ speaker: 'vesta', text: 'I did not catch that, Warden. Say it again?', commands: [] });
      }
      expect((await setup(client).a.ask('Build a Sentry by the Hearth', d)).commands).toEqual([{ cmd: 'build', tower: 'sentry', near: 'hearth' }]);
      expect((await setup(client).a.ask('Upgrade this one', d)).commands).toEqual([{ cmd: 'upgrade', which: 'selected' }]);
      expect((await setup(client).a.ask('Build a Quake by the north gate', d)).text).toBe('I cannot do that, Warden: a Quake is not available here.');
      // A question gets the prepared answer, as before.
      expect((await setup(client).a.ask('how do I stop husks?', d)).text).toMatch(/Lance|Rail|Quake/);
    }
    // With no model at all the keyword reader is all there is, as before.
    const off = (): Advisor => setup(fakeClient(null, { llm: false })).a;
    expect((await off().ask('upgrade it again', d)).commands).toEqual([{ cmd: 'upgrade', which: 'selected' }]);
    expect((await off().ask('Quick, we need a Rail near the Lance before the wave', d)).commands).toEqual([{ cmd: 'build', tower: 'rail', near: 'lance' }]);
  });
  it('still helps when the model is away or rambling', async () => {
    for (const client of [fakeClient(null), fakeClient('no json here'), fakeClient('{"text": 5}'), fakeClient('', { llm: false })]) {
      const { a } = setup(client);
      expect((await a.ask('sell the scorch by the east gate', makeDigest())).commands).toEqual([{ cmd: 'sell', which: 'id', id: 4 }]);
      const advice = await a.ask('what should I build?', makeDigest());
      expect(advice.commands).toEqual([]);
      expect(advice.text).toMatch(/flux/);
      expect((await a.ask('how do I stop husks?', makeDigest())).text).toMatch(/Lance|Rail|Quake/);
      expect((await a.ask('   ', makeDigest())).commands).toEqual([]);
    }
  });
});

describe('NemesisMemory', () => {
  it('stores what the model wrote and reads it back', async () => {
    const client = fakeClient('"At Glacier Line the Warden trusted its Lances and left the sky open to us."');
    const e = await new NemesisMemory(client).record(makeSummary());
    expect(e.source).toBe('llm');
    expect(e.text.startsWith('At Glacier Line')).toBe(true);
    const again = new NemesisMemory(client);
    await again.load();
    expect(again.recall(3)).toEqual([e.text]);
  });
  it('does not remember what did not happen', async () => {
    // c1m2 as the designer saw it: no flyers were sent, and the Beacon was not on offer.
    const early = makeSummary({
      mapName: 'Cinder Ford', towers: [{ kind: 'sentry', built: 6, kills: 70, damage: 20000 }, { kind: 'scorch', built: 2, kills: 20, damage: 9000 }],
      leakers: [{ kind: 'dart', escapedWithCore: 1, reachedHearth: 4 }], available: ['sentry', 'scorch', 'lance'], sent: ['skitter', 'thrall', 'dart'],
    });
    expect(readHabits(early).join(' ')).not.toMatch(/sky|Beacon|slowed/);
    const lie = 'At Cinder Ford the Warden trusted its Sentries. We sent flyers past all of it and found no Beacon waiting.';
    const e = await new NemesisMemory(fakeClient(lie)).record(early);
    expect(e.source).toBe('heuristic');
    expect(e.text).not.toMatch(/flyers|Beacon/);
    const fair = 'At Cinder Ford the Warden leaned on its Sentries, and our Darts slipped one Ember past them.';
    expect((await new NemesisMemory(fakeClient(fair)).record(early)).text).toBe(fair);
    // With the whole armoury on offer and flyers in the field, the same habits are fair game.
    const late = makeSummary({ available: ['sentry', 'lance', 'stasis', 'javelin', 'arc', 'beacon'], sent: ['dart', 'wisp'] });
    expect(readHabits(late).join(' ')).toMatch(/sky.*Beacon/);
    expect(grounded('At Glacier Line the Warden built no Beacon and left the sky to our Wisps.', 'Its towers: 4 Lance. Habits: it built no Beacon; it built nothing made for the sky. What worked: Wisps (flyers).')).toBe(true);
    expect(grounded('Our Mantas flew over its Rails.', 'Its towers: 4 Lance. What worked: Darts (on foot). We sent: Darts. All of ours went on foot.')).toBe(false);
  });
  it('writes its own memory offline', async () => {
    const e = await new NemesisMemory(fakeClient(null, { llm: false })).record(makeSummary());
    expect(e).toMatchObject({ source: 'heuristic', towers: ['lance', 'sentry', 'stasis'] });
    expect(e.text).toMatch(/Glacier Line.*Lances.*Darts took 3 Embers/);
    expect(heuristicMemory(makeSummary({ towers: [], leakers: [], favouredArea: undefined, averageBank: 0 }))).toContain('little to study');
    // By Embers and not by carriers: the one that left with three took more than the two that left with one each.
    expect(heuristicMemory(makeSummary({ leakers: [{ kind: 'skitter', escapedWithCore: 2, reachedHearth: 3, coresTaken: 2 }, { kind: 'cantor', escapedWithCore: 1, reachedHearth: 1, coresTaken: 3 }] }))).toContain('Our Cantors took 3 Embers from it.');
  });
  it('keeps thirty, never dropping the newest, and prefers relevant ones', async () => {
    const client = fakeClient(null);
    const m = new NemesisMemory(client);
    for (let i = 0; i < 40; i++) await m.record(makeSummary({ missionId: `m${i % 4}`, mapName: `Place ${i}`, biome: i % 2 ? 'dunes' : 'glacier' }), new Date(Date.now() - (40 - i) * 86_400_000));
    expect(m.all()).toHaveLength(MAX_MEMORIES);
    expect(m.all()[0].mapName).toBe('Place 39');
    expect((client.saved.get(NEMESIS_KEY) as { entries: unknown[] }).entries).toHaveLength(MAX_MEMORIES);
    const top = m.recall(1, { missionId: 'm2' })[0];
    expect(m.all().find((e) => e.text === top)?.missionId).toBe('m2');
  });
  it('does not bring back what was erased, or drop what was written, while a mission ran', async () => {
    const client = fakeClient(null);
    await new NemesisMemory(client).record(makeSummary({ mapName: 'Old' }));
    const mission = new NemesisMemory(client);
    await mission.load();
    await new NemesisMemory(client).clear();
    await mission.record(makeSummary({ mapName: 'New' }));
    const now = new NemesisMemory(client);
    await now.load();
    expect(now.all().map((e) => e.mapName)).toEqual(['New']);
    await mission.record(makeSummary({ mapName: 'Newer' }));
    expect(mission.all()).toHaveLength(2);
  });
  it('merges two documents without doubling anything', async () => {
    const [a, b] = [fakeClient(null), fakeClient(null)];
    await new NemesisMemory(a).record(makeSummary({ mapName: 'A' }), new Date('2026-12-01'));
    await new NemesisMemory(b).record(makeSummary({ mapName: 'B' }), new Date('2026-12-02'));
    const once = mergeMemories(a.saved.get(NEMESIS_KEY), b.saved.get(NEMESIS_KEY));
    expect(once.entries.map((e) => e.mapName)).toEqual(['A', 'B']);
    expect(mergeMemories(once, b.saved.get(NEMESIS_KEY))).toEqual(once);
    expect(mergeMemories(null, 'x').entries).toEqual([]);
  });
  it('survives a damaged store', async () => {
    const client = fakeClient(null);
    client.saved.set(NEMESIS_KEY, { entries: [null, 4, { text: 7 }, { text: 'A fine old memory of the Warden.', date: 'yesterday', towers: 'x' }] });
    const m = new NemesisMemory(client);
    await m.load();
    expect(m.recall(5)).toEqual(['A fine old memory of the Warden.']);
  });
});

describe('VoiceDirector', () => {
  afterEach(() => vi.useRealTimers());
  const line = (text: string): DialogueLine => ({ speaker: 'vesta', text });
  const wav = (ms: number): ArrayBuffer => {
    const bytes = Math.round((ms / 1000) * 48000);
    const b = new ArrayBuffer(44 + bytes);
    const v = new DataView(b);
    const put = (at: number, s: string): void => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    put(0, 'RIFF'); put(8, 'WAVE'); put(12, 'fmt '); v.setUint32(16, 16, true); v.setUint32(28, 48000, true); put(36, 'data'); v.setUint32(40, bytes, true);
    return b;
  };
  /** Audio whose lines last `ms`, or for ever when null; decoding empties the buffer, as in browsers. */
  function fakeAudio(ms: number | null) {
    const played: number[] = [];
    const voice: AudioApi['voice'] = {
      play(data): VoicePlayback {
        played.push(data.byteLength);
        structuredClone(data, { transfer: [data] });
        let stop = (): void => undefined;
        const done = new Promise<void>((r) => { stop = r; if (ms !== null) setTimeout(r, ms); });
        return { done, stop: () => stop() };
      },
      level: () => 0, current: () => null, stopAll: () => undefined,
    };
    return { voice, played };
  }
  function setup(tts: AiClient['tts'] | undefined, ms: number | null = 100, extra: { voices?: boolean; ttsWaitMs?: number } = {}) {
    vi.useFakeTimers();
    const audio = fakeAudio(ms);
    const shown: Subtitle[] = [];
    const ended: number[] = [];
    const v = new VoiceDirector({ client: fakeClient(null, { tts }), audio, onSubtitle: (s) => shown.push(s), onSubtitleEnd: (id) => ended.push(id), gapMs: 0, ...extra });
    return { v, audio, shown, ended };
  }

  it('plays lines in order with subtitles, and repeats one from the cache intact', async () => {
    const tts = vi.fn(async () => wav(100));
    const { v, audio, shown, ended } = setup(tts);
    const all = Promise.all([v.speak(line('One.')), v.speak(line('Two.')), v.speak(line('One.'))]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await all).toEqual(['voiced', 'voiced', 'voiced']);
    expect(shown.map((s) => s.text)).toEqual(['One.', 'Two.', 'One.']);
    expect(ended).toHaveLength(3);
    expect(tts).toHaveBeenCalledTimes(2);
    expect(audio.played).toEqual([4844, 4844, 4844]);
  });
  it('orders by priority, drops stale lines and lets urgent ones interrupt', async () => {
    const { v, shown } = setup(async () => wav(1000), 1000);
    const first = v.speak(line('First.'));
    await vi.advanceTimersByTimeAsync(10);
    const stale = v.speak(line('Stale.'), { priority: VOICE_PRIORITY.ambient, maxWaitMs: 500 });
    const low = v.speak(line('Low.'));
    const reply = v.speak(line('Reply.'), { priority: VOICE_PRIORITY.reply });
    await vi.advanceTimersByTimeAsync(1100);
    expect(await first).toBe('voiced');
    const critical = v.speak(line('Critical.'), { priority: VOICE_PRIORITY.critical, interrupt: true });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await reply).toBe('cut');
    expect(await critical).toBe('voiced');
    expect(await low).toBe('dropped');
    expect(await stale).toBe('dropped');
    expect(shown.map((s) => s.text)).toEqual(['First.', 'Reply.', 'Critical.']);
  });
  it('runs on timed subtitles without TTS, when voices are off, or when speech is late', async () => {
    const never = (): Promise<ArrayBuffer | null> => new Promise(() => undefined);
    for (const s of [() => setup(undefined), () => setup(async () => wav(100), 100, { voices: false }), () => setup(never, 100, { ttsWaitMs: 300 })]) {
      const { v, shown, audio } = s();
      const done = v.speak(line('The road is quiet tonight.'));
      await vi.advanceTimersByTimeAsync(subtitleMs('The road is quiet tonight.') + 400);
      expect(await done).toBe('subtitled');
      expect(shown[0].voiced).toBe(false);
      expect(audio.played).toEqual([]);
    }
  });
  it('lets a line that has to be heard wait for its speech: three in a row at a voice server that makes one at a time', async () => {
    // One line at a time, seven seconds each: what three council lines meet within seconds of each other.
    let lane: Promise<unknown> = Promise.resolve();
    const oneAtATime = (): Promise<ArrayBuffer> => {
      const mine = lane.then(() => new Promise<ArrayBuffer>((r) => setTimeout(() => r(wav(3000)), 7000)));
      lane = mine;
      return mine;
    };
    const texts = ['The east gate is thin.', 'A Scorch there, then.', 'Do it.'];
    const patient = setup(oneAtATime, 3000);
    const heard = Promise.all(texts.map((t) => patient.v.speak(line(t), { priority: VOICE_PRIORITY.dialogue, ttsWaitMs: 30_000 })));
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await heard).toEqual(['voiced', 'voiced', 'voiced']);
    expect(patient.shown.map((x) => x.text)).toEqual(texts);
    expect(patient.audio.played).toHaveLength(3);
    // With the usual five seconds none of them is heard: each goes out as a subtitle while its speech is still being made.
    lane = Promise.resolve();
    const hasty = setup(oneAtATime, 3000);
    const shown = Promise.all(texts.map((t) => hasty.v.speak(line(t), { priority: VOICE_PRIORITY.dialogue })));
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await shown).toEqual(['subtitled', 'subtitled', 'subtitled']);
    expect(hasty.audio.played).toHaveLength(0);
  });
  it('does not hang on audio that never ends', async () => {
    const { v } = setup(async () => wav(200), null);
    const done = v.speak(line('Hello.'));
    await vi.advanceTimersByTimeAsync(4300);
    expect(await done).toBe('voiced');
  });
  it('skips a briefing as a whole and stops on clear', async () => {
    const { v } = setup(async () => wav(5000), 5000);
    const all = v.speakAll([line('A.'), line('B.'), line('C.')]);
    await vi.advanceTimersByTimeAsync(50);
    v.clear();
    await vi.advanceTimersByTimeAsync(50);
    expect(await all).toEqual(['cut']);
    expect(v.pending).toBe(0);
  });
  it('holds back what has not been heard yet, and lets important lines pass', async () => {
    const slow = async (): Promise<ArrayBuffer> => { await new Promise((r) => setTimeout(r, 1500)); return wav(500); };
    const { v, audio, shown } = setup(slow, 500);
    const live = v.speak(line('Live.'));
    const stale = v.speak(line('Stale.'), { maxWaitMs: 3000 });
    await vi.advanceTimersByTimeAsync(800);
    v.hold(VOICE_PRIORITY.dialogue); // its speech is still on the way
    await vi.advanceTimersByTimeAsync(1500);
    expect(audio.played).toHaveLength(0);
    const story = v.speak(line('Story.'), { priority: VOICE_PRIORITY.dialogue });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await story).toBe('voiced');
    expect(shown.map((s) => s.text)).toEqual(['Story.']);
    expect(v.pending).toBe(2);
    v.hold(-Infinity);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await live).toBe('voiced');
    expect(await stale).toBe('dropped');
    expect(shown.map((s) => s.text)).toEqual(['Story.', 'Live.']);
  });
  it('falls silent at once when voices are switched off, and goes on in writing', async () => {
    const { v, audio, shown } = setup(async () => wav(5000), 5000);
    const heard = v.speak(line('Heard.'));
    const next = v.speak(line('Next.'));
    await vi.advanceTimersByTimeAsync(100);
    v.setVoices(false);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await heard).toBe('cut');
    expect(await next).toBe('subtitled');
    expect(audio.played).toHaveLength(1);
    expect(shown.map((s) => s.voiced)).toEqual([true, false]);
  });
  it('prewarms, and gives up when the service is gone', async () => {
    const lines = Array.from({ length: 8 }, (_, i) => line(`Line ${i}.`));
    expect(await setup(async () => wav(50)).v.prewarm(lines)).toBe(8);
    const tts = vi.fn(async () => null);
    expect(await setup(tts).v.prewarm(lines)).toBe(0);
    expect(tts).toHaveBeenCalledTimes(3);
  });
  it('cuts live lines into sentences worth waiting for', () => {
    expect(speechParts('Two Javelins on the north road would close it. The Wisps come over the ridge. I would sell the Scorch first.')).toHaveLength(3);
    expect(speechParts('Yes, Warden. The gate is ours.')).toEqual(['Yes, Warden. The gate is ours.']);
    expect(speechParts('It returns 2.5 times the flux, e.g. on the bend.')).toHaveLength(1);
  });
  it('speaks a live line sentence by sentence under one subtitle, without waiting for the end', async () => {
    const asked: string[] = [];
    const slow = async (r: { text: string }): Promise<ArrayBuffer> => {
      asked.push(r.text);
      await new Promise((res) => setTimeout(res, asked.length * 400));
      return wav(1000);
    };
    const { v, audio, shown, ended } = setup(slow, 1000);
    const done = v.speak(line('The north road is thin tonight. I would put a Lance on the bend.'), { live: true });
    await vi.advanceTimersByTimeAsync(450);
    expect(audio.played).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await done).toBe('voiced');
    expect(asked).toEqual(['The north road is thin tonight.', 'I would put a Lance on the bend.']);
    expect(audio.played).toHaveLength(2);
    expect(shown).toHaveLength(1);
    expect(ended).toHaveLength(1);
  });
  it('can be cut between two sentences', async () => {
    const tts = vi.fn((r: { text: string }) => (r.text.startsWith('One') ? Promise.resolve(wav(100)) : new Promise<ArrayBuffer | null>(() => undefined)));
    const { v, ended } = setup(tts);
    const done = v.speak(line('One of the gates is open. The other gate is not.'), { live: true });
    await vi.advanceTimersByTimeAsync(300);
    v.clear();
    await vi.advanceTimersByTimeAsync(10);
    expect(await done).toBe('cut');
    expect(ended).toHaveLength(1);
  });
  it('asks again, urgently, for a warm-up that is suddenly needed', async () => {
    const tts = vi.fn((r: { background?: boolean }) => (r.background ? new Promise<ArrayBuffer | null>(() => undefined) : Promise.resolve(wav(100))));
    const { v } = setup(tts as AiClient['tts']);
    void v.prewarm([line('Here.')]);
    const done = v.speak(line('Here.'));
    await vi.advanceTimersByTimeAsync(500);
    expect(await done).toBe('voiced');
    expect(tts).toHaveBeenCalledTimes(2);
  });
  /** A bridge that never answers; counts the requests the browser still holds open. */
  function hung() {
    const open = new Set<string>();
    const tts = (r: SpeechRequest): Promise<ArrayBuffer | null> => {
      open.add(r.text);
      r.signal?.addEventListener('abort', () => open.delete(r.text));
      return new Promise(() => undefined);
    };
    return { open, tts: tts as AiClient['tts'] };
  }
  it('cancels speech for lines that were cut, dropped or shown in silence', async () => {
    const { open, tts } = hung();
    const { v } = setup(tts, 100, { ttsWaitMs: 300 });
    const silent = v.speak(line('The road is quiet tonight.'));
    await vi.advanceTimersByTimeAsync(100);
    expect(open.size).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await silent).toBe('subtitled');
    expect(open.size).toBe(0);
    void v.speak(line('The first gate is open now. The second gate is open too.'), { live: true });
    await vi.advanceTimersByTimeAsync(100);
    expect(open.size).toBe(2);
    v.clear();
    await vi.advanceTimersByTimeAsync(1);
    expect(open.size).toBe(0);
    const stop = new AbortController();
    void v.prewarm([line('Later.')], { signal: stop.signal });
    await vi.advanceTimersByTimeAsync(1);
    expect(open.size).toBe(1);
    stop.abort();
    expect(open.size).toBe(0);
  });
  it('keeps a request that somebody else still wants', async () => {
    const { open, tts } = hung();
    const { v } = setup(tts);
    void v.prewarm([line('Here.')], { urgent: true });
    void v.speak(line('Here.'));
    await vi.advanceTimersByTimeAsync(10);
    v.clear();
    await vi.advanceTimersByTimeAsync(10);
    expect([...open]).toEqual(['Here.']);
    v.dispose();
    expect(open.size).toBe(0);
  });
  it('never holds more than three connections, however slow the bridge', async () => {
    const { open, tts } = hung();
    const { v } = setup(tts);
    let peak = 0;
    void v.prewarm([line('Warm one.')]);
    void v.prewarm([line('Warm two.')]);
    for (let i = 0; i < 12; i++) {
      void v.speak(line(`This is the first sentence ${i}. This is the second sentence ${i}. And this is the third one ${i}.`), { live: true, maxWaitMs: 6000 });
      for (let k = 0; k < 9; k++) { await vi.advanceTimersByTimeAsync(1000); peak = Math.max(peak, open.size); }
    }
    expect(peak).toBe(3);
  });
  it('reads WAV lengths', () => {
    expect(wavMs(wav(500))).toBeCloseTo(500);
    expect(wavMs(new ArrayBuffer(100))).toBeNull();
  });
});

describe('ATLAS', () => {
  const arc = {
    name: 'Quiet Geometry', blurb: 'Something under the ice is building.',
    missions: [
      { name: 'First Frost', subtitle: 'Shallow contact', biome: 'glacier', mapWish: 'one gate, serpentine', waveNotes: 'Light probes.', newEnemies: ['skitter'], story: 'Voids below.' },
      { name: 'Buried Chords', subtitle: 'It moves', biome: 'atlantis', mapWish: '', newEnemies: ['burrower'], story: 'Labourers, not soldiers.' },
      { name: 'First Frost', subtitle: 'It speaks', biome: 'orbital', mapWish: 'two gates, ring', waveNotes: 'Everything.' },
    ],
  };
  const talk = {
    briefing: [{ speaker: 'vesta', cue: 'warm', text: 'The ice is moving.' }, { speaker: 'cantor', text: 'Hello.' }, { speaker: 'rook', text: 'I would like it to stop.' }, { speaker: 'rook', text: 'I packed a Drone Bay for this.' }],
    beats: [{ on: 'waveStart', wave: 99, lines: [{ speaker: 'vesta', text: 'Here they come.' }] }, { on: 'explosion', lines: [{ speaker: 'vesta', text: 'No.' }] }, { on: 'firstSeen', kind: 'dragon', lines: [{ speaker: 'vesta', text: 'No.' }] }, { on: 'victory', lines: [{ speaker: 'bob', text: 'No.' }] }],
    debriefWin: [{ speaker: 'rook', text: 'Still standing.' }], debriefLoss: [],
  };
  const playable = (x: Awaited<ReturnType<typeof writeExpansion>>): void => {
    expect(x.missions.length).toBeGreaterThanOrEqual(3);
    expect(x.missions.length).toBeLessThanOrEqual(5);
    expect(new Set(x.missions.map((m) => m.name)).size).toBe(x.missions.length);
    x.missions.forEach((m, i) => {
      expect(m.mapWish && m.subtitle && m.waveNotes).toBeTruthy();
      expect(m.briefing.length).toBeGreaterThanOrEqual(2);
      expect(m.debriefWin.length && m.debriefLoss.length && m.dialogue.length).toBeTruthy();
      expect(m.dialogue.length).toBeLessThanOrEqual(5);
      if (m.allowedEnemies.includes('burrower')) expect(m.allowedTowers).toContain('quake');
      if (m.allowedEnemies.includes('shade')) expect(m.allowedTowers).toContain('beacon');
      if (i) for (const k of x.missions[i - 1].allowedTowers) expect(m.allowedTowers).toContain(k);
      for (const b of m.dialogue) if ('wave' in b.trigger) expect(b.trigger.wave).toBeLessThan(m.waveCount);
    });
    expect(x.missions.at(-1)?.bossWaves).toEqual([x.missions.at(-1)!.waveCount - 1]);
  };

  it('repairs what the model wrote', async () => {
    const x = await writeExpansion(fakeClient((r) => JSON.stringify(r.messages[1].content.includes('WRITE MISSION') ? talk : arc)), 'ice', { seed: 5 });
    playable(x);
    expect(x).toMatchObject({ name: 'Quiet Geometry', source: 'llm' });
    expect(x.missions[0].briefing.map((l) => l.text)).toEqual(['The ice is moving.', 'I would like it to stop.']);
    expect(x.missions[0].dialogue[0].trigger).toEqual({ on: 'waveStart', wave: x.missions[0].waveCount - 1 });
    expect(x.missions[1].allowedEnemies).toContain('burrower');
  });
  it('leaves connections free for the mission that may be running', async () => {
    let active = 0;
    let peak = 0;
    const client = fakeClient(async (r) => {
      peak = Math.max(peak, ++active);
      await tick();
      active--;
      return JSON.stringify(r.messages[1].content.includes('WRITE MISSION') ? talk : arc);
    });
    playable(await writeExpansion(client, 'ice', { seed: 5, missions: 5 }));
    expect(client.calls).toHaveLength(6);
    expect(peak).toBe(2);
  });
  it('keeps the arc when the dialogue fails', async () => {
    const x = await writeExpansion(fakeClient((r) => (r.messages[1].content.includes('WRITE MISSION') ? null : JSON.stringify(arc))), 'ice', { seed: 5, missions: 4 });
    playable(x);
    expect(x.source).toBe('mixed');
    expect(x.missions).toHaveLength(4);
  });
  it('falls back to a deterministic template', async () => {
    for (const client of [fakeClient(null), fakeClient('{"missions": 3}'), fakeClient('', { llm: false })]) {
      const x = await writeExpansion(client, 'a volcano', { seed: 9, missions: 5 });
      playable(x);
      expect(x).toEqual(templateExpansion('a volcano', { seed: 9, missions: 5 }));
      expect(x.missions[0].biome).toBe('caldera');
    }
  });
  it('carries out what the plan orders: ground, attack, twist, and towers left out', async () => {
    const order = {
      name: 'Heavy Iron', blurb: 'Guns.', withhold: ['lance', 'arc', 'quake', 'nonsense'],
      missions: [
        { name: 'The Throat', shape: 'gauntlet_loop', gates: 1, airLanes: 0, attack: 'column', rhythm: 'ambush', twist: 'swift_tide', newEnemies: ['burrower'] },
        { name: 'The Slag', shape: 'open_field', gates: 2, floor: 'none', attack: 'flight', airLanes: 0, twist: 'no_refunds', road: 'long' },
        { name: 'The Ring', shape: 'ring', gates: 9, attack: 'pincer', twist: 'no_refunds', length: 'short' },
      ],
    };
    // cut off by the token limit: what is there still counts
    const reply = `${JSON.stringify(order).slice(0, -2)}, {"name": "The Fou`;
    const x = await writeExpansion(fakeClient((r) => (r.messages[1].content.includes('WRITE MISSION') ? JSON.stringify(talk) : reply)), 'guns', { seed: 5, missions: 3 });
    expect(x.missions.map((m) => [m.ground.shape, m.ground.gates, m.lead, m.mutators])).toEqual([
      ['gauntlet_loop', 1, 'column', []], ['open_field', 2, 'flight', ['no_refunds']], ['ring', 3, 'pincer', []],
    ]);
    expect(x.missions[1].ground).toMatchObject({ airLanes: 1, floor: 0.6, road: 1.25 });
    for (const m of x.missions) {
      for (const k of ['lance', 'arc', 'quake'] as const) expect(m.allowedTowers).not.toContain(k);
      expect(m.allowedEnemies).not.toContain('burrower'); // only the Quake answers it
    }
    expect(x.missions[1].allowedEnemies).toContain('wisp');
    expect(x.missions[2].waveCount).toBeGreaterThanOrEqual(16);
  });
  it('asks once more when a reply is useless', async () => {
    let bad = 2;
    const x = await writeExpansion(fakeClient((r) => (bad-- > 1 ? 'I would rather not.' : JSON.stringify(r.messages[1].content.includes('WRITE MISSION') ? talk : arc))), 'ice', { seed: 5 });
    expect(x).toMatchObject({ name: 'Quiet Geometry', source: 'llm', repairs: 1 });
  });
  it('unlocks everything in time for every length', () => {
    for (const n of [3, 4, 5]) {
      const steps = progression(n);
      expect(steps[n - 1].towers).toHaveLength(11);
      expect(steps[0].towers).toContain('sentry');
      expect(steps[n - 1].enemies).toContain('cantor');
    }
  });
});
