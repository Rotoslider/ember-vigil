import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, ENEMY_KINDS, STRATAGEM_KINDS } from '../core/types';
import type { EnemyKind, TowerKind, TowerReport, WaveContext, WavePlan } from '../core/types';
import { Rng } from '../core/util';
import { ELITE, ENEMIES, STRATAGEMS, stratagemBudget, tierForWave, waveBudget } from '../data';
import {
  AdaptiveDirector, FIRST_FLIGHT_CAP, HeuristicDirector, PLAN_LIMITS, ScriptedDirector, TAUNTS, describePlan, generateScriptedWaves, groupCost,
  isFirstFlight, maxWaveDuration, minInterval, pickTaunt, planCost, previewOf, scaleScriptedPlan, totalEnemies, validateWavePlan,
} from './index';
import type { FlightWaveContext } from './index';

/** A battle in which flyers have been seen before (the first-flight cap has its own tests). */
function ctx(over: Partial<FlightWaveContext> = {}): FlightWaveContext {
  const waveIndex = over.waveIndex ?? 12;
  const waveCount = over.waveCount ?? 20;
  const difficulty = over.difficulty ?? 'warden';
  return {
    missionId: 'test', mapName: 'Test', biome: 'verdant', difficulty, waveIndex, waveCount,
    budget: waveBudget(waveIndex, waveCount, difficulty),
    stratagemBudget: stratagemBudget(waveIndex, waveCount, difficulty),
    allowedEnemies: [...ENEMY_KINDS], allowedStratagems: [...STRATAGEM_KINDS],
    entrances: [{ id: 'A', pathLength: 30, x: 0, z: 10 }, { id: 'B', pathLength: 30, x: 30, z: 10 }],
    airLanes: ['air1'], hearth: { x: 15, z: 10 }, towers: [], damageByType: {}, killsByTower: {}, enemyPerformance: {},
    lanePressure: {}, cores: { total: 6, home: 6, loose: 0, carried: 0, lost: 0 }, playerFlux: 300, killZones: [], memory: [],
    seed: 1234, flyersSent: 9, ...over,
  };
}
let nextId = 1;
const towers = (spec: [TowerKind, number][], at = { x: 15, z: 6 }): TowerReport[] =>
  spec.flatMap(([kind, n]) => Array.from({ length: n }, (_, i) => ({ id: nextId++, kind, level: 1, x: at.x + (i % 3), z: at.z + Math.floor(i / 3), kills: 5, damage: 500 })));

