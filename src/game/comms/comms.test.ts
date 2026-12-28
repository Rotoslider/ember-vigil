import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LESSONS_KEY, VOICE_PRIORITY, gateName, persona, type CrewLessons } from '../../ai';
import type { AiClient, ChatRequest, ChatResult } from '../../core/ai';
import { crewPlays, learnedBy, playbookOf, seatCrew, setCrew, setLearned, setPlaybooks } from '../../core/crew';
import { ABILITY_KINDS, CELL, DEFAULT_SETTINGS, ENEMY_KINDS, TOWER_KINDS } from '../../core/types';
import type { DialogueBeat, MissionDef, WavePlan } from '../../core/types';
import { TOWERS } from '../../data';
import { planCost } from '../../director';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import type { Sim, SimEvent } from '../../sim';
import { group, mkSandbox, mkSim, plan, run, runUntil, spawn } from '../../sim/testkit';
import { emptyHud } from '../mission/hud';
import type { MissionCommands, MissionRuntime } from '../types';
import { ALERT_PRIORITY, ANNOUNCE_PRIORITY, acquireHub, releaseHub } from './hub';
import { SETTLE_S, carryOut } from './council';
import { CREW_NOTES_KEY, battleNote, createNotesModule, type BattleFacts, type BattleNotes } from './notes';
import { createLessonsModule, lessonsWritten } from './lessons';
import { announcement, BeatRunner, createCommsModule, createCouncilModule, createDirectorModule, executeCommands, WavePlanner, type CouncilModule } from './index';
import { linesInOrder } from './beats';
import { DigestBuilder } from './digest';
import { intelAccuracy } from './director';
import type { ExecutorDeps } from './orders';
import { chooseSite } from './sites';
import { PushToTalk, type TalkDeps } from './talk';

// ───────────────────────────────────────────────────────────── fakes
const LLM_PLAN = {
  reasoning: 'We saw one gate unguarded.', intent: 'Runners on the open gate', taunt: 'Your west gate sings to us, Warden.',
  groups: [{ kind: 'skitter', share: 100, interval: 0.5, delay: 0, entrance: 'A' }], stratagems: [],
};

interface Fake extends AiClient { asked: ChatRequest[]; spoken: string[]; stored: Map<string, unknown> }
function fakeAi(o: { llm?: boolean; tts?: boolean; stt?: boolean; delay?: number; reply?: (r: ChatRequest) => unknown } = {}): Fake {
  const stored = new Map<string, unknown>();
  const f: Fake = {
    asked: [], spoken: [], stored,
    status: async () => ({ server: true, llm: o.llm ?? true, tts: o.tts ?? false, stt: o.stt ?? false }),
    chat(req) {
      f.asked.push(req);
      return new Promise<ChatResult | null>((resolve) => {
        const t = setTimeout(() => {
          const r = o.reply?.(req) ?? (req.tag === 'director' ? LLM_PLAN : '[dry] A plain line for the test.');
          resolve(typeof r === 'string' ? { text: r, ms: 1 } : { text: JSON.stringify(r), json: r, ms: 1 });
        }, o.delay ?? 10);
        req.signal?.addEventListener('abort', () => { clearTimeout(t); resolve(null); });
      });
    },
    tts: async (r) => { f.spoken.push(r.text); return null; },
    stt: async () => 'pause',
    store: {
      get: async <T>(k: string) => (stored.get(k) ?? null) as T | null,
      set: async (k, v) => { stored.set(k, v); return true; },
      list: async () => [...stored.keys()], remove: async (k) => stored.delete(k),
    },
  };
  return f;
}

function mkMission(over: Partial<MissionDef> = {}): MissionDef {
  return {
    id: 'test', chapter: 1, index: 9, name: 'Test', map: SAMPLE_MAP_A, waves: [], directorMode: 'unbound', startFlux: 450,
    allowedTowers: [...TOWER_KINDS], allowedAbilities: [...ABILITY_KINDS], allowedEnemies: [...ENEMY_KINDS], briefing: [], debriefWin: [],
    debriefLoss: [], dialogue: [], interWaveTime: 12, insightReward: 1, ...over,
  };
}

function mkRuntime(sim: Sim, ai: AiClient, mission = mkMission(), mode: 'campaign' | 'skirmish' = 'campaign') {
  const log: { speaker: string; text: string; kind: string }[] = [];
  const alerts: string[] = [];
  const hudState = { ...emptyHud(), speed: 1 };
  const calls = { intent: '', preview: [] as unknown[] };
  /** What a module did to the battle itself: stood it still, handed the building to the bot. */
  const stage = { held: false, bot: [] as (string | boolean)[] };
  const commands = {
    setSpeed: (v: number) => { hudState.paused = v === 0; if (v) hudState.speed = v; }, callNextWave: () => { sim.callNextWave(); }, focusHearth() {},
  } as unknown as MissionCommands;
  const rt = {
    services: {
      ai, audio: { voice: {} }, settings: () => DEFAULT_SETTINGS, profile: () => ({ codex: [], tech: [] }),
      ui: { hud: { peek: () => hudState }, screen: { peek: () => 'mission' }, pauseMenu: { peek: () => false } },
    },
    launch: { mission, difficulty: 'warden', mode, campaignId: null, seed: 7, mutators: [], waveCount: 8 },
    sim, commands, chorusLog: [], nemesisNote: null,
    hud: {
      pushAlert: (t: string) => alerts.push(t), pushComms: (e: (typeof log)[number]) => log.push(e), setIntent: (t: string) => { calls.intent = t; },
      setPreview: (p: unknown[]) => { calls.preview = p; }, setSpeaking() {}, setAdvisorBusy() {}, setListening() {},
    },
    registerCommands: (p: Partial<MissionCommands>) => { Object.assign(commands, p); },
    selectedTowerId: () => 0, selectTower() {}, focusCamera() {}, time: () => sim.state.time,
    hold: (on: boolean) => { stage.held = on; }, autoplay: (bot: string | boolean) => { stage.bot.push(bot); },
  } as unknown as MissionRuntime;
  return { rt, log, alerts, calls, stage };
}

const ev = (e: Partial<SimEvent> & { type: SimEvent['type'] }): SimEvent => e as SimEvent;
const say = (text: string) => [{ speaker: 'vesta' as const, text }];

// ───────────────────────────────────────────────────────────── beats
describe('BeatRunner', () => {
  const beats: DialogueBeat[] = [
    { trigger: { on: 'missionStart' }, lines: say('start'), once: true },
    { trigger: { on: 'waveStart', wave: 2 }, lines: say('w2') },
    { trigger: { on: 'coreLost', remaining: 1 }, lines: say('one left'), once: true },
    { trigger: { on: 'coreLost' }, lines: say('lost') },
    { trigger: { on: 'firstSeen', kind: 'husk' }, lines: say('husk'), once: true },
    { trigger: { on: 'firstKill', kind: 'husk' }, lines: say('dead husk') },
    { trigger: { on: 'towerBuilt', kind: 'rail' }, lines: say('rail'), once: true },
    { trigger: { on: 'firstCoreTaken' }, lines: say('taken') },
    { trigger: { on: 'bossSpawn' }, lines: say('boss'), once: true },
    { trigger: { on: 'victory' }, lines: say('won') },
  ];
  const texts = (b: DialogueBeat[]): string[] => b.flatMap((x) => x.lines.map((l) => l.text));

  it('matches every trigger, 0-based waves, once', () => {
    const r = new BeatRunner(beats);
    expect(texts(r.start())).toEqual(['start']);
    expect(r.start()).toEqual([]);
    expect(r.match(ev({ type: 'waveStart', wave: 1 }))).toEqual([]);
    expect(texts(r.match(ev({ type: 'waveStart', wave: 2 })))).toEqual(['w2']);
    expect(r.match(ev({ type: 'waveStart', wave: 2 }))).toEqual([]); // again after a rewind
    expect(texts(r.seen('husk'))).toEqual(['husk']);
    expect(r.seen('husk')).toEqual([]);
    expect(texts(r.match(ev({ type: 'enemyDeath', kind: 'husk' })))).toEqual(['dead husk']);
    expect(r.match(ev({ type: 'enemyDeath', kind: 'husk' }))).toEqual([]);
    expect(texts(r.match(ev({ type: 'towerBuilt', kind: 'rail' })))).toEqual(['rail']);
    expect(r.match(ev({ type: 'towerBuilt', kind: 'rail' }))).toEqual([]);
    expect(texts(r.match(ev({ type: 'coreGrabbed' })))).toEqual(['taken']);
    expect(r.match(ev({ type: 'coreGrabbed' }))).toEqual([]);
    expect(texts(r.match(ev({ type: 'enemySpawn', kind: 'cantor' })))).toEqual(['boss']);
    expect(r.match(ev({ type: 'gameOver', outcome: 'defeat' }))).toEqual([]);
    expect(texts(r.match(ev({ type: 'gameOver', outcome: 'victory' })))).toEqual(['won']);
  });

  it('prefers the exact core count and repeats the general beat', () => {
    const r = new BeatRunner(beats);
    expect(texts(r.match(ev({ type: 'coreLost', remaining: 3 })))).toEqual(['lost']);
    expect(texts(r.match(ev({ type: 'coreLost', remaining: 2 })))).toEqual(['lost']);
    expect(texts(r.match(ev({ type: 'coreLost', remaining: 1 })))).toEqual(['one left']);
  });

  it('orders lines by when they are needed', () => {
    expect(linesInOrder(beats)[0].text).toBe('start');
    expect(linesInOrder(beats)).toHaveLength(beats.length);
  });
});

