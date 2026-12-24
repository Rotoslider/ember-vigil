/** What a live director may do to an authored wave (MissionDef.directorMode). */
import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, STRATAGEM_KINDS } from '../core/types';
import type { DifficultyId, SpawnGroup, StratagemKind, WaveContext, WavePlan } from '../core/types';
import { ENEMIES, authoredWave, waveBudget } from '../data';
import { AUTHORED } from './testAuthored';
import {
  AdaptiveDirector, FIRST_FLIGHT_CAP, baselinePlan, isRest, missionContext, planCost, previewOf, respendShare, stratagemKinds, validateAdaptation,
} from './index';
import type { FlightWaveContext, MissionRules } from './index';
import { Rng } from '../core/util';

const g = (kind: SpawnGroup['kind'], count: number, more: Partial<SpawnGroup> = {}): SpawnGroup =>
  ({ kind, count, interval: 1, delay: 0, entrance: ENEMIES[kind].flying ? 'air1' : 'A', ...more });
const wave = (index: number, groups: SpawnGroup[], more: Partial<WavePlan> = {}): WavePlan => ({ index, groups, stratagems: [], source: 'script', ...more });
const threat = (p: Pick<WavePlan, 'groups'>): number => planCost({ groups: p.groups, stratagems: [] }).threat;
const bosses = (p: WavePlan): SpawnGroup[] => p.groups.filter((x) => ENEMIES[x.kind].size === 'boss');
const flyers = (p: Pick<WavePlan, 'groups'>): number => p.groups.reduce((n, x) => n + (ENEMIES[x.kind].flying ? x.count : 0), 0);

/** What the sim would report before `index`, with a defence that has an obvious weakness. */
function report(waves: WavePlan[], index: number, difficulty: DifficultyId = 'veteran', over: Partial<FlightWaveContext> = {}): FlightWaveContext {
  const waveCount = waves.length;
  return {
    missionId: 'test', mapName: 'Test', biome: 'verdant', difficulty, waveIndex: index, waveCount,
    budget: waveBudget(index, waveCount, difficulty), stratagemBudget: 60, allowedEnemies: Object.keys(ENEMIES) as WaveContext['allowedEnemies'],
    allowedStratagems: [...STRATAGEM_KINDS], entrances: [{ id: 'A', pathLength: 40, x: 0, z: 10 }, { id: 'B', pathLength: 40, x: 30, z: 10 }],
    airLanes: ['air1'], hearth: { x: 15, z: 10 },
    towers: Array.from({ length: 9 }, (_, i) => ({ id: i + 1, kind: 'mortar' as const, level: 1, x: 14 + (i % 3), z: 5 + Math.floor(i / 3), kills: 9, damage: 900 })),
    damageByType: { explosive: 1 }, killsByTower: { mortar: 20 }, enemyPerformance: {}, lanePressure: {},
    cores: { total: 6, home: 6, loose: 0, carried: 0, lost: 0 }, playerFlux: 300, killZones: [{ x: 15, z: 7, kills: 20 }], memory: [], seed: 7, flyersSent: 9,
    scripted: authoredWave(waves[index], { difficulty }), ...over,
  };
}

/** Rises to a boss wave; Manta and Crusher come late, Hexer never. */
const WAVES: WavePlan[] = Array.from({ length: 16 }, (_, i) => wave(i, [
  g('thrall', 6 + 2 * i, { delay: 0 }), g('skitter', 10 + 2 * i, { delay: 6 }),
  ...(i >= 3 ? [g('husk', 2 + i, { delay: 10, entrance: 'B' })] : []),
  ...(i >= 12 ? [g('manta', 2, { delay: 12 }), g('wisp', 4, { delay: 12 })] : []),
  ...(i === 15 ? [g('cantor', 1, { delay: 20 })] : []),
]));
const ADAPTIVE: MissionRules = { directorMode: 'adaptive', waves: WAVES };