/** Returns a list of broken rules. */
function violations(p: WavePlan, c: WaveContext): string[] {
  const bad: string[] = [];
  const cost = planCost(p);
  if (p.index !== c.waveIndex) bad.push('index');
  if (!p.groups.length) bad.push('no groups');
  if (cost.threat > c.budget + 1e-6) bad.push(`threat ${cost.threat} > ${c.budget}`);
  if (cost.stratagem > c.stratagemBudget) bad.push('stratagem budget');
  if (p.groups.length > PLAN_LIMITS.maxGroups || totalEnemies(p) > PLAN_LIMITS.maxEnemies) bad.push('size');
  const portals = c.entrances.map((e) => e.id);
  for (const g of p.groups) {
    if (!c.allowedEnemies.includes(g.kind)) bad.push(`forbidden ${g.kind}`);
    if (!(ENEMIES[g.kind].flying ? c.airLanes : portals).includes(g.entrance)) bad.push(`entrance ${g.kind}@${g.entrance}`);
    if (!Number.isInteger(g.count) || g.count < 1 || g.count > PLAN_LIMITS.maxGroupCount) bad.push('count');
    if (!(g.interval >= minInterval(g.kind) && g.interval <= PLAN_LIMITS.maxInterval)) bad.push(`interval ${g.interval}`);
    if (!(g.delay >= 0) || g.delay + (g.count - 1) * g.interval > maxWaveDuration(c.waveIndex) + 0.01) bad.push('duration');
    if (g.elite && (c.waveIndex < ELITE.firstWave || ENEMIES[g.kind].size === 'boss')) bad.push('elite');
  }
  for (const s of p.stratagems) {
    if (!c.allowedStratagems.includes(s.kind)) bad.push('stratagem');
    if (STRATAGEMS[s.kind].minWave > tierForWave(c.waveIndex, c.waveCount) + 1e-6) bad.push(`early ${s.kind}`);
    if (!(s.time >= 0 && s.time <= PLAN_LIMITS.maxStratagemTime)) bad.push('time');
    if (s.cell && !(Number.isInteger(s.cell.x) && Number.isInteger(s.cell.z) && s.cell.x >= 0 && s.cell.z >= 0 && s.cell.x <= 30 && s.cell.z <= 30)) bad.push('cell');
    if (['emp_storm', 'spore_fog', 'burrow_strike'].includes(s.kind) && !s.cell) bad.push('missing cell');
    if (s.kind === 'tower_hex' && !c.towers.some((t) => t.id === s.towerId)) bad.push('towerId');
    if (s.kind === 'air_raid' && !c.airLanes.includes(s.entrance ?? '')) bad.push('air lane');
    if ((s.kind === 'blitz' || s.kind === 'shield_escort') && !p.groups.some((g) => g.entrance === s.entrance)) bad.push('escort target');
  }
  if ((p.taunt?.length ?? 0) > PLAN_LIMITS.tauntChars || (p.intent?.length ?? 0) > PLAN_LIMITS.intentChars || (p.reasoning?.length ?? 0) > PLAN_LIMITS.reasoningChars) bad.push('text');
  return bad;
}

const share = (p: WavePlan, kinds: EnemyKind[]): number =>
  p.groups.reduce((s, g) => s + (kinds.includes(g.kind) ? groupCost(g) : 0), 0) / planCost(p).threat;
/** Mean over many seeds. */
const mean = (over: Partial<WaveContext>, f: (p: WavePlan) => number, n = 60): number => {
  let s = 0;
  for (let i = 0; i < n; i++) s += f(new HeuristicDirector().plan(ctx({ ...over, seed: 1000 + i * 77 })));
  return s / n;
};

function garbage(rng: Rng, depth = 0): unknown {
  const words = ['skitter', 'Husks', 'cantor', 'manta', 'dragon', 'A', 'b', 'air1', 'gate B', '', '-5', '1e999', '__proto__', 'constructor', 'toString', '\u0000<b>x', 'emp_storm', 'EMP storm', 'tower_hex', 'z'.repeat(5000), '\uD83D'];
  const r = rng.int(0, depth > 3 ? 6 : 10);
  if (r === 0) return null;
  if (r === 1) return undefined;
  if (r === 2) return rng.pick([NaN, Infinity, -Infinity, -1, 0, 0.5, 1e12, 3, 40]);
  if (r <= 5) return rng.pick(words);
  if (r === 6) return rng.chance(0.5);
  if (r === 7) return Array.from({ length: rng.int(0, 40) }, () => garbage(rng, depth + 1));
  const o: Record<string, unknown> = {};
  for (const k of ['groups', 'stratagems', 'kind', 'count', 'interval', 'delay', 'entrance', 'elite', 'time', 'cell', 'towerId', 'x', 'z', 'taunt', 'intent', 'reasoning', 'plan']) {
    if (rng.chance(0.6)) o[k] = garbage(rng, depth + 1);
  }
  return o;
}
/** Right shape, wild values. */
function almost(rng: Rng): unknown {
  const v = (good: () => unknown): unknown => (rng.chance(0.8) ? good() : garbage(rng, 3));
  return {
    groups: Array.from({ length: rng.int(0, 40) }, () => ({
      kind: v(() => rng.pick(ENEMY_KINDS)), count: v(() => rng.int(-2, 300)), interval: v(() => rng.range(-1, 40)),
      delay: v(() => rng.range(-10, 400)), entrance: v(() => rng.pick(['A', 'B', 'air1', 'C'])), elite: v(() => rng.chance(0.3)),
    })),
    stratagems: Array.from({ length: rng.int(0, 12) }, () => ({
      kind: v(() => rng.pick(STRATAGEM_KINDS)), time: v(() => rng.range(-5, 500)),
      cell: v(() => ({ x: rng.range(-20, 60), z: rng.range(-20, 60) })), towerId: v(() => rng.int(0, 400)), entrance: v(() => rng.pick(['A', 'air1', 'Q'])),
    })),
    taunt: v(() => 'word '.repeat(rng.int(0, 200))), intent: v(() => 'x'.repeat(500)), reasoning: v(() => 'because '.repeat(300)),
  };
}