// ───────────────────────────────────────────────────────────── orders
describe('orders on a real sim', () => {
  function deps(sim: Sim, request = '', selected = 0): ExecutorDeps & { looked: { x: number; z: number }[] } {
    const { rt } = mkRuntime(sim, fakeAi());
    const looked: { x: number; z: number }[] = [];
    return {
      sim, digest: new DigestBuilder(rt).build([]), request, commands: rt.commands, looked,
      selectedTowerId: () => selected, selectTower() {}, focusCamera: (p) => looked.push(p),
    };
  }

  it('builds near what was named, on a cell that covers the road', () => {
    for (const near of ['gate a', 'gate b', 'hearth']) {
      const sim = mkSandbox();
      const r = executeCommands([{ cmd: 'build', tower: 'sentry', near }], deps(sim));
      expect(r.failed).toEqual([]);
      const t = sim.state.towers[0];
      const at = near === 'hearth' ? SAMPLE_MAP_A.hearth : SAMPLE_MAP_A.entrances[near === 'gate a' ? 0 : 1];
      expect(Math.hypot(t.cx - at.x, t.cz - at.z)).toBeLessThan(7);
      const range = TOWERS.sentry.levels[0].range;
      const covered = SAMPLE_MAP_A.entrances.flatMap((e) => sim.pathPreview(e.id)).filter((p) => Math.hypot(p.x - t.x, p.z - t.z) <= range);
      expect(covered.length).toBeGreaterThan(3);
      expect(r.done[0]).toMatch(/^Sentry placed .* flux$/);
    }
  });

  it('builds on the ground that was named, or not at all', () => {
    // Seen in the page: "Build a Quake by the northeast gate" put the Quake by the Hearth, where it covers more road.
    const sim = mkSandbox({ startFlux: 100000 });
    const gate = gateName(deps(sim).digest, 'B');
    let built = 0;
    for (;;) {
      const r = executeCommands([{ cmd: 'build', tower: 'sentry', near: 'gate b' }], deps(sim));
      if (r.failed.length) { expect(r.failed).toEqual([`no Sentry: there is no good ground for it by ${gate}`]); break; }
      // Every one of them stands where the report says "by" that gate or "on the road from" it, however full the ground gets.
      expect(r.done[0]).toMatch(new RegExp(`^Sentry placed (?:by|on the road from) ${gate} for \\d+ flux$`));
      if (++built > 400) throw new Error('the ground never fills');
    }
    expect(built).toBeGreaterThan(3);
    // Beside a tower: within a few cells of it.
    const lone = mkSandbox({ startFlux: 100000 });
    const first = lone.build('lance', 2, 2)!;
    executeCommands([{ cmd: 'build', tower: 'sentry', near: 'lance' }], deps(lone));
    const [a, b] = lone.state.towers;
    expect(a.id).toBe(first);
    expect(Math.hypot(a.cx - b.cx, a.cz - b.cz)).toBeLessThanOrEqual(6);
  });

  it('builds beside the tower that the same order has just built', () => {
    // "Quake by the gate and a Stasis next to it": the Quake is not in the report yet when the Stasis is placed (the tester's case:
    // the second half was refused with "I do not know that place").
    const sim = mkSandbox();
    const r = executeCommands([{ cmd: 'build', tower: 'quake', near: 'gate b' }, { cmd: 'build', tower: 'stasis', near: 'quake' }], deps(sim));
    expect(r.failed).toEqual([]);
    const [quake, stasis] = sim.state.towers;
    expect([quake.kind, stasis.kind]).toEqual(['quake', 'stasis']);
    expect(Math.hypot(quake.cx - stasis.cx, quake.cz - stasis.cz)).toBeLessThanOrEqual(6);
    // With a Quake standing elsewhere, it is still the new one that the Stasis stands beside.
    const two = mkSandbox();
    two.build('quake', 2, 2);
    executeCommands([{ cmd: 'build', tower: 'quake', near: 'gate b' }, { cmd: 'build', tower: 'stasis', near: 'quake' }], deps(two));
    const [, fresh, beside] = two.state.towers;
    expect(Math.hypot(fresh.cx - beside.cx, fresh.cz - beside.cz)).toBeLessThanOrEqual(6);
    // A tower that was to stand beside one that is not there is not put somewhere else.
    const none = mkSandbox();
    expect(executeCommands([{ cmd: 'build', tower: 'stasis', near: 'quake' }], deps(none))).toMatchObject({ done: [], failed: ['no Stasis: what it was to stand beside is not there'] });
    expect(none.state.towers).toHaveLength(0);
  });

  it('finds a legal site for every tower, honours an exact cell, and says why not', () => {
    const sim = mkSandbox();
    for (const k of TOWER_KINDS) expect(chooseSite(sim, k).ok, k).toBe(true);
    expect(chooseSite(sim, 'sentry', { exact: { x: 2, z: 2 } })).toMatchObject({ ok: true, cx: 2, cz: 2 });
    expect(chooseSite(sim, 'sentry', { exact: { x: 5, z: 3 } }).ok).toBe(true); // a road cell: next best
    const poor = mkSandbox({ startFlux: 5 });
    const r = executeCommands([{ cmd: 'build', tower: 'rail' }], deps(poor));
    expect(r.done).toEqual([]);
    expect(r.failed[0]).toContain('not enough flux');
  });

  it('spreads auras instead of stacking them', () => {
    const sim = mkSandbox();
    executeCommands([{ cmd: 'build', tower: 'stasis' }, { cmd: 'build', tower: 'stasis' }], deps(sim));
    const [a, b] = sim.state.towers;
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(TOWERS.stasis.levels[0].range);
  });

  it('upgrades the selected tower, a kind, or whatever flux allows', () => {
    const sim = mkSandbox();
    const ids = [sim.build('sentry', 2, 2)!, sim.build('sentry', 3, 2)!, sim.build('lance', 4, 2)!];
    run(sim, 20);
    expect(executeCommands([{ cmd: 'upgrade', which: 'selected' }], deps(sim, '', ids[2])).done[0]).toBe('Lance to Mk II upgrading');
    expect(executeCommands([{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }], deps(sim, 'upgrade the sentries')).done[0]).toBe('2 Sentries upgrading');
    expect(executeCommands([{ cmd: 'upgrade', which: 'all' }], deps(sim)).failed).toHaveLength(1); // all busy
    expect(executeCommands([{ cmd: 'upgrade', which: 'selected' }], deps(sim)).failed).toHaveLength(1); // nothing selected
  });

  it('upgrades one unless the Warden said several', () => {
    const sim = mkSandbox();
    for (const x of [2, 3, 4]) sim.build('sentry', x, 2);
    run(sim, 20);
    expect(executeCommands([{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }], deps(sim, 'Upgrade the Sentry')).done).toEqual(['Sentry to Mk II upgrading']);
    expect(sim.state.towers.filter((t) => t.state === 'upgrading')).toHaveLength(1);
    // "Them" says several, for an upgrade: the other two follow.
    expect(executeCommands([{ cmd: 'upgrade', which: 'kind', tower: 'sentry' }], deps(sim, 'upgrade them')).done).toEqual(['2 Sentries upgrading']);
    expect(sim.state.towers.filter((t) => t.state === 'upgrading')).toHaveLength(3);
  });

  it('sells one unless the Warden said several', () => {
    const sim = mkSandbox();
    sim.build('sentry', 2, 2);
    sim.build('sentry', 3, 2);
    sim.build('sentry', 4, 2);
    executeCommands([{ cmd: 'sell', which: 'kind', tower: 'sentry' }], deps(sim, 'sell the sentry'));
    expect(sim.state.towers).toHaveLength(2);
    // "Them" is not enough for a sale: one.
    executeCommands([{ cmd: 'sell', which: 'kind', tower: 'sentry' }], deps(sim, 'sell them'));
    expect(sim.state.towers).toHaveLength(1);
    sim.build('sentry', 2, 2);
    // "One of the Sentries" is one of them (seen in the page: both were sold).
    sim.build('sentry', 3, 2);
    executeCommands([{ cmd: 'sell', which: 'kind', tower: 'sentry' }], deps(sim, 'Sell one of the Sentries'));
    expect(sim.state.towers).toHaveLength(2);
    executeCommands([{ cmd: 'sell', which: 'kind', tower: 'sentry' }], deps(sim, 'sell the sentries'));
    expect(sim.state.towers).toHaveLength(0);
  });

  it('aims abilities at something sensible or keeps them', () => {
    const sim = mkSandbox();
    const lance = { cmd: 'ability', ability: 'orbital_lance' } as const;
    expect(executeCommands([lance, { cmd: 'ability', ability: 'overclock' }, { cmd: 'ability', ability: 'recall_pulse' }], deps(sim)).done).toEqual([]);
    expect(sim.state.abilities.every((a) => a.ready)).toBe(true);
    sim.setWavePlan(plan(0, [group('thrall', 8, 'A', 0.4)]));
    sim.callNextWave();
    run(sim, 6);
    const r = executeCommands([lance], deps(sim));
    expect(r.done[0]).toMatch(/^Orbital Lance on \d+ targets$/);
    const kills = sim.state.stats.kills;
    run(sim, 2);
    expect(sim.state.stats.kills).toBeGreaterThan(kills + 1);
    expect(executeCommands([lance], deps(sim)).failed[0]).toContain('seconds');
  });

  it('runs the clock and the camera', () => {
    const sim = mkSandbox();
    const d = deps(sim);
    const r = executeCommands([{ cmd: 'speed', value: 2 }, { cmd: 'nextWave' }, { cmd: 'nextWave' }, { cmd: 'focus', what: 'entrance', id: 'B' }], d);
    expect(r.done).toEqual(['Speed 2×', 'Wave 1 called in', 'Camera on the northeast gate']);
    expect(r.failed).toEqual(['this wave is still running']);
    expect(r.carried).toEqual([{ cmd: 'speed', value: 2 }, { cmd: 'nextWave' }, { cmd: 'focus', what: 'entrance', id: 'B' }]);
    expect(d.looked[0].x).toBeCloseTo((SAMPLE_MAP_A.entrances[1].x + 0.5) * CELL);
  });
});