/** Every rule at once. */
function broken(p: WavePlan, ctx: FlightWaveContext, rules: MissionRules): string[] {
  const bad: string[] = [];
  const script = ctx.scripted as WavePlan;
  const roster = missionContext(ctx, rules).roster ?? [];
  for (const x of p.groups) {
    if (!roster.includes(x.kind)) bad.push(`early ${x.kind}`);
    if ('minDifficulty' in x || 'maxDifficulty' in x) bad.push('gate fields');
  }
  if (Math.abs(threat(p) - threat(script)) > 0.1 * threat(script) + 1e-6) bad.push(`threat ${threat(p)} for ${threat(script)}`);
  const strip = (x: SpawnGroup): string => `${x.kind} ${x.count} ${x.delay} ${x.entrance}`;
  if (bosses(p).map(strip).join() !== bosses(script).map(strip).join()) bad.push('bosses');
  for (const k of new Set(script.groups.map((x) => x.kind))) if (!p.groups.some((x) => x.kind === k)) bad.push(`lost ${k}`);
  const same = script.groups.reduce((n, x) => n + Math.min(threat({ groups: [x] }), threat({ groups: p.groups.filter((y) => y.kind === x.kind && y.delay === x.delay && y.entrance === x.entrance) })), 0);
  if (same < (1 - respendShare(ctx)) * threat(script) - 12) bad.push(`only ${same} of ${threat(script)} is the author's`);
  const added = p.stratagems.filter((s) => !script.stratagems.some((a) => a.kind === s.kind && a.time === s.time));
  if (p.stratagems.length - added.length !== script.stratagems.length) bad.push('authored stratagem lost');
  if (script.lockStratagems && added.length) bad.push('locked');
  for (const s of added) {
    if (rules.bannedStratagems?.includes(s.kind)) bad.push(`banned ${s.kind}`);
    if (stratagemKinds(s.kind, ctx.waveIndex, ctx.waveCount).some((k) => !roster.includes(k))) bad.push(`${s.kind} brings a new kind`);
    if (isRest(ctx) && stratagemKinds(s.kind, ctx.waveIndex, ctx.waveCount).length) bad.push(`${s.kind} in a rest`);
  }
  return bad;
}

const HOSTILE: Record<string, unknown> = {
  'new kinds early': { groups: [{ kind: 'manta', count: 6, entrance: 'air1' }, { kind: 'crusher', count: 2, entrance: 'A' }, { kind: 'hexer', count: 5, entrance: 'B' }, { kind: 'skitter', count: 9, entrance: 'B' }] },
  'triple budget': { groups: [{ kind: 'husk', count: 60, entrance: 'A' }, { kind: 'husk', count: 60, entrance: 'B' }, { kind: 'thrall', count: 500, entrance: 'A' }] },
  'own bosses': { groups: [{ kind: 'cantor', count: 3, entrance: 'A' }, { kind: 'seraph', count: 2, entrance: 'air1' }, { kind: 'thrall', count: 12, entrance: 'A' }] },
  '40 flyers': { groups: [{ kind: 'wisp', count: 40, interval: 0.1, entrance: 'air1' }] },
  'every stratagem twice': { groups: [{ kind: 'thrall', count: 4, entrance: 'A' }], stratagems: [...STRATAGEM_KINDS, ...STRATAGEM_KINDS].map((kind) => ({ kind, time: 5 })) },
  'thins everything': { thin: ['thrall', 'skitter', 'husk', 'manta', 'wisp', 'cantor'], groups: [{ kind: 'skitter', count: 400, interval: 0, delay: 9999, entrance: 'nowhere' }] },
  'elite horde': { groups: [{ kind: 'husk', count: 30, elite: true, entrance: 'B' }] },
};