const CONTEXTS = (): WaveContext[] => [
  ctx(),
  ctx({ waveIndex: 0 }),
  ctx({ waveIndex: 3, waveCount: 10, difficulty: 'recruit', airLanes: [] }),
  ctx({ waveIndex: 19, difficulty: 'nightmare', towers: towers([['sentry', 6], ['stasis', 2]]) }),
  ctx({ waveIndex: 45, waveCount: Infinity, difficulty: 'nightmare', towers: towers([['lance', 9]]), killZones: [{ x: 14, z: 9, kills: 90 }] }),
  ctx({ waveIndex: 15, allowedEnemies: ['skitter', 'wisp'], allowedStratagems: ['air_raid', 'emp_storm'], towers: towers([['mortar', 2]]) }),
];

describe('validateWavePlan', () => {
  it('survives garbage and always returns a legal in-budget plan', () => {
    const rng = new Rng(99);
    for (const c of CONTEXTS()) {
      for (let i = 0; i < 500; i++) {
        const raw = i % 2 ? almost(rng) : garbage(rng);
        const r = validateWavePlan(raw, c);
        expect(violations(r.plan, c), JSON.stringify(raw)?.slice(0, 400)).toEqual([]);
      }
    }
  }, 60000);

  it('survives hostile objects', () => {
    const c = ctx();
    const cyclic: Record<string, unknown> = {};
    cyclic.groups = [cyclic];
    const trap = new Proxy({}, { get: () => { throw new Error('no'); } });
    for (const raw of [cyclic, trap, { get groups() { throw new Error('no'); } }, Symbol('x'), () => 1, 10n, '{"groups":', '[]']) {
      const r = validateWavePlan(raw, c);
      expect(r.ok).toBe(false);
      expect(violations(r.plan, c)).toEqual([]);
    }
  }, 60_000);

  it('never throws on broken contexts', () => {
    for (const over of [{ budget: NaN }, { budget: -5 }, { budget: 0 }, { entrances: [] }, { entrances: [], airLanes: [] }, { allowedEnemies: [] }, { allowedEnemies: ['seraph'] as EnemyKind[], budget: 5 }, { seed: NaN }]) {
      const r = validateWavePlan({ groups: [{ kind: 'crusher', count: 4, entrance: 'A' }] }, ctx(over));
      expect(r.plan.groups.length).toBeGreaterThan(0);
    }
    expect(validateWavePlan({}, {} as WaveContext).plan.groups.length).toBeGreaterThan(0);
  });

  it('leaves a legal plan alone', () => {
    const raw = {
      groups: [{ kind: 'thrall', count: 10, interval: 1, delay: 0, entrance: 'A' }, { kind: 'wisp', count: 6, interval: 0.6, delay: 12, entrance: 'air1' }],
      stratagems: [{ kind: 'blitz', time: 8, entrance: 'A' }], taunt: 'Good evening.', intent: 'Probe', reasoning: 'Testing.',
    };
    const r = validateWavePlan(raw, ctx());
    expect(r).toEqual({ ok: true, issues: [], plan: { index: 12, source: 'llm', ...raw } });
  });

  it('repairs loose spelling, entrances, numbers and wrapping', () => {
    const r = validateWavePlan('Sure! {"plan":{"groups":[{"type":"Husks","count":"4","delay":"5s","entrance":"gate b"},{"kind":"wisp","count":3,"entrance":"A"},{"kind":"dragon","count":3}]}}', ctx());
    expect(r.ok).toBe(true);
    expect(r.plan.groups.map((g) => [g.kind, g.count, g.entrance])).toEqual([['wisp', 3, 'air1'], ['husk', 4, 'B']]);
    expect(r.issues.some((i) => i.includes('dragon'))).toBe(true);
  });

  it('trims in proportion', () => {
    const c = ctx({ budget: 100 });
    const r = validateWavePlan({ groups: [{ kind: 'thrall', count: 40, entrance: 'A' }, { kind: 'skitter', count: 50, entrance: 'B' }] }, c);
    const cost = planCost(r.plan).threat;
    expect(cost).toBeGreaterThan(90);
    expect(cost).toBeLessThanOrEqual(100);
    const thralls = r.plan.groups.find((g) => g.kind === 'thrall')!.count;
    expect(Math.abs(thralls - 40 / 3)).toBeLessThan(1.5);
  });

  it('retargets bad stratagem targets and keeps good ones', () => {
    const t = towers([['sentry', 4]]);
    const c = ctx({ waveIndex: 19, difficulty: 'nightmare', towers: t });
    const groups = [{ kind: 'thrall', count: 5, entrance: 'B' }];
    const r = validateWavePlan({ groups, stratagems: [{ kind: 'tower_hex', time: 3, towerId: 99999 }, { kind: 'emp_storm', time: 5, cell: { x: 500, z: 2 } }, { kind: 'spore_fog', time: 6, cell: { x: 4, z: 5 } }, { kind: 'blitz', time: 7, entrance: 'A' }] }, c);
    const by = Object.fromEntries(r.plan.stratagems.map((s) => [s.kind, s]));
    expect(t.some((x) => x.id === by.tower_hex.towerId)).toBe(true);
    expect(by.emp_storm.cell!.x).toBeLessThanOrEqual(30);
    expect(by.spore_fog.cell).toEqual({ x: 4, z: 5 });
    expect(by.blitz.entrance).toBe('B');
    const wide = { ...c, mapSize: { width: 80, height: 40 } };
    expect(validateWavePlan({ groups, stratagems: [{ kind: 'emp_storm', time: 1, cell: { x: 70, z: 30 } }] }, wide).plan.stratagems[0].cell).toEqual({ x: 70, z: 30 });
  });

  it('drops flyers when there are no air lanes', () => {
    const r = validateWavePlan({ groups: [{ kind: 'manta', count: 2 }, { kind: 'thrall', count: 2, entrance: 'A' }] }, ctx({ airLanes: [] }));
    expect(r.plan.groups.map((g) => g.kind)).toEqual(['thrall']);
  });
});