// ───────────────────────────────────────────────────────────── planning
describe('WavePlanner', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function mk(ai: AiClient, over: { mode?: MissionDef['directorMode']; llm?: boolean; mute?: boolean } = {}) {
    const sim = mkSim({ interWaveTime: 12 });
    const plans: WavePlan[] = [];
    const thinking: number[] = [];
    const p = new WavePlanner({
      sim, ai, mission: { directorMode: over.mode ?? 'unbound', map: SAMPLE_MAP_A }, useLlm: () => over.llm ?? true, mute: over.mute,
      recall: () => ['It loves Rails.'], onPlan: (x) => plans.push(x), onThinking: (w) => thinking.push(w),
    });
    return { sim, p, plans, thinking };
  }

  it('uses the LLM one wave ahead, with memory in the prompt', async () => {
    const ai = fakeAi({ delay: 7000 });
    const { sim, p, plans, thinking } = mk(ai);
    p.next();
    expect(thinking).toEqual([0]);
    expect(sim.getWavePlan(0)?.source).toBe('heuristic'); // a plan stands from the first moment
    await vi.advanceTimersByTimeAsync(7100);
    expect(plans.map((x) => [x.index, x.source])).toEqual([[0, 'llm']]);
    expect(JSON.stringify(ai.asked[0].messages)).toContain('It loves Rails.');
    sim.callNextWave();
    expect(sim.getWavePlan(0)?.intent).toBe(LLM_PLAN.intent);
    p.next();
    await vi.advanceTimersByTimeAsync(7100);
    expect(plans.map((x) => x.index)).toEqual([0, 1]);
  });

  it('never lets a late plan touch a running wave', async () => {
    const { sim, p, plans } = mk(fakeAi({ delay: 9000 }));
    p.next();
    sim.callNextWave(); // called early while the Chorus is still thinking
    const running = JSON.stringify(sim.getWavePlan(0));
    p.next();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(plans.map((x) => x.index)).toEqual([1]);
    expect(JSON.stringify(sim.getWavePlan(0))).toBe(running);
  });

  it('settles for the baseline at the deadline and at the end of the countdown', async () => {
    const slow = mk(fakeAi({ delay: 1e6 }));
    slow.p.next();
    await vi.advanceTimersByTimeAsync(16_100);
    expect(slow.plans.map((x) => x.source)).toEqual(['heuristic']);
    const close = mk(fakeAi({ delay: 1e6 }));
    close.p.next();
    runUntil(close.sim, () => close.sim.state.wave.countdown < 5);
    close.p.update(1);
    expect(close.plans).toHaveLength(0);
    close.p.update(4); // at 4x, five seconds are gone in a moment
    expect(close.plans).toHaveLength(1);
  });

  it('works without AI and leaves scripts alone', async () => {
    const off = mk(fakeAi({ llm: false }));
    off.p.next();
    await vi.advanceTimersByTimeAsync(1);
    expect(off.plans[0].source).toBe('heuristic');
    const ai = fakeAi();
    const script = mk(ai, { mode: 'script' });
    script.p.next();
    expect(script.plans).toHaveLength(1);
    const setting = mk(ai, { llm: false });
    setting.p.next();
    expect(setting.plans).toHaveLength(1);
    expect(ai.asked).toHaveLength(0);
  });

  it('holds every plan to the authored wave', async () => {
    const waves = [0, 1, 2, 3].map((i) => ({ ...plan(i, [group('thrall', 20, 'A'), group('dart', 5, 'B'), ...(i === 3 ? [group('husk', 2, 'A')] : [])]), source: 'script' as const }));
    const greedy = { groups: [{ kind: 'husk', count: 50, entrance: 'A' }, { kind: 'dart', count: 90, entrance: 'B' }, { kind: 'thrall', count: 80, entrance: 'B' }, { kind: 'cantor', count: 1, entrance: 'A' }] };
    for (const mode of ['adaptive', 'unbound'] as const) for (const llm of [true, false]) {
      const sim = mkSim({ interWaveTime: 12, scriptedWaves: waves, difficulty: 'nightmare' });
      const plans: WavePlan[] = [];
      const p = new WavePlanner({
        sim, ai: fakeAi({ reply: () => greedy }), mission: { directorMode: mode, map: SAMPLE_MAP_A, waves }, useLlm: () => llm, onPlan: (x) => plans.push(x),
      });
      p.next();
      await vi.advanceTimersByTimeAsync(20);
      expect(plans[0].source === 'llm', JSON.stringify(p.trace)).toBe(llm);
      if (mode === 'unbound' && llm) continue; // its own wave, by the wave budget
      const units = (x: WavePlan, kind: string): number => x.groups.filter((g) => g.kind === kind).reduce((n, g) => n + g.count, 0);
      expect(units(plans[0], 'husk') + units(plans[0], 'cantor')).toBe(0);
      const authored = sim.getWaveContext(0).scripted as WavePlan;
      expect(units(authored, 'thrall')).toBe(24); // 20 on Nightmare, scaled once
      expect(Math.abs(planCost(plans[0]).threat - planCost(authored).threat)).toBeLessThanOrEqual(0.1 * planCost(authored).threat);
      expect(sim.getWavePlan(0)).toEqual(plans[0]);
    }
  });

  it('adds the elites of the Paragons mutator to waves the model wrote', async () => {
    const elites = async (mutators: string[]): Promise<{ groups: number; elite: number }> => {
      const sum = { groups: 0, elite: 0 };
      for (let seed = 1; seed <= 60; seed++) {
        const sim = mkSim({ interWaveTime: 12, seed, mutators });
        const p = new WavePlanner({ sim, ai: fakeAi(), mission: { directorMode: 'unbound', map: SAMPLE_MAP_A }, useLlm: () => true, onPlan: (x) => {
          expect(x.source).toBe('llm');
          sum.groups += x.groups.length;
          sum.elite += x.groups.filter((g) => g.elite).length;
        } });
        p.next();
        await vi.advanceTimersByTimeAsync(20);
      }
      return sum;
    };
    expect((await elites([])).elite).toBe(0);
    const { groups, elite } = await elites(['paragons']);
    expect(elite / groups).toBeGreaterThan(0.08);
    expect(elite / groups).toBeLessThan(0.35);
  });

  it('gives the same plan again after a rewind, and drops taunts when muted', async () => {
    const ai = fakeAi();
    const { sim, p, plans } = mk(ai, { mute: true });
    p.next();
    await vi.advanceTimersByTimeAsync(20);
    sim.callNextWave();
    const cp = sim.snapshot();
    p.next();
    await vi.advanceTimersByTimeAsync(20);
    run(sim, 5);
    sim.restore(cp);
    p.next();
    expect(plans.map((x) => x.index)).toEqual([0, 1, 1]);
    expect(plans[2]).toEqual(plans[1]);
    expect(sim.getWavePlan(1)?.source).toBe('llm');
    expect(ai.asked).toHaveLength(2);
    expect(plans.every((x) => !x.taunt)).toBe(true);
  });

  it('reads the enemy better with Beacons', () => {
    expect(intelAccuracy('recruit', [], [])).toBe(1);
    expect(intelAccuracy('nightmare', [{ level: 2 }], [])).toBeGreaterThan(intelAccuracy('nightmare', [], []));
  });
});