describe('mission contract', () => {
  it('repairs hostile plans: debuts, threat, bosses, flyers, stratagems', () => {
    for (const difficulty of DIFFICULTIES) for (let i = 0; i < WAVES.length; i++) for (const [name, raw] of Object.entries(HOSTILE)) {
      for (const flyersSent of [0, 9]) {
        const ctx = report(WAVES, i, difficulty, { flyersSent });
        const { plan } = validateAdaptation(raw, missionContext(ctx, ADAPTIVE, 'llm'));
        const why = `${name}, wave ${i}, ${difficulty}, ${flyersSent} flyers before`;
        // Cutting a first flight may leave the author's own flock smaller; everything else holds.
        const rules = broken(plan, ctx, ADAPTIVE).filter((b) => flyersSent || !/author's/.test(b));
        expect(rules, why).toEqual([]);
        if (!flyersSent) expect(flyers(plan), why).toBeLessThanOrEqual(FIRST_FLIGHT_CAP[difficulty]);
      }
    }
  }, 60_000);

  it('uses what a sensible reply asks for, and says when it could not', () => {
    const ctx = missionContext(report(WAVES, 13), ADAPTIVE, 'llm');
    const { plan, ok } = validateAdaptation(
      { thin: ['skitter'], groups: [{ kind: 'wisp', count: 8, delay: 4, entrance: 'air1' }], stratagems: [{ kind: 'spore_fog', time: 9 }], intent: 'Wings', taunt: 'Look up.' }, ctx);
    expect(ok).toBe(true);
    expect(plan).toMatchObject({ source: 'llm', intent: 'Wings', taunt: 'Look up.' });
    expect(flyers(plan)).toBeGreaterThanOrEqual(flyers(ctx.scripted as WavePlan) + 8);
    expect(plan.stratagems.map((s) => s.kind)).toEqual(['spore_fog']);
    for (const raw of [null, 'no', {}, { groups: [] }, { groups: [{ kind: 'hexer', count: 3, entrance: 'A' }] }]) {
      const r = validateAdaptation(raw, ctx);
      expect(r.ok).toBe(false);
      expect(r.plan).toEqual(new AdaptiveDirector().plan(ctx));
    }
  });

  it('plays the authored waves without the LLM, in every mode', () => {
    for (const difficulty of DIFFICULTIES) for (let i = 0; i < WAVES.length; i++) for (const seed of [1, 2, 3]) {
      const ctx = report(WAVES, i, difficulty, { seed });
      expect(baselinePlan(ctx, { ...ADAPTIVE, directorMode: 'script' })).toEqual(ctx.scripted);
      const p = baselinePlan(ctx, ADAPTIVE);
      expect(broken(p, ctx, ADAPTIVE), `wave ${i} ${difficulty}`).toEqual([]);
      expect(baselinePlan(ctx, { ...ADAPTIVE, directorMode: 'unbound' })).toEqual(p);
    }
  }, 60_000);

  it('gives the LLM the whole wave only in unbound missions, around the authored bosses', () => {
    const ctx = report(WAVES, 15);
    const free = missionContext(ctx, { ...ADAPTIVE, directorMode: 'unbound' }, 'llm');
    expect(free.budget).toBe(ctx.budget);
    expect(free.scripted?.groups.map((x) => x.kind)).toEqual(['cantor']);
    expect(free.roster).toBeUndefined();
    expect(missionContext(report(WAVES, 3), { ...ADAPTIVE, directorMode: 'unbound' }, 'llm').scripted).toBeUndefined();
    const bound = missionContext(ctx, ADAPTIVE, 'llm');
    expect(bound.budget).toBe(Math.round(threat(ctx.scripted as WavePlan)));
    expect(bound.scripted).toBe(ctx.scripted);
  });

  it('keeps bosses and rests the author\'s in unbound missions too', () => {
    const rules: MissionRules = { ...ADAPTIVE, directorMode: 'unbound' };
    // No boss on the menu, in a boss wave or any other.
    for (const i of [3, 12, 15]) {
      const free = missionContext(report(WAVES, i), rules, 'llm');
      expect(free.allowedEnemies.filter((k) => ENEMIES[k].size === 'boss')).toEqual([]);
      expect(free.allowedEnemies).toContain('thrall');
    }
    // A rest keeps its size, and nothing arrives by stratagem.
    const quiet = WAVES.map((w, i) => (i === 13 ? { ...w, groups: [g('skitter', 14), g('dart', 3)] } : w));
    const rest = report(quiet, 13, 'nightmare');
    expect(isRest(rest)).toBe(true);
    const held = missionContext(rest, { ...rules, waves: quiet }, 'llm');
    expect(held.budget).toBe(Math.round(threat(rest.scripted as WavePlan)));
    expect(held.budget).toBeLessThan(0.5 * rest.budget);
    for (const k of held.allowedStratagems) expect(stratagemKinds(k, 13, quiet.length)).toEqual([]);
    expect(held.allowedStratagems.length).toBeGreaterThan(0);
  });

  it('honours locks, bans and rests, but keeps what the author wrote', () => {
    const asks = { groups: [{ kind: 'thrall', count: 9, entrance: 'A' }], stratagems: STRATAGEM_KINDS.map((kind) => ({ kind, time: 5 })) };
    const banned: StratagemKind[] = ['emp_storm', 'blitz', 'enrage', 'tower_hex'];
    const waves = WAVES.map((w, i) => (i === 14 ? { ...w, stratagems: [{ kind: 'emp_storm' as const, time: 9, cell: { x: 15, z: 7 } }] } : w));
    for (const lockStratagems of [true, false]) {
      const mine = waves.map((w) => ({ ...w, lockStratagems }));
      const rules: MissionRules = { directorMode: 'adaptive', waves: mine, bannedStratagems: banned };
      const ctx = report(mine, 14, 'nightmare');
      for (const p of [baselinePlan(ctx, rules), validateAdaptation(asks, missionContext(ctx, rules, 'llm')).plan]) {
        expect(broken(p, ctx, rules)).toEqual([]);
        expect(p.stratagems.filter((s) => s.kind === 'emp_storm')).toHaveLength(1);
        if (lockStratagems) expect(p.stratagems).toHaveLength(1);
      }
      if (!lockStratagems) expect(validateAdaptation(asks, missionContext(ctx, rules, 'llm')).plan.stratagems.length).toBeGreaterThan(1);
    }
    const quiet = WAVES.map((w, i) => (i === 13 ? { ...w, groups: [g('skitter', 14), g('dart', 3)] } : w));
    const rest = report(quiet, 13, 'nightmare');
    expect(isRest(rest)).toBe(true);
    const rules: MissionRules = { directorMode: 'adaptive', waves: quiet };
    expect(broken(validateAdaptation(asks, missionContext(rest, rules, 'llm')).plan, rest, rules)).toEqual([]);
    expect(broken(baselinePlan(rest, rules), rest, rules)).toEqual([]);
  });

  it('holds on the real campaign, wave by wave', () => {
    for (const m of AUTHORED) for (const difficulty of DIFFICULTIES) for (let i = 0; i < m.waves.length; i++) {
      const rules: MissionRules = m;
      const ids = [...new Set(m.waves.flatMap((w) => w.groups.map((x) => x.entrance)))];
      const ctx = report(m.waves, i, difficulty, {
        entrances: m.map.entrances.map((e) => ({ id: e.id, pathLength: 40, x: e.x, z: e.z })), airLanes: (m.map.airLanes ?? []).map((l) => l.id),
      });
      expect(ids.every((id) => [...ctx.entrances.map((e) => e.id), ...ctx.airLanes].includes(id))).toBe(true);
      const why = `${m.id} wave ${i + 1} ${difficulty}`;
      if (m.directorMode === 'script') expect(baselinePlan(ctx, rules), why).toEqual(ctx.scripted);
      else {
        expect(broken(baselinePlan(ctx, rules), ctx, rules), why).toEqual([]);
        // Unbound missions meet the LLM through validateWavePlan(); an authored wave is only ever adapted.
        for (const [name, raw] of Object.entries(HOSTILE)) expect(broken(validateAdaptation(raw, missionContext(ctx, { ...rules, directorMode: 'adaptive' }, 'llm')).plan, ctx, rules), `${why}, ${name}`).toEqual([]);
      }
    }
  }, 60_000);
});

describe('authoredWave', () => {
  it('scales once, to the nearest unit, and drops gated groups', () => {
    const w = wave(4, [g('thrall', 3), g('husk', 4, { minDifficulty: 'veteran' }), g('dart', 5, { maxDifficulty: 'recruit' }), g('cantor', 1)]);
    const kinds = (d: DifficultyId): string => authoredWave(w, { difficulty: d }).groups.map((x) => `${x.count} ${x.kind}`).join(', ');
    expect(kinds('recruit')).toBe('3 thrall, 4 dart, 1 cantor');
    expect(kinds('warden')).toBe('3 thrall, 1 cantor');
    expect(kinds('veteran')).toBe('3 thrall, 4 husk, 1 cantor');
    expect(kinds('nightmare')).toBe('4 thrall, 5 husk, 1 cantor');
    expect(authoredWave(w, { difficulty: 'veteran' }).groups.some((x) => 'minDifficulty' in x)).toBe(false);
    expect(w.groups).toHaveLength(4);
  });

  it('never empties a wave, and a gated group does not change its neighbours\' elite rolls', () => {
    expect(authoredWave(wave(0, [g('thrall', 5, { minDifficulty: 'nightmare' })]), { difficulty: 'recruit' }).groups).toHaveLength(1);
    const plain = wave(9, Array.from({ length: 12 }, () => g('thrall', 5)));
    const gated = wave(9, plain.groups.map((x, i) => (i % 3 === 0 ? { ...x, minDifficulty: 'nightmare' as const } : x)));
    const rolls = authoredWave(plain, { difficulty: 'warden', eliteChance: 0.5, seed: 3 }).groups.map((x) => x.elite);
    expect(new Set(rolls).size).toBe(2);
    expect(authoredWave(gated, { difficulty: 'warden', eliteChance: 0.5, seed: 3 }).groups.map((x) => x.elite)).toEqual(rolls.filter((_, i) => i % 3 !== 0));
    expect(authoredWave(wave(9, [g('thrall', 5, { elite: false })]), { difficulty: 'warden', eliteChance: 1 }).groups[0].elite).toBe(false);
  });

  it('is announced truthfully: an elite in the preview is one on the field', () => {
    const p = { groups: [g('husk', 6, { elite: true }), g('husk', 9), g('thrall', 30)] };
    for (let i = 0; i < 200; i++) for (const e of previewOf(p, 0.5, new Rng(i))) if (e.kind === 'husk' && !e.elite) expect(e.count).toBeLessThan(13);
    const only = { groups: [g('husk', 6, { elite: true })] };
    for (let i = 0; i < 50; i++) expect(previewOf(only, 0.3, new Rng(i))[0].elite).toBe(true);
  });
});