describe('HeuristicDirector', () => {
  it('is deterministic, does not mutate the context, and varies with the seed', () => {
    const c = ctx({ towers: towers([['sentry', 5]]) });
    const before = JSON.stringify(c);
    const a = new HeuristicDirector().plan(c);
    expect(new HeuristicDirector().plan(c)).toEqual(a);
    expect(JSON.stringify(c)).toBe(before);
    expect(new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(new HeuristicDirector().plan({ ...c, seed: i + 5 }).groups))).size).toBeGreaterThan(6);
  });

  it('stays legal, spends its budget and always speaks, on every wave of every difficulty', () => {
    for (const difficulty of DIFFICULTIES) {
      for (const waveCount of [10, 20, Infinity]) {
        for (let w = 0; w < Math.min(waveCount, 50); w++) {
          const c = ctx({ waveIndex: w, waveCount, difficulty, seed: w * 31 + 7, towers: towers([['sentry', 1 + (w >> 1)], ['mortar', w >> 3]]) });
          const p = new HeuristicDirector().plan(c);
          expect(violations(p, c), describePlan(p)).toEqual([]);
          if (w < 30) expect(planCost(p).threat / c.budget, describePlan(p)).toBeGreaterThan(0.8);
          for (const g of p.groups) expect(ENEMIES[g.kind].tier).toBeLessThanOrEqual(tierForWave(w, waveCount) + 1e-6);
          expect(p.taunt && p.intent && p.reasoning).toBeTruthy();
          expect(p.groups[0].delay).toBe(0);
        }
      }
    }
  });

  const balanced = (): TowerReport[] => towers([['sentry', 2], ['lance', 1], ['mortar', 1], ['quake', 1], ['arc', 1], ['scorch', 1], ['javelin', 1], ['beacon', 1]]);

  it('answers kinetic fire with plates', () => {
    const plates = (p: WavePlan): number => share(p, ['husk', 'crusher']);
    const vs = mean({ towers: towers([['sentry', 8], ['beacon', 1]]), damageByType: { kinetic: 1 } }, plates);
    expect(vs).toBeGreaterThan(mean({ towers: balanced() }, plates) + 0.15);
  });
  it('answers beams with shields', () => {
    const shields = (p: WavePlan): number => share(p, ['warder', 'hexer']) + (p.stratagems.some((s) => s.kind === 'shield_escort') ? 0.3 : 0);
    const vs = mean({ towers: towers([['lance', 7], ['beacon', 1]]), damageByType: { energy: 1 } }, shields);
    expect(vs).toBeGreaterThan(mean({ towers: balanced() }, shields) + 0.15);
  });
  it('flies over a defence that cannot shoot up, and walks under one that can', () => {
    const air = (p: WavePlan): number => share(p, ['wisp', 'manta', 'seraph']);
    const open = mean({ towers: towers([['mortar', 3], ['quake', 3], ['scorch', 3]]) }, air);
    const guarded = mean({ towers: towers([['javelin', 6], ['sentry', 2]]) }, air);
    expect(open).toBeGreaterThan(0.4);
    expect(guarded).toBeLessThan(0.15);
  });
  it('avoids the kill-zone entrance', () => {
    const over = { towers: towers([['sentry', 4], ['mortar', 2]], { x: 3, z: 9 }), killZones: [{ x: 4, z: 10, kills: 40 }], lanePressure: { A: 0.2, B: 0.7 } };
    const viaB = mean(over, (p) => {
      const ground = p.groups.filter((g) => !ENEMIES[g.kind].flying);
      return ground.reduce((s, g) => s + (g.entrance === 'B' ? groupCost(g) : 0), 0) / Math.max(1, ground.reduce((s, g) => s + groupCost(g), 0));
    });
    expect(viaB).toBeGreaterThan(0.75);
  });
  it('never claims to push through the entrance it says is guarded', () => {
    const over = { towers: towers([['sentry', 4], ['mortar', 2]], { x: 3, z: 9 }), killZones: [{ x: 4, z: 10, kills: 40 }] };
    let claims = 0;
    for (let seed = 1; seed < 300; seed++) {
      const p = new HeuristicDirector().plan(ctx({ ...over, seed, waveIndex: seed % 20 }));
      if (p.reasoning?.includes('Entrance A faces')) claims++;
      expect(p.reasoning).not.toContain('weight goes through A');
    }
    expect(claims).toBeGreaterThan(150);
  });
  it('burrows under a single guarded lane', () => {
    const tunnel = (p: WavePlan): number => share(p, ['burrower']) + (p.stratagems.some((s) => s.kind === 'burrow_strike') ? 0.3 : 0);
    const one = { waveIndex: 15, entrances: [{ id: 'A', pathLength: 40, x: 0, z: 10 }], towers: balanced() };
    expect(mean({ ...one, killZones: [{ x: 8, z: 10, kills: 50 }] }, tunnel)).toBeGreaterThan(mean(one, tunnel) + 0.1);
  });
  it('sends runners after loose cores and sprints through slow fields', () => {
    const has = (k: string) => (p: WavePlan): number => (p.stratagems.some((s) => s.kind === k) ? 1 : 0);
    const loose = { cores: { total: 6, home: 3, loose: 2, carried: 0, lost: 1 } };
    expect(mean({ towers: balanced(), ...loose }, has('relay_runners'))).toBeGreaterThan(mean({ towers: balanced() }, has('relay_runners')) + 0.3);
    expect(mean({ towers: balanced(), ...loose }, (p) => share(p, ['dart']))).toBeGreaterThan(mean({ towers: balanced() }, (p) => share(p, ['dart'])));
    const slow = [...balanced(), ...towers([['stasis', 3]])];
    expect(mean({ towers: slow }, has('blitz'))).toBeGreaterThan(mean({ towers: balanced() }, has('blitz')) + 0.3);
  });
  it('gets trickier with difficulty', () => {
    const n = (p: WavePlan): number => p.stratagems.length;
    const at = DIFFICULTIES.map((difficulty) => mean({ difficulty, waveIndex: 16, towers: balanced() }, n));
    expect(at[0]).toBeLessThan(at[1]);
    expect(at[1]).toBeLessThan(at[3]);
    expect(at[0]).toBeLessThanOrEqual(1);
  });
});