// ───────────────────────────────────────────────────────────── modules together
describe('modules', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  async function boot(ai: Fake, mission: MissionDef, sim = mkSim({ missionId: mission.id })) {
    const r = mkRuntime(sim, ai, mission);
    const pending = Promise.all([createDirectorModule(r.rt), createCommsModule(r.rt)]);
    await vi.advanceTimersByTimeAsync(20);
    const mods = await pending;
    /** Drive sim and modules together, 0.1 s a frame. */
    const play = async (sec: number): Promise<void> => {
      for (let t = 0; t < sec; t += 0.1) {
        for (let i = 0; i < 3; i++) sim.step();
        const events = sim.drainEvents();
        for (const m of mods) { m.onEvents(events); m.update(0.1); }
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    return { ...r, sim, mods, play };
  }

  it('plans, taunts, logs and remembers', async () => {
    const ai = fakeAi();
    const m = await boot(ai, mkMission());
    expect(m.calls.preview).not.toHaveLength(0);
    expect(m.calls.intent).toBe('A plain line for the test.');
    m.sim.callNextWave();
    await m.play(12);
    expect(m.rt.chorusLog).toEqual([{ wave: 1, intent: LLM_PLAN.intent, reasoning: LLM_PLAN.reasoning, source: 'llm' }]);
    expect(m.log.filter((l) => l.kind === 'taunt').map((l) => l.speaker)).toEqual(['cantor']);
    const ends = Promise.all(m.mods.map((x) => x.onEnd?.({ victory: false, summary: m.sim.summary() })));
    await vi.advanceTimersByTimeAsync(10_000);
    await ends;
    expect(m.rt.nemesisNote).toBeTruthy();
    expect(ai.stored.has('nemesis')).toBe(true);
    m.mods.forEach((x) => x.dispose());
  });

  it("lets a crew member in the Cantor's seat say what the model wrote as them or a line of their own, never the Cantor's", async () => {
    const ilse = { name: 'Ilse', persona: 'Plays the attack, and plays to win. Courteous and patient.' };
    const taunts = async (ai: Fake, lines: Record<string, string[]>): Promise<string[]> => {
      setCrew(seatCrew({ seats: { cantor: 'ilse' }, members: { ilse: { ...ilse, lines } } }).crew);
      const m = await boot(ai, mkMission());
      m.sim.callNextWave();
      await m.play(12);
      m.mods.forEach((x) => x.dispose());
      return m.log.filter((l) => l.kind === 'taunt').map((l) => l.text);
    };
    crewPlays(true);
    try {
      expect(await taunts(fakeAi(), {})).toEqual([LLM_PLAN.taunt]);
      // What the model wrote for her from the defenders' side of the field is not said: a line of her own is, or nothing.
      const friendly = (): Fake => fakeAi({ reply: (req) => (req.tag === 'director' ? { ...LLM_PLAN, taunt: 'We held the west gate well tonight, Warden.' } : undefined) });
      expect(await taunts(friendly(), { taunt: ['My move, Warden.'] })).toEqual(['My move, Warden.']);
      expect(await taunts(friendly(), {})).toEqual([]);
      // Without a model the wave is the game's own, and so would its taunt be.
      expect(await taunts(fakeAi({ llm: false }), { taunt: ['My move, Warden.'] })).toEqual(['My move, Warden.']);
      expect(await taunts(fakeAi({ llm: false }), {})).toEqual([]);
      crewPlays(false);
      expect(await taunts(fakeAi({ llm: false }), { taunt: ['My move, Warden.'] })).not.toContain('My move, Warden.');
    } finally {
      setCrew(null);
      crewPlays(false);
    }
  });

  it('keeps the Cantor silent early in the campaign', async () => {
    const m = await boot(fakeAi(), mkMission({ index: 1 }));
    m.sim.callNextWave();
    await m.play(12);
    expect(m.log.some((l) => l.speaker === 'cantor')).toBe(false);
  });

  it('plays the script, raises alerts and works with every service down', async () => {
    const ai = fakeAi({ llm: false });
    const dialogue: DialogueBeat[] = [
      { trigger: { on: 'missionStart' }, lines: say('We are live.'), once: true }, { trigger: { on: 'waveStart', wave: 0 }, lines: say('Here they come.'), once: true },
    ];
    const m = await boot(ai, mkMission({ dialogue }));
    await m.play(3);
    m.rt.commands.askAdvisor('build a sentry near the hearth');
    await m.play(4);
    expect(m.sim.state.towers).toHaveLength(1);
    m.sim.callNextWave();
    await m.play(20);
    const lines = m.log.map((l) => l.text);
    expect(lines.indexOf('We are live.')).toBe(0);
    expect(lines).toContain('Here they come.');
    expect(m.alerts.some((a) => a.startsWith('New contact'))).toBe(true);
    expect(m.log.some((l) => l.kind === 'system' && l.text.includes('Sentry placed'))).toBe(true);
    expect(ai.asked).toHaveLength(0);
  });

  it('announces a Burrower by its furrow, while a Quake can still reach it', async () => {
    const sim = mkSandbox();
    const beat: DialogueBeat = { trigger: { on: 'firstSeen', kind: 'burrower' }, lines: say('Follow the furrow.') };
    const { rt, log, alerts } = mkRuntime(sim, fakeAi({ llm: false }), mkMission({ dialogue: [beat] }));
    const comms = await createCommsModule(rt);
    comms.update?.(0.1);
    const e = spawn(sim, 'burrower', 'A');
    comms.update?.(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(e.burrowed).toBe(true);
    expect(alerts).toContain('New contact: Burrower');
    expect(log.map((l) => l.text)).toContain('Follow the furrow.');
    expect(new DigestBuilder(rt).build([]).enemies.burrower).toBe(1);
    comms.dispose?.();
  });

  it('gives every alert about a place or a core its target', async () => {
    const m = await boot(fakeAi({ llm: false }), mkMission());
    const got: [string, unknown][] = [];
    (m.rt.hud as unknown as { pushAlert(t: string, l: string, f?: unknown): void }).pushAlert = (t, _l, f) => { got.push([t, f]); };
    const pad = m.sim.build('sentry', 8, 6) ?? m.sim.build('sentry', 7, 5);
    const tower = m.sim.state.towers.find((t) => t.id === pad)!;
    const jam = ev({ type: 'towerJammed', id: tower.id, duration: 2, source: 'hexer' });
    const events = [
      ev({ type: 'coreGrabbed' }), ev({ type: 'coreDropped' }), ev({ type: 'coreLost', remaining: 3 }), ev({ type: 'enemySpawn', kind: 'cantor', x: 5, z: 6 }),
      ev({ type: 'stratagem', kind: 'burrow_strike', phase: 'warn', x: 7, z: 8 }), ev({ type: 'stratagem', kind: 'enrage', phase: 'start', x: 1, z: 1 }), jam, jam,
    ];
    m.mods.forEach((x) => x.onEvents(events));
    expect(got).toEqual([
      ['Core taken', 'core'], ['Core dropped', 'core'], ['Core lost, 3 left', 'core'], ['Cantor has entered the field', { x: 5, z: 6 }],
      ['Stratagem: Burrow Strike', { x: 7, z: 8 }], ['Stratagem: Enrage', undefined], ['Sentry jammed', { x: tower.x, z: tower.z }],
    ]);
    m.mods.forEach((x) => x.dispose());
  });

  describe('with a voice', () => {
    afterEach(() => { vi.unstubAllGlobals(); });
    /** Speech that takes `fetchMs` to arrive and `playMs` to say. */
    async function voiced(dialogue: DialogueBeat[], fetchMs: number, playMs: number) {
      const ai = fakeAi({ llm: false, tts: true });
      ai.tts = () => new Promise((r) => setTimeout(() => r(new ArrayBuffer(100)), fetchMs));
      const m = await boot(ai, mkMission({ dialogue }));
      const heard: { at: number; stopped: boolean }[] = [];
      Object.assign(m.rt.services.audio, { voice: {
        play() {
          const h = { at: Date.now(), stopped: false };
          heard.push(h);
          let end = (): void => undefined;
          const done = new Promise<void>((r) => { end = r; setTimeout(r, playMs); });
          return { done, stop() { h.stopped = true; end(); } };
        },
      } });
      const hub = acquireHub(m.rt);
      return { ...m, hub, heard, close: () => { releaseHub(m.rt); m.mods.forEach((x) => x.dispose()); } };
    }

    it('says nothing while the Warden speaks into the microphone', async () => {
      const m = await voiced([], 0, 1000);
      await m.play(2);
      const before = m.heard.length;
      void m.hub.say({ speaker: 'vesta', text: 'The first remark.' });
      void m.hub.say({ speaker: 'vesta', text: 'The second remark.' });
      await vi.advanceTimersByTimeAsync(100);
      expect(m.heard).toHaveLength(before + 1);
      m.hub.setListening(true);
      await vi.advanceTimersByTimeAsync(3000);
      expect(m.heard[before].stopped).toBe(true);
      expect(m.heard).toHaveLength(before + 1);
      m.hub.setListening(false);
      await vi.advanceTimersByTimeAsync(500);
      expect(m.heard).toHaveLength(before + 2);
      m.close();
    });

    it('keeps the script for a Warden who has switched to another tab', async () => {
      const page = Object.assign(new EventTarget(), { hidden: false });
      vi.stubGlobal('document', page);
      const m = await voiced([], 0, 1000);
      m.hub.story([...say('One.'), ...say('Two.')]);
      await vi.advanceTimersByTimeAsync(100);
      const before = m.heard.length;
      page.hidden = true;
      page.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(9000);
      expect(m.heard).toHaveLength(before);
      page.hidden = false;
      page.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(100);
      expect(m.heard).toHaveLength(before + 1);
      m.close();
    });

    it('is switched off from the Settings screen in the middle of a line', async () => {
      const m = await voiced([], 0, 5000);
      let settings = DEFAULT_SETTINGS;
      Object.assign(m.rt.services, { settings: () => settings });
      m.hub.story([...say('One.'), ...say('Two.')]);
      await vi.advanceTimersByTimeAsync(100);
      const before = m.heard.length;
      Object.assign(m.rt.services.ui, { screen: { peek: () => 'settings' } });
      settings = { ...settings, aiVoices: false };
      await m.play(4);
      expect(m.heard[before - 1].stopped).toBe(true);
      expect(m.heard).toHaveLength(before);
      expect(m.log.map((l) => l.text)).toContain('Two.');
      m.close();
    });
  });

  it('says its last words although onEnd comes before the gameOver event', async () => {
    const m = await boot(fakeAi({ llm: false }), mkMission({ dialogue: [{ trigger: { on: 'defeat' }, lines: say('It is dark, Warden.'), once: true }] }));
    let done = false;
    const ends = Promise.all(m.mods.map((x) => x.onEnd?.({ victory: false, summary: m.sim.summary() }))).then(() => { done = true; });
    m.mods.forEach((x) => x.onEvents([ev({ type: 'gameOver', outcome: 'defeat', coresKept: 0, coresTotal: 8 })]));
    await vi.advanceTimersByTimeAsync(500);
    expect(m.log.map((l) => l.text)).toContain('It is dark, Warden.');
    expect(done).toBe(false); // still speaking
    await vi.advanceTimersByTimeAsync(9000);
    await ends;
    expect(done).toBe(true);
  });

  const order = (text: string, commands: unknown[]) => (r: ChatRequest): unknown => (r.json && r.tag === 'advisor' ? { speaker: 'vesta', text, commands } : undefined);

  it('means the tower that was selected when the Warden spoke', async () => {
    const m = await boot(fakeAi({ delay: 1500, reply: order('Selling it.', [{ cmd: 'sell', which: 'selected' }]) }), mkMission(), mkSandbox());
    const [bad, good] = [m.sim.build('scorch', 2, 2)!, m.sim.build('sentry', 3, 2)!];
    let selected = bad;
    (m.rt as { selectedTowerId: () => number }).selectedTowerId = () => selected;
    m.rt.commands.askAdvisor('Sell this one');
    selected = good; // a second later the Warden looks at another one
    await m.play(3);
    expect(m.sim.state.towers.map((t) => t.id)).toEqual([good]);
    m.mods.forEach((x) => x.dispose());
  });

  /** The earlier exchanges that went along with the last message to the model. */
  const replayed = (ai: Fake): unknown[] => ai.asked.filter((r) => r.json && r.tag === 'advisor').at(-1)!.messages.slice(2, -1).filter((x) => x.role === 'assistant').map((x) => JSON.parse(x.content) as unknown);

  it('drops an order that was given before a rewind', async () => {
    const ai = fakeAi({ delay: 1500, reply: order('Building a Sentry.', [{ cmd: 'build', tower: 'sentry' }]) });
    const m = await boot(ai, mkMission(), mkSandbox());
    m.rt.commands.askAdvisor('build a sentry');
    m.rt.commands.askAdvisor('build another sentry');
    await m.play(0.5);
    m.mods.forEach((x) => x.resync());
    await m.play(5);
    expect(m.sim.state.towers).toHaveLength(0);
    expect(m.log.filter((l) => l.text.startsWith('Undone by the rewind'))).toHaveLength(2);
    expect(m.log.some((l) => l.text === 'Building a Sentry.')).toBe(false);
    m.rt.commands.askAdvisor('build a sentry');
    await m.play(3);
    expect(m.sim.state.towers).toHaveLength(1);
    // The model is not told of orders that the rewind undid.
    expect(replayed(ai)).toEqual([]);
    m.rt.commands.askAdvisor('and another');
    await m.play(3);
    expect(replayed(ai)).toEqual([{ speaker: 'vesta', text: 'Building a Sentry.', commands: [{ cmd: 'build', tower: 'sentry' }] }]);
    m.mods.forEach((x) => x.resync());
    m.rt.commands.askAdvisor('and one more');
    await m.play(3);
    expect(replayed(ai)).toEqual([]);
    m.mods.forEach((x) => x.dispose());
  });

  it('does not start over in a battle that began on another page', async () => {
    const dialogue: DialogueBeat[] = [
      { trigger: { on: 'missionStart' }, lines: say('We are live.'), once: true }, { trigger: { on: 'waveStart', wave: 0 }, lines: say('Wave one.') },
      { trigger: { on: 'waveClear', wave: 0 }, lines: say('Clear.') }, { trigger: { on: 'firstSeen', kind: 'husk' }, lines: say('A Husk.'), once: true },
      { trigger: { on: 'firstKill', kind: 'husk' }, lines: say('One down.') }, { trigger: { on: 'towerBuilt', kind: 'sentry' }, lines: say('A Sentry.'), once: true },
      { trigger: { on: 'towerBuilt', kind: 'rail' }, lines: say('A Rail.'), once: true }, { trigger: { on: 'waveStart', wave: 1 }, lines: say('Wave two.') },
    ];
    const mission = mkMission({ dialogue });
    const before = mkSim({ missionId: mission.id });
    before.setWavePlan(plan(0, [group('husk', 12)]));
    for (const [x, z] of [[8, 6], [7, 5]]) before.build('sentry', x, z);
    before.callNextWave();
    runUntil(before, () => before.state.stats.byEnemy.husk.killed > 0, 120);
    expect(before.state.wave).toMatchObject({ index: 0, inProgress: true });

    const m = await boot(fakeAi({ llm: false }), mission);
    m.sim.restore(before.snapshot());
    m.mods.forEach((x) => x.resync());
    await m.play(8);
    const texts = (): string[] => m.log.map((l) => l.text);
    for (const old of ['We are live.', 'Wave one.', 'A Husk.', 'One down.', 'A Sentry.']) expect(texts()).not.toContain(old);
    expect(m.alerts.some((a) => a.startsWith('New contact: Husk'))).toBe(false);
    // What has not happened yet still gets its lines.
    m.mods.forEach((x) => x.onEvents([ev({ type: 'towerBuilt', kind: 'rail' }), ev({ type: 'waveClear', wave: 0 }), ev({ type: 'waveStart', wave: 1 })]));
    await m.play(8);
    for (const next of ['A Rail.', 'Clear.', 'Wave two.']) expect(texts()).toContain(next);
    m.mods.forEach((x) => x.dispose());
  });

  it('does not claim what did not happen', async () => {
    const ai = fakeAi({ reply: (r) => (r.json && r.tag === 'advisor' ? { speaker: 'vesta', text: 'Firing the recall pulse now.', commands: [{ cmd: 'ability', ability: 'recall_pulse' }] } : undefined) });
    const m = await boot(ai, mkMission());
    m.rt.commands.askAdvisor('fire the recall pulse');
    await m.play(6);
    expect(m.log.some((l) => l.text.includes('Firing'))).toBe(false);
    expect(m.log.some((l) => l.text.includes('no loose cores'))).toBe(true);
    // Nor is the model shown its own words as if they had come true.
    m.rt.commands.askAdvisor('Why not?');
    await m.play(3);
    expect(replayed(ai)).toEqual([{ speaker: 'vesta', text: 'I could not do that, Warden: there are no loose cores to recall.', commands: [] }]);
  });
});

// ───────────────────────────────────────────────────────────── orders that are half carried out
describe('the crew plays', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const SENTRY = { cmd: 'build', tower: 'sentry', near: 'hearth' };
  /** The three seats of the council, by what each is asked for: a line, or a line with orders. */
  const seats = (orders: unknown[] | null): Fake => fakeAi({
    reply: (req) => (req.tag !== 'council' ? undefined : orders === null ? '' : req.json ? { cue: 'steady', text: 'Sentry by the Hearth.', commands: orders } : '[quiet] Thin at the gate.'),
  });
  function boot(ai: Fake, crewPlays = true, carried?: Record<string, unknown>) {
    const sim = mkSim({ interWaveTime: 1e6 });
    const r = mkRuntime(sim, ai, mkMission(), 'skirmish');
    Object.assign(r.rt.launch, { crewPlays, ...(carried ? { carried } : {}) });
    const council = createCouncilModule(r.rt) as CouncilModule;
    /** As the session runs it: the sim steps unless a module holds the battle, and the module is updated every frame. */
    const frame = async (events: SimEvent[] = [], ms = 100): Promise<void> => {
      council.onEvents(events);
      for (let t = 0; t < ms; t += 100) {
        if (!r.stage.held) {
          for (let i = 0; i < 3; i++) sim.step();
          council.onEvents(sim.drainEvents());
        }
        council.update(0.1);
        await vi.advanceTimersByTimeAsync(Math.min(100, ms - t));
      }
    };
    return { ...r, sim, council, frame };
  }
  const cleared = ev({ type: 'waveClear', wave: 0, bonus: 155, flawless: true });

  it('goes on counting where a saved battle stood, and gives its count to be carried over', async () => {
    const m = boot(seats([SENTRY]), true, { council: { decided: 7, alarms: 2, orders: 19, fallbacks: 1 } });
    await m.frame([], 30_000);
    expect(m.council.tally).toEqual({ decided: 8, alarms: 2, orders: 20, fallbacks: 1 });
    expect(m.council.carry?.()).toEqual({ council: { decided: 8, alarms: 2, orders: 20, fallbacks: 1 } });
    m.council.dispose();
    // Nothing that a store gave back is trusted.
    const odd = boot(seats(null), true, { council: { decided: -3, alarms: 'many', orders: Number.NaN } });
    expect(odd.council.tally).toEqual({ decided: 0, alarms: 0, orders: 0, fallbacks: 0 });
    odd.council.dispose();
  });

  it('holds the next wave back before it decides, not the battle, carries out the lead\'s orders and lets the wave come', async () => {
    const m = boot(seats([SENTRY]));
    const countdown = m.sim.state.wave.countdown;
    await m.frame([], 5);
    expect(m.stage.held).toBe(false); // the world runs on
    expect(m.sim.state.wave.held).toBe(true); // the wave waits
    expect(m.sim.state.towers).toHaveLength(0);
    await m.frame([], 30_000);
    expect(m.sim.state.wave.held).toBe(false);
    expect(m.stage.held).toBe(false);
    expect(m.sim.state.wave.countdown).toBeLessThan(countdown); // and its countdown has only now begun to run
    expect(m.sim.state.wave.countdown).toBeGreaterThan(countdown - 30);
    expect(m.sim.state.towers.map((t) => t.kind)).toEqual(['sentry']);
    expect(m.council.tally).toEqual({ decided: 1, alarms: 0, orders: 1, fallbacks: 0 });
    const said = m.log.map((l) => `${l.speaker}: ${l.text}`);
    expect(said[0]).toMatch(/^system: The crew holds this Hearth\. You are watching/);
    expect(said.filter((l) => !l.startsWith('system'))).toEqual(['atlas: Thin at the gate.', 'rook: Sentry by the Hearth.', 'vesta: Sentry by the Hearth.']);
    expect(said.some((l) => /^system: The crew's orders: .*Sentry/.test(l))).toBe(true);
    expect(m.stage.bot).toEqual([]);
    // Nothing new to decide until a wave is over.
    await m.frame([], 5000);
    expect(m.council.tally.decided).toBe(1);
    m.council.dispose();
  });

  it('sells a tower on the crew\'s own order between waves, beside what the sale helps to pay for', async () => {
    // The first council builds a Sentry; the next one sells it, by its id, and builds a Scorch.
    let sentry: number | undefined;
    const ai = fakeAi({
      reply: (req) => (req.tag !== 'council' ? undefined : !req.json ? '[quiet] Thin at the gate.'
        : { cue: 'steady', text: 'As ordered.', commands: sentry === undefined ? [SENTRY] : [{ cmd: 'build', tower: 'scorch', near: 'hearth' }, { cmd: 'sell', which: 'id', id: sentry }] }),
    });
    const m = boot(ai);
    await m.frame([], 30_000);
    expect(m.sim.state.towers.map((t) => t.kind)).toEqual(['sentry']);
    sentry = m.sim.state.towers[0].id;
    await m.frame([cleared], 30_000);
    expect(m.sim.state.towers.map((t) => t.kind)).toEqual(['scorch']);
    expect(m.log.some((l) => l.speaker === 'system' && /^The crew's orders: .*Sentry.* sold for \d+ flux/.test(l.text))).toBe(true);
    expect(m.council.tally).toEqual({ decided: 2, alarms: 0, orders: 3, fallbacks: 0 });
    m.council.dispose();
  });

  it('lets a wave\'s end play out before the council speaks: nothing is frozen, and the reward text has had its time', async () => {
    const ai = seats([SENTRY]);
    const m = boot(ai);
    await m.frame([], 30_000); // the opening council
    const asked = ai.asked.length;
    const lines = m.log.length;
    const t0 = m.sim.state.time;
    // The last creature of the wave has just died: the sim says the wave is clear.
    await m.frame([cleared], 2000);
    expect(m.sim.state.wave.held).toBe(true); // the next wave waits from this moment
    expect(m.stage.held).toBe(false); // the battle does not: beam, death and reward run on
    expect(ai.asked.length).toBe(asked); // and nobody has been asked anything yet
    expect(m.log.length).toBe(lines);
    expect(m.sim.state.time - t0).toBeGreaterThan(1.5); // the reward text at the Hearth lasts a second and a half: it is gone
    await m.frame([], 2500);
    expect(ai.asked.length).toBeGreaterThan(asked); // now the council begins
    const first = m.sim.state.time;
    expect(first - t0).toBeGreaterThanOrEqual(SETTLE_S);
    await m.frame([], 30_000);
    // While it decided and spoke, mission time went on and the battle was never stood still.
    expect(m.sim.state.time - first).toBeGreaterThan(5);
    expect(m.stage.held).toBe(false);
    expect(m.sim.state.wave.held).toBe(false);
    expect(m.council.tally).toMatchObject({ decided: 2, alarms: 0 });
    m.council.dispose();
  });

  it('keeps the next wave waiting until the council has been heard, each line in its turn, and not for ever', async () => {
    // A voice server that needs eight seconds a line and makes one at a time.
    const slow = (ms: number): Fake => {
      const ai = seats([SENTRY]);
      ai.status = async () => ({ server: true, llm: true, tts: true, stt: false });
      let lane: Promise<unknown> = Promise.resolve();
      ai.tts = (r) => {
        ai.spoken.push(r.text);
        const mine = lane.then(() => new Promise<null>((done) => setTimeout(() => done(null), ms)));
        lane = mine;
        return mine;
      };
      return ai;
    };
    const ai = slow(8000);
    const m = boot(ai);
    await m.frame([], 20_000);
    expect(m.sim.state.towers).toHaveLength(1); // the orders are out
    expect(m.sim.state.wave.held).toBe(true); // and the wave still waits for the second and third voice
    await m.frame([], 30_000);
    expect(m.sim.state.wave.held).toBe(false);
    expect(m.council.tally.decided).toBe(1);
    // All three were asked of the voices, whole and in the order said.
    expect(ai.spoken).toEqual(['Thin at the gate.', 'Sentry by the Hearth.', 'Sentry by the Hearth.']);
    m.council.dispose();
    // A voice server that never answers keeps the wave waiting for a bounded time only.
    const stuck = boot(slow(1e9));
    await stuck.frame([], 60_000);
    expect(stuck.sim.state.wave.held).toBe(true);
    await stuck.frame([], 40_000);
    expect(stuck.sim.state.wave.held).toBe(false);
    stuck.council.dispose();
  });

  it('lets the station\'s own routines play a stretch the council gave no answer for, and takes the hands back at the next decision', async () => {
    const m = boot(seats(null));
    await m.frame([], 20_000);
    expect(m.stage).toEqual({ held: false, bot: ['competent'] });
    expect(m.council.tally).toMatchObject({ decided: 0, fallbacks: 1 });
    expect(m.log.some((l) => l.speaker === 'system' && l.text.startsWith('The crew gave no answer that can be used.'))).toBe(true);
    await m.frame([cleared], 20_000);
    expect(m.stage.bot).toEqual(['competent', false, 'competent']);
    expect(m.council.tally.fallbacks).toBe(2);
    m.council.dispose();
  });

  it('ties the hands of whoever watches, not those of the crew', async () => {
    const m = boot(seats([{ cmd: 'nextWave' }]));
    m.rt.commands.selectBuild('sentry');
    m.rt.commands.callNextWave();
    expect(m.alerts.filter((a) => a.startsWith('The crew is playing this one.'))).toHaveLength(2);
    expect(m.sim.state.wave.inProgress).toBe(false);
    await m.frame([], 2000);
    expect(m.sim.state.wave.inProgress).toBe(false); // decided, but they have not been heard yet: the wave is not called in while they speak
    await m.frame([], 30_000);
    expect(m.sim.state.wave.inProgress).toBe(true); // the crew called it in
    expect(m.log.some((l) => /^The crew's orders: .*called in/.test(l.text))).toBe(true);
    m.council.dispose();
  });

  it('decides alone at an alarm, once a wave for each kind, and forgets what it was deciding at a rewind', async () => {
    const ai = seats([]);
    const m = boot(ai);
    await m.frame([], 30_000);
    const grabbed = ev({ type: 'coreGrabbed', coreId: 1, enemyId: 1, from: 'hearth', x: 0, y: 0, z: 0 });
    const before = ai.asked.length;
    await m.frame([grabbed], 300);
    expect(m.stage.held).toBe(true); // an alarm does stop the battle: it must not run while the lead decides
    const frozen = m.sim.state.time;
    await m.frame([], 30_000);
    expect(m.stage.held).toBe(false);
    expect(m.sim.state.time - frozen).toBeLessThan(30); // and it stood still for a part of that time
    expect(ai.asked.length - before).toBe(1); // the lead alone
    expect(m.council.tally).toMatchObject({ decided: 2, alarms: 1 });
    await m.frame([grabbed], 30_000);
    expect(m.council.tally.decided).toBe(2);
    await m.frame([cleared], 2000);
    expect([m.stage.held, m.sim.state.wave.held]).toEqual([false, true]); // between waves again: the wave waits, the battle runs
    m.council.resync();
    expect(m.sim.state.wave.held).toBe(true); // the field of the checkpoint is decided for anew, and its wave waits for that
    await m.frame([], 30_000);
    expect(m.council.tally.decided).toBe(3); // decided again for the field as it stands, once
    expect(m.sim.state.wave.held).toBe(false);
    m.council.dispose();
  });

  it('puts a tower on the best ground there is when the place it was ordered at has none', () => {
    const scorch = { cmd: 'build', tower: 'scorch', near: 'gate C' } as const;
    const sentry = { cmd: 'build', tower: 'sentry', near: 'hearth' } as const;
    const rail = { cmd: 'build', tower: 'rail', near: 'gate A' } as const;
    const runs: unknown[][] = [];
    const out = carryOut([scorch, sentry, rail], (list) => {
      runs.push(list);
      return runs.length === 1
        ? { done: ['Sentry placed by the Hearth for 100 flux'], failed: ['no Scorch: there is no good ground for it by gate C', 'a Rail costs 300 flux and we have 120'], carried: [sentry] }
        : { done: ['Scorch placed by the Hearth for 150 flux'], failed: ['a Rail costs 300 flux and we have 120'], carried: [list[0]] };
    });
    expect(runs[1]).toEqual([{ cmd: 'build', tower: 'scorch' }, { cmd: 'build', tower: 'rail' }]);
    expect(out).toEqual({
      done: ['Sentry placed by the Hearth for 100 flux', 'Scorch placed by the Hearth for 150 flux, as there was no ground where it was ordered'],
      failed: ['a Rail costs 300 flux and we have 120'], carried: 2,
    });
    // Nothing is tried twice when the ground was not what stood in the way.
    const once: unknown[][] = [];
    carryOut([rail], (list) => { once.push(list); return { done: [], failed: ['a Rail costs 300 flux and we have 120'], carried: [] }; });
    expect(once).toHaveLength(1);
  });

  it('is not there unless the crew plays', async () => {
    const ai = seats([SENTRY]);
    const m = boot(ai, false);
    await m.frame([], 30_000);
    expect(m.stage).toEqual({ held: false, bot: [] });
    expect(ai.asked).toHaveLength(0);
    m.rt.commands.callNextWave();
    expect(m.alerts).toEqual([]);
  });
});

describe('a note of the battle for each member of the crew', () => {
  const facts: BattleFacts = {
    date: '27 December 2026', mission: 'Glass Shelf', kind: 'a skirmish', difficulty: 'warden', crewPlayed: true,
    summary: { victory: true, coresKept: 7, coresTotal: 8, wavesCleared: 20, timeSec: 1290 }, waveCount: 20,
    towers: [{ kind: 'sentry', count: 4 }, { kind: 'lance', count: 3 }], thieves: [{ kind: 'cantor', carriers: 1, embers: 1 }], embersGone: 1,
    council: 'The crew made 22 decisions and gave 63 orders that were carried out.',
    said: { vesta: ['One.', 'Two.', 'Three.', 'Do it. I am right here.'], cantor: ['We will ask again.'] },
  };

  it('tells her what seat she held, how it went and what she said', () => {
    expect(battleNote('vesta', facts)).toBe([
      "Ember Vigil, 27 December 2026. Glass Shelf, a skirmish on warden. You held the lead's seat: tactics, and the voice in the Warden's ear. The crew played this battle itself and the Warden watched.",
      'The Hearth held: 7 of 8 Embers kept, 20 of 20 waves cleared, in 22 minutes.',
      'Standing at the end: 4 Sentry and 3 Lance.',
      'Embers carried off the field, by the kind that took them: Cantor (1).',
      'The crew made 22 decisions and gave 63 orders that were carried out.',
      'Some of what you said: "Two." "Three." "Do it. I am right here."',
    ].join('\n'));
    // The one in the chair opposite is told it from her side of the field.
    const enemy = battleNote('cantor', { ...facts, crewPlayed: false });
    expect(enemy).toContain('You held the chair opposite: you spoke for the Chorus, the enemy, and played to take the Embers. The Warden played and the crew advised.');
    expect(enemy).toContain('For your side that is 1 Ember taken, and the battle lost.');
    expect(enemy).toContain('Some of what you said: "We will ask again."');
    expect(enemy).not.toContain('The crew made');
  });

  it('names what was lost by Embers, so that the line adds up: a Crusher takes two and a Cantor three', () => {
    // Four carriers took all eight: one Skitter with one, two Crushers with two each, the Cantor with three.
    const summary = { victory: false, coresKept: 0, coresTotal: 8, wavesCleared: 14, timeSec: 1380 };
    const fell = { ...facts, summary, thieves: [{ kind: 'skitter' as const, carriers: 1, embers: 1 }, { kind: 'crusher' as const, carriers: 2, embers: 4 }, { kind: 'cantor' as const, carriers: 1, embers: 3 }], embersGone: 8 };
    expect(battleNote('vesta', fell)).toContain('The Hearth fell: 0 of 8 Embers kept');
    expect(battleNote('vesta', fell)).toContain('Embers carried off the field, by the kind that took them: Skitter (1), Crusher (4) and Cantor (3).');
    // Where the Embers of each kind are not known, or do not account for all that is gone, the carriers are named and the Embers beside them.
    const unknown = { ...fell, thieves: fell.thieves.map(({ kind, carriers }) => ({ kind, carriers })) };
    expect(battleNote('vesta', unknown)).toContain('Who carried Embers off the field: 1 Skitter, 2 Crushers and 1 Cantor, 8 Embers between them.');
    const short = { ...fell, thieves: fell.thieves.map((t) => (t.kind === 'cantor' ? { ...t, embers: 1 } : t)) };
    expect(battleNote('vesta', short)).toContain('Who carried Embers off the field: 1 Skitter, 2 Crushers and 1 Cantor, 8 Embers between them.');
    expect(battleNote('vesta', { ...facts, thieves: [{ kind: 'cantor', carriers: 1 }], embersGone: 3 })).toContain('Who carried Embers off the field: 1 Cantor, with 3 Embers.');
  });

  it('says so when the Warden ended the battle, and how far it had got', () => {
    const left = { ...facts, crewPlayed: false, abandonedInWave: 12, summary: { victory: false, coresKept: 6, coresTotal: 8, wavesCleared: 11, timeSec: 840 }, council: '' };
    expect(battleNote('vesta', left).split('\n').slice(0, 3)).toEqual([
      "Ember Vigil, 27 December 2026. Glass Shelf, a skirmish on warden. You held the lead's seat: tactics, and the voice in the Warden's ear. The Warden played and the crew advised.",
      'The Warden ended the battle in wave 12 of 20, before it was decided: 6 of 8 Embers were still kept, 11 waves cleared, after 14 minutes.',
      'Standing when it ended: 4 Sentry and 3 Lance.',
    ]);
    expect(battleNote('vesta', left)).not.toMatch(/The Hearth (held|fell)/);
    // No seat is told which tower had the kills: she may carry it into the next battle (docs/CREW.md).
    for (const seat of ['vesta', 'rook', 'atlas', 'cantor'] as const) expect(`${battleNote(seat, facts)}\n${battleNote(seat, left)}`).not.toMatch(/kill/i);
    expect(battleNote('cantor', left)).toContain('For your side that is 2 Embers taken so far, and no result.');
  });

  it('is written for a battle that was abandoned after its first wave, kept and passed on like the others, and not for one left before that', async () => {
    const member = (name: string) => ({ name, persona: 'Steady and quick, a little wry. Calls the player Warden.' });
    setCrew(seatCrew({ seats: { vesta: 'mara' }, members: { mara: member('Mara') } }).crew);
    crewPlays(true);
    try {
      const ai = fakeAi();
      const passed: Record<string, string>[] = [];
      (ai as Fake & { leaveNotes: (n: Record<string, string>) => Promise<void> }).leaveNotes = async (n) => { passed.push(n); };
      const sim = mkSim();
      const notes = createNotesModule(mkRuntime(sim, ai, mkMission({ name: 'Glass Shelf' }), 'skirmish').rt);
      // Left in the first wave: no battle to tell of.
      notes.onAbandon?.({ summary: sim.summary() });
      await vi.waitFor(() => expect(ai.stored.has(CREW_NOTES_KEY)).toBe(false));
      expect(passed).toEqual([]);
      // Left later.
      notes.onAbandon?.({ summary: { ...sim.summary(), wavesCleared: 3, coresKept: 7 } });
      await vi.waitFor(() => expect(passed).toHaveLength(1));
      const kept = ai.stored.get(CREW_NOTES_KEY) as BattleNotes[];
      expect(kept).toHaveLength(1);
      expect(kept[0]).toMatchObject({ mission: 'Glass Shelf', victory: false, abandoned: true });
      expect(kept[0].notes.vesta!.text).toMatch(/The Warden ended the battle in wave \d+ of 8, before it was decided: 7 of \d+ Embers were still kept, 3 waves cleared/);
      expect(passed[0].vesta).toBe(kept[0].notes.vesta!.text);
    } finally {
      setCrew(null);
      crewPlays(false);
    }
  });

  it('is kept in the game\'s own store when a crew of the player\'s own spoke, and not otherwise', async () => {
    const member = (name: string) => ({ name, persona: 'Steady and quick, a little wry. Calls the player Warden.' });
    setCrew(seatCrew({ seats: { vesta: 'mara', cantor: 'ilse' }, members: { mara: member('Mara'), ilse: member('Ilse') } }).crew);
    crewPlays(true);
    try {
      const ai = fakeAi();
      ai.stored.set(CREW_NOTES_KEY, [{ at: 'before' }]);
      const sim = mkSim();
      const r = mkRuntime(sim, ai, mkMission({ name: 'Glass Shelf' }), 'skirmish');
      (r.rt.services.ui.hud.peek() as { comms: unknown[] }).comms = [
        { id: 1, speaker: 'vesta', text: 'Clear.', kind: 'line', time: 3 }, { id: 2, speaker: 'warden', text: 'build a sentry', kind: 'player', time: 4 },
        { id: 3, speaker: 'system', text: 'Order carried out.', kind: 'system', time: 5 }, { id: 4, speaker: 'cantor', text: 'We will ask again.', kind: 'taunt', time: 9 },
      ];
      const passed: Record<string, string>[] = [];
      (ai as Fake & { leaveNotes: (n: Record<string, string>) => Promise<void> }).leaveNotes = async (n) => { passed.push(n); };
      const notes = createNotesModule(r.rt);
      await notes.onEnd?.({ victory: false, summary: sim.summary() });
      // Handed to the game server, which passes them on only if the crew file says so.
      expect(passed).toHaveLength(1);
      expect(Object.keys(passed[0])).toEqual(['vesta', 'cantor']);
      expect(passed[0].cantor).toContain('You held the chair opposite');
      const kept = ai.stored.get(CREW_NOTES_KEY) as BattleNotes[];
      expect(kept).toHaveLength(2);
      expect(kept[0]).toMatchObject({ mission: 'Glass Shelf', victory: false, crewPlayed: false });
      expect(Object.keys(kept[0].notes)).toEqual(['vesta', 'cantor']);
      expect(kept[0].notes.vesta).toMatchObject({ name: 'Mara' });
      expect(kept[0].notes.vesta!.text).toContain('Some of what you said: "Clear."');
      expect(kept[0].notes.vesta!.text).not.toContain('build a sentry');
      expect(kept[0].notes.cantor!.text).toContain('"We will ask again."');
      // The cast has nobody to tell.
      crewPlays(false);
      const none = fakeAi();
      await createNotesModule(mkRuntime(mkSim(), none, mkMission(), 'skirmish').rt).onEnd?.({ victory: true, summary: sim.summary() });
      expect(none.stored.has(CREW_NOTES_KEY)).toBe(false);
    } finally {
      setCrew(null);
      crewPlays(false);
    }
  });
});

describe('an order of which a part fails', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('is answered with what was done and what was not, not with the reply that was written before', async () => {
    // The tester's case: "Orbital lance away. Rail upgraded." and under it "Not done: there is nothing in sight to strike."
    const ai = fakeAi({ reply: (r) => (r.json && r.tag === 'advisor' ? { speaker: 'rook', text: 'Recall pulse away. Sentry going up by the Hearth.', commands: [{ cmd: 'ability', ability: 'recall_pulse' }, { cmd: 'build', tower: 'sentry', near: 'hearth' }] } : undefined) });
    const sim = mkSandbox();
    const r = mkRuntime(sim, ai, mkMission());
    const pending = Promise.all([createDirectorModule(r.rt), createCommsModule(r.rt)]);
    await vi.advanceTimersByTimeAsync(20);
    const mods = await pending;
    r.rt.commands.askAdvisor('ok, the pulse, and one more Sentry at the Hearth');
    for (let t = 0; t < 6; t += 0.1) {
      for (let i = 0; i < 3; i++) sim.step();
      const events = sim.drainEvents();
      for (const m of mods) { m.onEvents(events); m.update(0.1); }
      await vi.advanceTimersByTimeAsync(100);
    }
    const texts = r.log.map((l) => l.text);
    expect(sim.state.towers.map((t) => t.kind)).toEqual(['sentry']);
    expect(texts.some((t) => t.includes('Recall pulse away'))).toBe(false);
    expect(texts).toContain('Building a Sentry near the Hearth, Warden. The rest was not done: there are no loose cores to recall.');
    expect(texts.some((t) => t.startsWith('Order carried out: Sentry placed'))).toBe(true);
    mods.forEach((x) => x.dispose());
  });
});

// ───────────────────────────────────────────────────────────── push-to-talk
describe('the announcer after an order given by voice', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('says the line whole where it is one short one, and the count of it where it is not', () => {
    expect(announcement(['Sentry placed by the Hearth for 100 flux'])).toBe('Order carried out: Sentry placed by the Hearth for 100 flux.');
    expect(announcement(['Sentry placed by the Hearth for 100 flux', 'Lance to Mk II upgrading', 'Wave 3 called in'])).toBe('Three orders carried out.');
    expect(announcement([`Sentry placed ${'on the long road from the northwest gate '.repeat(3)}for 100 flux`])).toBe('One order carried out.');
    expect(announcement(['Sentry placed by the Hearth for 100 flux'], ['there are no loose cores to recall'])).toBe('One order carried out. One not done.');
    expect(announcement(['a', 'b'], ['x', 'y', 'z'])).toBe('Two orders carried out. Three not done.');
    // Above chatter and taunts, below an alert: a grave line cuts it and is never held up by it.
    expect(ANNOUNCE_PRIORITY).toBeGreaterThan(VOICE_PRIORITY.taunt);
    expect(ANNOUNCE_PRIORITY).toBeLessThan(ALERT_PRIORITY);
  });

  /** A microphone and a recorder for a page that has none: the key goes down, 400 ms pass, it comes up. */
  function microphone(): void {
    class Recorder {
      state = 'inactive'; mimeType = 'audio/webm'; ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null;
      static isTypeSupported(): boolean { return true; }
      start(): void { this.state = 'recording'; }
      stop(): void { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['xx']) }); this.onstop?.(); }
    }
    vi.stubGlobal('MediaRecorder', Recorder);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
  }
  async function boot(heard: string, voices = true) {
    const ai = fakeAi({ stt: true, tts: voices });
    ai.stt = async () => heard;
    const sim = mkSandbox();
    const r = mkRuntime(sim, ai, mkMission());
    const pending = Promise.all([createDirectorModule(r.rt), createCommsModule(r.rt)]);
    await vi.advanceTimersByTimeAsync(20);
    const mods = await pending;
    const play = async (sec: number): Promise<void> => {
      for (let t = 0; t < sec; t += 0.1) {
        for (let i = 0; i < 3; i++) sim.step();
        const events = sim.drainEvents();
        for (const m of mods) { m.onEvents(events); m.update(0.1); }
        await vi.advanceTimersByTimeAsync(100);
      }
    };
    const byVoice = async (): Promise<void> => { r.rt.commands.talk(true); await play(0.5); r.rt.commands.talk(false); await play(8); };
    return { ...r, ai, sim, mods, play, byVoice };
  }
  const CONFIRMED = /^Order carried out: Sentry placed .* for 100 flux\.$/;

  it('speaks the confirmation after the reply when the order was spoken', async () => {
    microphone();
    const m = await boot('build a sentry by the hearth');
    await m.byVoice();
    expect(m.sim.state.towers.map((t) => t.kind)).toEqual(['sentry']);
    const reply = m.log.find((l) => l.kind === 'line' && (l.speaker === 'vesta' || l.speaker === 'rook'))!.text;
    // (The stand-in voices return nothing, so each line is asked for more than once: the order of first asking is what counts.)
    const asked = [...new Set(m.ai.spoken.filter((t) => t === reply || CONFIRMED.test(t)))];
    expect(asked).toHaveLength(2);
    expect(asked[0]).toBe(reply); // the character first
    expect(asked[1]).toMatch(CONFIRMED); // then the announcer
    // In the log once, as before: speaking it adds no second line.
    expect(m.log.filter((l) => CONFIRMED.test(l.text))).toHaveLength(1);
    m.mods.forEach((x) => x.dispose());
  });

  it('leaves a typed order to the log, and says nothing where nothing was carried out', async () => {
    microphone();
    const typed = await boot('unused');
    typed.rt.commands.askAdvisor('build a sentry by the hearth');
    await typed.play(8);
    expect(typed.sim.state.towers).toHaveLength(1);
    expect(typed.log.some((l) => CONFIRMED.test(l.text))).toBe(true);
    expect(typed.ai.spoken.some((t) => t.startsWith('Order carried out'))).toBe(false);
    typed.mods.forEach((x) => x.dispose());
    // A question by voice orders nothing: there is nothing to confirm.
    const asked = await boot('how are we doing?');
    await asked.byVoice();
    expect(asked.ai.spoken.some((t) => /carried out|not done/i.test(t))).toBe(false);
    asked.mods.forEach((x) => x.dispose());
  });

  it('is only read where no voices are set up', async () => {
    microphone();
    const m = await boot('build a sentry by the hearth', false);
    await m.byVoice();
    expect(m.sim.state.towers).toHaveLength(1);
    expect(m.ai.spoken).toEqual([]);
    expect(m.log.filter((l) => CONFIRMED.test(l.text))).toHaveLength(1);
    m.mods.forEach((x) => x.dispose());
  });
});

describe('PushToTalk', () => {
  function mk(over: Partial<TalkDeps> = {}) {
    const out = { text: [] as string[], errors: [] as string[], listening: [] as boolean[], closed: 0 };
    const stream = { getTracks: () => [{ stop: () => { out.closed++; } }] } as unknown as MediaStream;
    const rec = (): MediaRecorder => {
      const r = {
        state: 'inactive', mimeType: 'audio/webm', ondataavailable: null as ((e: { data: Blob }) => void) | null, onstop: null as (() => void) | null,
        start() { r.state = 'recording'; }, stop() { r.state = 'inactive'; r.ondataavailable?.({ data: new Blob(['xx']) }); r.onstop?.(); },
      };
      return r as unknown as MediaRecorder;
    };
    const t = new PushToTalk({
      stt: async () => ' build a sentry ', sttReady: async () => true, onListening: (x) => out.listening.push(x), onText: (x) => out.text.push(x),
      onError: (x) => out.errors.push(x), getStream: async () => stream, createRecorder: rec, ...over,
    });
    return { t, out };
  }
  const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  it('records, transcribes, and gives the microphone back when the battle is over', async () => {
    const { t, out } = mk();
    await t.start();
    await pause(350);
    t.stop();
    await pause(300);
    expect(out).toMatchObject({ text: ['build a sentry'], errors: [], listening: [true, false], closed: 0 });
    t.dispose();
    expect(out.closed).toBe(1);
  });

  it('opens the microphone once and starts the next recording at once, before the recogniser has said that it is there', async () => {
    let opened = 0;
    let recorders = 0;
    let answer: (ok: boolean) => void = () => undefined;
    let slow = false;
    const base = mk();
    const stream = { getTracks: () => [{ stop: () => { base.out.closed++; } }] } as unknown as MediaStream;
    const { t, out } = mk({
      getStream: async () => { opened++; return stream; },
      sttReady: () => (slow ? new Promise<boolean>((r) => { answer = r; }) : Promise.resolve(true)),
      createRecorder: () => {
        recorders++;
        const r = { state: 'inactive', mimeType: 'audio/webm', ondataavailable: null as ((e: { data: Blob }) => void) | null, onstop: null as (() => void) | null,
          start() { r.state = 'recording'; }, stop() { r.state = 'inactive'; r.ondataavailable?.({ data: new Blob(['xx']) }); r.onstop?.(); } };
        return r as unknown as MediaRecorder;
      },
    });
    await pause(1);
    await t.start();
    await pause(350);
    t.stop();
    await pause(300);
    slow = true; // the status check now takes its time: a round trip to the game server and on to the service
    void t.start();
    await pause(1);
    expect(out.listening).toEqual([true, false, true]); // recording already
    expect([opened, recorders]).toEqual([1, 2]);
    answer(true);
    await pause(350);
    t.stop();
    await pause(300);
    expect(out).toMatchObject({ text: ['build a sentry', 'build a sentry'], errors: [] });
    t.dispose();
  });

  it('goes on recording for a moment after the key comes up, for the last word', async () => {
    const states: string[] = [];
    const { t, out } = mk({
      createRecorder: () => {
        const r = { state: 'inactive', mimeType: 'audio/webm', ondataavailable: null as ((e: { data: Blob }) => void) | null, onstop: null as (() => void) | null,
          start() { r.state = 'recording'; states.push('recording'); }, stop() { r.state = 'inactive'; states.push('stopped'); r.ondataavailable?.({ data: new Blob(['xx']) }); r.onstop?.(); } };
        return r as unknown as MediaRecorder;
      },
    });
    await t.start();
    await pause(350);
    t.stop();
    await pause(100);
    expect(states).toEqual(['recording']);
    expect(out.listening).toEqual([true]);
    await pause(200);
    expect(states).toEqual(['recording', 'stopped']);
    expect(out.text).toEqual(['build a sentry']);
    t.dispose();
  });

  it('throws the recording away and says so when the recogniser has gone since the last press', async () => {
    let there = true;
    const { t, out } = mk({ sttReady: async () => there });
    await pause(1);
    await t.start();
    await pause(350);
    t.stop();
    await pause(300);
    there = false;
    await t.start();
    await pause(400);
    expect(out.errors).toEqual(['Voice input is offline. You can type to VESTA instead.']);
    expect(out.text).toEqual(['build a sentry']);
    expect(out.listening).toEqual([true, false, true, false]);
    t.dispose();
  });

  it('explains every failure', async () => {
    const offline = mk({ sttReady: async () => false });
    await offline.t.start();
    expect(offline.out.errors[0]).toContain('offline');
    const blocked = mk({ getStream: () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })) });
    await blocked.t.start();
    expect(blocked.out.errors[0]).toContain('blocked');
    const deaf = mk({ stt: async () => null });
    await deaf.t.start();
    await pause(350);
    deaf.t.stop();
    await pause(300);
    expect(deaf.out.errors[0]).toContain('did not answer');
  });

  it('closes a microphone that opens after the key was released', async () => {
    let open: (s: MediaStream) => void = () => undefined;
    const { t, out } = mk({ getStream: () => new Promise((r) => { open = r; }) });
    const p = t.start();
    await pause(1);
    t.stop();
    open({ getTracks: () => [{ stop: () => { out.closed++; } }] } as unknown as MediaStream);
    await p;
    expect(out).toMatchObject({ closed: 1, listening: [], errors: [] });
  });
});

