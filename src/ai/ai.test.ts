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
import { gateName, resolveNear } from './digest';
import { CONTEXTS, makeContext, makeDigest, makeSummary } from './fixtures';
import { MAX_MEMORIES, NEMESIS_KEY, NemesisMemory, grounded, heuristicMemory, mergeMemories, readHabits } from './nemesis';
import { checkCommands, describeCommand, isQuestion, parseOrder, quickOrder } from './orders';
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
  it('names one tower or several as the Warden did', () => {
    const up = { cmd: 'upgrade', which: 'kind', tower: 'sentry' } as const;
    expect(describeCommand(up, d, 'upgrade the sentry')).toBe('Upgrading the Sentry');
    expect(describeCommand(up, d, 'upgrade the sentries')).toBe('Upgrading the Sentries');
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
    expect((await say('On it, Warden.').ask('Sell this one', digest))).toMatchObject({ commands: [], text: expect.stringMatching(/which tower/) as string });
    expect((await say('Selling the Lance.').ask('Sell this one', digest)).commands).toEqual([{ cmd: 'sell', which: 'selected' }]);
    expect((await say('Placing it by the east gate would cover the bend.').ask('Where would you put a Sentry?', digest)).commands).toEqual([]);
    const off = setup(fakeClient(null, { llm: false })).a;
    for (const q of ['Take down that Husk!', 'What would you sell?', 'Never sell the Lance']) expect((await off.ask(q, digest)).commands, q).toEqual([]);
  });
  it('answers reflex orders without waiting for the model', async () => {
    const client = fakeClient('{}');
    expect((await setup(client).a.ask('pause', makeDigest())).commands).toEqual([{ cmd: 'pause' }]);
    expect(client.calls).toHaveLength(0);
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