describe('scripted and adaptive directors', () => {
  const script = generateScriptedWaves({ waveCount: 20, difficulty: 'warden', allowedEnemies: [...ENEMY_KINDS], entrances: ['A', 'B'], airLanes: ['air1'], seed: 5 });

  it('plays the script verbatim, or falls back', () => {
    const c = ctx({ scripted: script[12] });
    const p = new ScriptedDirector().plan(c);
    expect(p).toEqual(script[12]);
    p.groups[0].count = 999;
    expect(script[12].groups[0].count).not.toBe(999);
    expect(new ScriptedDirector().plan(ctx()).source).toBe('heuristic');
  });

  it('adapts a cunning-scaled share for the same total, keeping the cast', () => {
    const changed: number[] = [];
    for (const difficulty of DIFFICULTIES) {
      let sum = 0;
      for (let w = 2; w < 20; w++) {
        const c = ctx({ waveIndex: w, difficulty, scripted: script[w], towers: towers([['sentry', 7]]), damageByType: { kinetic: 1 }, seed: w * 9 });
        const p = new AdaptiveDirector().plan(c);
        const total = planCost(script[w]).threat;
        expect(planCost(p).threat).toBeLessThanOrEqual(total);
        expect(planCost(p).threat).toBeGreaterThan(0.93 * total - 2);
        expect(violations(p, { ...c, budget: total }), describePlan(p)).toEqual([]);
        for (const g of script[w].groups) expect(p.groups.some((q) => q.kind === g.kind)).toBe(true);
        const before = new Map<string, number>();
        for (const g of script[w].groups) before.set(g.kind, (before.get(g.kind) ?? 0) + groupCost(g));
        for (const g of p.groups) before.set(g.kind, (before.get(g.kind) ?? 0) - groupCost(g));
        sum += [...before.values()].reduce((s, v) => s + Math.abs(v), 0) / 2 / total;
      }
      changed.push(sum / 18);
    }
    expect(changed[0]).toBeLessThan(changed[1]);
    expect(changed[1]).toBeLessThan(changed[3]);
    expect(changed[3]).toBeLessThan(0.6);
  });

  it('leaves the script alone when nothing is known', () => {
    expect(new AdaptiveDirector().plan(ctx({ scripted: script[12] }))).toEqual(script[12]);
  });

  it('scales authored counts', () => {
    const p = scaleScriptedPlan({ index: 0, groups: [{ kind: 'thrall', count: 10, interval: 1, delay: 0, entrance: 'A' }, { kind: 'cantor', count: 1, interval: 1, delay: 0, entrance: 'A' }], stratagems: [], source: 'script' }, 'nightmare');
    expect(p.groups.map((g) => g.count)).toEqual([12, 1]);
  });
});