describe('the crew learns from its battles', () => {
  const member = (name: string) => ({ name, persona: `${name} is steady and quick, a little wry.` });
  const WRITTEN: Record<string, string[]> = {
    advisor: ['The east side went first: a Mortar there before the third wave.', 'We ended with flux in the bank; spend it before the last wave.'],
    director: ['They answer the road and leave the air to chance; send what flies.'],
  };
  const writer = (llm = true): Fake => fakeAi({ llm, reply: (req) => (req.tag === 'lessons' ? { lessons: WRITTEN[req.as ?? ''] ?? [] } : undefined) });
  /** A battle with a crew at the table, and a place where the menus read what it has learned. */
  function boot(ai: Fake, carried?: Record<string, unknown>) {
    const sim = mkSim();
    const r = mkRuntime(sim, ai, mkMission({ name: 'Glass Shelf' }), 'skirmish');
    const shown = { value: [] as unknown[] };
    Object.assign(r.rt.services.ui, { crewLearned: shown });
    if (carried) Object.assign(r.rt.launch, { carried });
    return { ...r, sim, shown };
  }
  beforeEach(() => {
    setCrew(seatCrew({ seats: { vesta: 'mara', cantor: 'ilse' }, members: { mara: member('Mara'), ilse: member('Ilse') } }).crew);
    crewPlays(true);
  });
  afterEach(() => { setCrew(null); crewPlays(false); setLearned(null); setPlaybooks(null); });

  it('brings what was written before to the table, and after a battle each member writes on the model of her seat', async () => {
    const ai = writer();
    ai.stored.set(LESSONS_KEY, { mara: { name: 'Mara', hearth: [{ text: 'Sentries alone do not hold the south side.', at: '2026-12-26T10:00:00.000Z', mission: 'Old Field' }], chorus: [] } });
    const m = boot(ai);
    const lessons = await createLessonsModule(m.rt);
    expect(learnedBy('vesta')).toEqual(['Sentries alone do not hold the south side.']);
    expect(learnedBy('cantor')).toEqual([]);
    expect(persona('vesta').bible).toContain('What Mara wrote down after earlier battles, in Mara\'s own words: "Sentries alone do not hold the south side."');
    expect(m.shown.value).toEqual([{ name: 'Mara', hearth: ['Sentries alone do not hold the south side.'], chorus: [] }]);
    // The battle: a wave begins with flux in the bank, and an Ember leaves through the exit.
    lessons.onEvents([ev({ type: 'waveStart', wave: 0 }), ev({ type: 'enemyExit', id: 9, kind: 'crusher', exitId: 'X', carrying: 2 }), ev({ type: 'enemyExit', id: 10, kind: 'thrall', exitId: 'X', carrying: 0 })]);
    const end = m.sim.summary();
    void lessons.onEnd?.({ victory: false, summary: { ...end, wavesCleared: 3, coresKept: end.coresTotal - 2 } });
    await lessonsWritten();
    const asked = ai.asked.filter((r) => r.tag === 'lessons');
    expect(asked.map((r) => r.as)).toEqual(['advisor', 'director']);
    expect(asked[0].messages[0].content).toContain('1. Sentries alone do not hold the south side.');
    expect(asked[0].messages[1].content).toMatch(/Embers lost: 2 in wave 1, taken by Crusher \(went out [a-z ]+\)\./);
    expect(asked[0].messages[1].content).toContain(`When a wave began, ${Math.round(m.sim.state.flux)} flux sat in the bank on average`);
    const kept = ai.stored.get(LESSONS_KEY) as CrewLessons;
    expect(kept.mara.hearth.map((l) => l.text)).toEqual([...WRITTEN.advisor, 'Sentries alone do not hold the south side.']);
    expect(kept.mara.hearth[0]).toMatchObject({ mission: 'Glass Shelf' });
    expect(kept.ilse).toMatchObject({ name: 'Ilse', hearth: [], chorus: [{ text: WRITTEN.director[0] }] });
    expect(m.shown.value).toHaveLength(2);
    // The next battle has them at hand, the enemy's seat too.
    await createLessonsModule(boot(ai).rt);
    expect(learnedBy('vesta')[0]).toBe(WRITTEN.advisor[0]);
    expect(persona('cantor').bible).toContain('What Ilse has learned in this chair about how the others defend');
  });

  it('writes nothing without a language model, nothing of a battle left in its first wave, and the cast learns nothing', async () => {
    const none = writer(false);
    const a = boot(none);
    const quiet = await createLessonsModule(a.rt);
    void quiet.onEnd?.({ victory: true, summary: a.sim.summary() });
    await lessonsWritten();
    expect(none.stored.has(LESSONS_KEY)).toBe(false);
    expect(none.asked).toHaveLength(0);
    const ai = writer();
    const b = boot(ai);
    const left = await createLessonsModule(b.rt);
    left.onAbandon?.({ summary: b.sim.summary() });
    await lessonsWritten();
    expect(ai.asked).toHaveLength(0);
    left.onAbandon?.({ summary: { ...b.sim.summary(), wavesCleared: 2 } });
    await lessonsWritten();
    expect(ai.asked.filter((r) => r.tag === 'lessons')).toHaveLength(2);
    expect(ai.asked[0].messages[1].content).toMatch(/The Warden ended it in wave \d+ of 8, undecided/);
    // The cast: nothing is read, nothing is brought along, nothing is written.
    crewPlays(false);
    setLearned({ vesta: ['Left over from a crew.'] });
    const cast = writer();
    const c = boot(cast);
    const idle = await createLessonsModule(c.rt);
    void idle.onEnd?.({ victory: true, summary: c.sim.summary() });
    await lessonsWritten();
    expect(cast.asked).toHaveLength(0);
    crewPlays(true);
    expect(learnedBy('vesta')).toEqual([]);
  });

  it('strikes from her list what a battle that cost Embers spoke against', async () => {
    const ai = fakeAi({ reply: (req) => (req.tag === 'lessons' && req.as === 'advisor' ? { lessons: [], strike: [1] } : req.tag === 'lessons' ? { lessons: [] } : undefined) });
    ai.stored.set(LESSONS_KEY, { mara: { name: 'Mara', hearth: [{ text: 'Push more Sentries early.', at: '', mission: 'Old Field' }, { text: 'Keep one Javelin for the air lanes.', at: '', mission: 'Old Field' }], chorus: [] } });
    const m = boot(ai);
    const lessons = await createLessonsModule(m.rt);
    const summary = m.sim.summary();
    void lessons.onEnd?.({ victory: false, summary: { ...summary, wavesCleared: 6, coresKept: summary.coresTotal - 3 } });
    await lessonsWritten();
    expect((ai.stored.get(LESSONS_KEY) as CrewLessons).mara.hearth.map((l) => l.text)).toEqual(['Keep one Javelin for the air lanes.']);
    expect(m.shown.value).toEqual([{ name: 'Mara', hearth: ['Keep one Javelin for the air lanes.'], chorus: [] }]);
  });

  it('asks for what each member keeps at home, holds it for this battle only, and goes on without an answer', async () => {
    const ai = writer();
    let calls = 0;
    (ai as Fake & { playbooks: () => Promise<Record<string, string>> }).playbooks = async () => { calls++; return { vesta: 'Mortars at the east gate first.', rook: 'Nobody of the crew sits here.' }; };
    await createLessonsModule(boot(ai).rt);
    expect(calls).toBe(1);
    expect(playbookOf('vesta')).toBe('Mortars at the east gate first.');
    expect(playbookOf('rook')).toBe('');
    expect(persona('vesta').bible).toContain('What Mara keeps at home for this game, in Mara\'s own words: "Mortars at the east gate first."');
    // The next battle asks again; a home that does not answer leaves her with her lessons alone.
    (ai as Fake & { playbooks: () => Promise<Record<string, string>> }).playbooks = async () => { throw new Error('nobody home'); };
    await createLessonsModule(boot(ai).rt);
    expect(playbookOf('vesta')).toBe('');
    // A game client that knows nothing of playbooks (an older server): nothing is asked, nothing breaks.
    await createLessonsModule(boot(writer()).rt);
    expect(playbookOf('vesta')).toBe('');
  });

  it('keeps its count over a save, and forgets what a rewind undid', async () => {
    const ai = writer();
    const m = boot(ai, { lessons: { losses: [{ wave: 2, embers: 2, where: 'went out by the gate' }, { wave: 'x' }], banks: [{ wave: 1, flux: 300 }, { wave: 2, flux: 500 }] } });
    const lessons = await createLessonsModule(m.rt);
    lessons.onEvents([ev({ type: 'enemyExit', id: 3, kind: 'dart', exitId: 'X', carrying: 1 })]);
    expect(lessons.carry?.()).toMatchObject({ lessons: { banks: [{ wave: 1, flux: 300 }, { wave: 2, flux: 500 }] } });
    expect((lessons.carry?.() as { lessons: { losses: unknown[] } }).lessons.losses).toHaveLength(3);
    // The simulation stands before its first wave: whatever was counted from that wave on did not happen.
    lessons.resync();
    expect(lessons.carry?.()).toEqual({ lessons: { losses: [], banks: [] } });
  });
});