describe('first flight', () => {
  const flyers = (p: Pick<WavePlan, 'groups'>): number => p.groups.reduce((s, g) => s + (ENEMIES[g.kind].flying ? g.count : 0), 0);
  const blind = towers([['mortar', 3], ['quake', 3]]); // nothing here shoots up: every director wants wings
  const swarm: Pick<WavePlan, 'groups' | 'stratagems'> = { groups: [{ kind: 'wisp', count: 40, interval: 0.4, delay: 0, entrance: 'air1' }, { kind: 'manta', count: 6, interval: 2, delay: 5, entrance: 'air1' }], stratagems: [{ kind: 'air_raid', time: 3 }] };

  it('never opens with a swarm, whoever plans it, and spends the difference on the ground', () => {
    let capped = 0;
    const adaptive = (c: FlightWaveContext): WavePlan => new AdaptiveDirector().plan(c);
    for (const difficulty of DIFFICULTIES) {
      const cap = FIRST_FLIGHT_CAP[difficulty];
      for (let i = 0; i < 40; i++) {
        const c = ctx({ difficulty, waveIndex: 4 + (i % 14), towers: blind, seed: i * 71 + 3, flyersSent: 0 });
        const script: WavePlan = { index: c.waveIndex, source: 'script', stratagems: [], groups: [{ kind: 'wisp', count: 14, interval: 0.6, delay: 0, entrance: 'air1' }, { kind: 'thrall', count: 8, interval: 1, delay: 4, entrance: 'A' }] };
        const plans = [
          new HeuristicDirector().plan(c), validateWavePlan(swarm, c).plan, validateWavePlan({}, c).plan,
          adaptive({ ...c, scripted: script }), adaptive({ ...c, towers: [], scripted: script }),
        ];
        for (const [n, p] of plans.entries()) {
          expect(flyers(p), describePlan(p)).toBeLessThanOrEqual(cap);
          expect(p.stratagems.some((s) => s.kind === 'air_raid')).toBe(false);
          const budget = n < 3 ? c.budget : planCost(script).threat;
          expect(violations(p, { ...c, budget }), describePlan(p)).toEqual([]);
          const asked = n === 1 ? Math.min(budget, planCost(swarm).threat) : budget;
          expect(planCost(p).threat, describePlan(p)).toBeGreaterThan(0.75 * asked);
          if (flyers(p) === cap) capped++;
        }
        expect(flyers(plans[1])).toBe(cap);
      }
    }
    expect(capped).toBeGreaterThan(200);
  }, 60000);

  it('lets them come in force once flyers have been seen, however long ago', () => {
    const c = ctx({ towers: blind });
    expect(flyers(validateWavePlan(swarm, c).plan)).toBeGreaterThan(FIRST_FLIGHT_CAP.warden);
    const { flyersSent: _, ...plain } = c;
    const perf = { sent: 4, killed: 4, reachedHearth: 0, escapedWithCore: 0, avgProgress: 0.5 };
    expect(isFirstFlight(plain)).toBe(true);
    expect(isFirstFlight({ ...plain, enemyPerformance: { thrall: perf } })).toBe(true);
    expect(isFirstFlight({ ...plain, enemyPerformance: { wisp: perf } })).toBe(false);
  });

  it('is always announced, in true numbers', () => {
    const c = ctx({ towers: blind, flyersSent: 0 });
    const plan = { groups: [{ kind: 'crusher' as const, count: 9, interval: 2, delay: 0, entrance: 'A' }, { kind: 'wisp' as const, count: 4, interval: 1, delay: 0, entrance: 'air1' }] };
    for (let i = 1; i < 60; i++) expect(previewOf(plan, 0.3, new Rng(i), c)).toContainEqual({ kind: 'wisp', count: 4 });
  });
});

describe('generateScriptedWaves', () => {
  it('stays legal and in budget, and introduces one kind at a time, by tier', () => {
    for (const difficulty of DIFFICULTIES) {
      for (const waveCount of [1, 5, 10, 14, 20, 40]) {
        for (const pace of ['gentle', 'standard', 'brutal'] as const) {
          const airLanes = waveCount === 14 ? [] : ['air1'];
          const plans = generateScriptedWaves({ waveCount, difficulty, allowedEnemies: [...ENEMY_KINDS], entrances: ['A', 'B'], airLanes, seed: waveCount * 3, pace });
          expect(plans).toHaveLength(waveCount);
          const seen = new Set<EnemyKind>();
          plans.forEach((p, w) => {
            const c = ctx({ waveIndex: w, waveCount, difficulty, airLanes });
            expect(violations(p, c), describePlan(p)).toEqual([]);
            const fresh = [...new Set(p.groups.map((g) => g.kind))].filter((k) => !seen.has(k));
            expect(fresh.length).toBeLessThanOrEqual(1);
            for (const k of fresh) {
              expect(ENEMIES[k].tier).toBeLessThanOrEqual(tierForWave(w, waveCount) + 1e-6);
              seen.add(k);
            }
          });
          if (waveCount === 20) expect(planCost(plans[19]).threat).toBeGreaterThan(planCost(plans[18]).threat);
          if (waveCount === 20) expect(planCost(plans[5]).threat).toBeLessThan(1.15 * planCost(plans[4]).threat);
          if (waveCount >= 20) expect(seen.size).toBeGreaterThanOrEqual(waveCount === 20 ? 12 : 14);
        }
      }
    }
  });
  it('puts bosses where asked and is deterministic', () => {
    const o = { waveCount: 20, difficulty: 'warden' as const, allowedEnemies: [...ENEMY_KINDS], entrances: ['A'], airLanes: ['air1'], seed: 11, bossWaves: [15, 19] };
    const p = generateScriptedWaves(o);
    expect(p[15].groups.some((g) => g.kind === 'seraph')).toBe(true);
    expect(p[19].groups.some((g) => g.kind === 'cantor')).toBe(true);
    expect(p.filter((q) => q.groups.some((g) => ENEMIES[g.kind].size === 'boss'))).toHaveLength(2);
    expect(generateScriptedWaves(o)).toEqual(p);
  });
  it('copes with empty rosters and maps', () => {
    for (const airLanes of [[], ['x']]) {
      const p = generateScriptedWaves({ waveCount: 6, difficulty: 'recruit', allowedEnemies: [], entrances: [], airLanes, seed: 0 });
      expect(p.every((q) => q.groups.length > 0)).toBe(true);
    }
  });
});

describe('describe / taunts', () => {
  const p = new HeuristicDirector().plan(ctx({ waveIndex: 16 }));
  it('previews exactly at accuracy 1 and only ever hides or blurs below it', () => {
    expect(previewOf(p, 1, new Rng(1)).reduce((s, e) => s + e.count, 0)).toBe(totalEnemies(p));
    const kinds = new Set(p.groups.map((g) => g.kind));
    let hidden = 0;
    for (let i = 1; i < 80; i++) {
      const v = previewOf(p, 0.2, new Rng(i));
      expect(v.length).toBeGreaterThan(0);
      expect(v.every((e) => kinds.has(e.kind) && Number.isInteger(e.count) && e.count > 0)).toBe(true);
      if (new Set(v.map((e) => e.kind)).size < kinds.size) hidden++;
    }
    expect(hidden).toBeGreaterThan(10);
  });
  it('has a deep, short, non-repeating pool of lines', () => {
    const all = Object.values(TAUNTS).flat();
    expect(all.length).toBeGreaterThanOrEqual(60);
    expect(new Set(all).size).toBe(all.length);
    expect(Math.max(...all.map((l) => l.length))).toBeLessThanOrEqual(PLAN_LIMITS.tauntChars);
    expect(pickTaunt('kinetic', 'm', 4)).not.toBe(pickTaunt('kinetic', 'm', 5));
  });
});
