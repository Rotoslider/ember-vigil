/** Battlefield fixtures shared by tools/ai-probe.ts and the tests. Not exported from the module. */
import type { TowerKind, TowerReport, WaveContext } from '../core/types';
import { ENEMY_KINDS, STRATAGEM_KINDS } from '../core/types';
import { TOWERS, stratagemBudget, waveBudget } from '../data';
import type { GameDigest } from './digest';
import type { BattleSummary } from './nemesis';

let id = 0;
const tower = (kind: TowerKind, level: number, x: number, z: number, kills = 4, damage = 400): TowerReport =>
  ({ id: ++id, kind, level, x, z, kills, damage });

export function makeContext(over: Partial<WaveContext> = {}): WaveContext {
  const waveIndex = over.waveIndex ?? 7;
  const waveCount = over.waveCount ?? 15;
  const difficulty = over.difficulty ?? 'warden';
  return {
    missionId: 'probe', mapName: 'The Long Grass', biome: 'verdant', difficulty, waveIndex, waveCount,
    budget: waveBudget(waveIndex, waveCount, difficulty),
    stratagemBudget: stratagemBudget(waveIndex, waveCount, difficulty),
    allowedEnemies: ENEMY_KINDS.filter((k) => k !== 'cantor' && k !== 'seraph'),
    allowedStratagems: [...STRATAGEM_KINDS],
    entrances: [{ id: 'A', pathLength: 34, x: 2, z: 1 }, { id: 'B', pathLength: 26, x: 27, z: 3 }],
    airLanes: ['air1'], hearth: { x: 15, z: 16 }, towers: [], damageByType: {}, killsByTower: {}, enemyPerformance: {},
    lanePressure: {}, cores: { total: 10, home: 10, loose: 0, carried: 0, lost: 0 }, playerFlux: 240, killZones: [], memory: [],
    seed: 4242, ...over,
  };
}

export const CONTEXTS: Record<string, () => WaveContext> = {
  opening: () => makeContext({ waveIndex: 0, waveCount: 10, difficulty: 'recruit', allowedEnemies: ['skitter', 'thrall'], airLanes: [] }),
  sentries: () => makeContext({
    waveIndex: 5,
    towers: [tower('sentry', 1, 5, 4, 14, 1900), tower('sentry', 0, 6, 4, 6, 700), tower('sentry', 0, 8, 6, 5, 600), tower('sentry', 1, 10, 9, 9, 1200), tower('scorch', 0, 7, 8, 11, 900)],
    damageByType: { kinetic: 0.82, thermal: 0.18 }, killsByTower: { sentry: 26, scorch: 11 },
    enemyPerformance: {
      skitter: { sent: 20, killed: 20, reachedHearth: 0, escapedWithCore: 0, avgProgress: 0.35 },
      thrall: { sent: 12, killed: 12, reachedHearth: 1, escapedWithCore: 0, avgProgress: 0.55 },
    },
    lanePressure: { A: 0.4, B: 0.62 }, killZones: [{ x: 7, z: 7, kills: 21 }, { x: 11, z: 10, kills: 8 }],
  }),
  lances: () => makeContext({
    waveIndex: 9, difficulty: 'veteran',
    towers: [
      tower('lance', 2, 14, 12, 22, 9400), tower('lance', 1, 16, 12, 11, 4200), tower('stasis', 1, 15, 11, 0, 0), tower('rail', 0, 24, 6, 7, 3100),
      tower('sentry', 1, 13, 13, 8, 1500), tower('arc', 0, 17, 13, 9, 1300), tower('beacon', 0, 15, 13, 0, 0),
    ],
    damageByType: { energy: 0.7, kinetic: 0.2, electric: 0.1 }, killsByTower: { lance: 33, rail: 7, sentry: 8, arc: 9 },
    enemyPerformance: {
      husk: { sent: 6, killed: 6, reachedHearth: 0, escapedWithCore: 0, avgProgress: 0.7 },
      warder: { sent: 2, killed: 2, reachedHearth: 0, escapedWithCore: 0, avgProgress: 0.72 },
      dart: { sent: 8, killed: 6, reachedHearth: 3, escapedWithCore: 2, avgProgress: 0.93 },
      skitter: { sent: 24, killed: 23, reachedHearth: 4, escapedWithCore: 1, avgProgress: 0.8 },
    },
    lanePressure: { A: 0.81, B: 0.66 }, killZones: [{ x: 15, z: 13, kills: 38 }],
    cores: { total: 10, home: 6, loose: 1, carried: 0, lost: 3 }, playerFlux: 610,
    memory: ['On Glacier Line the Warden trusted two Lances at the Hearth and left the far gates open.', 'It spends late. Six hundred flux were still in its box when our Darts took the last core.'],
  }),
  adaptive: () => makeContext({
    waveIndex: 6, waveCount: 12, entrances: [{ id: 'A', pathLength: 40, x: 1, z: 8 }],
    towers: [tower('mortar', 0, 12, 14, 9, 2100), tower('quake', 0, 9, 9, 12, 2600), tower('scorch', 1, 8, 9, 10, 1700), tower('sentry', 0, 6, 9, 4, 600)],
    damageByType: { explosive: 0.3, seismic: 0.37, thermal: 0.24, kinetic: 0.09 }, killsByTower: { mortar: 9, quake: 12, scorch: 10, sentry: 4 },
    enemyPerformance: { thrall: { sent: 14, killed: 14, reachedHearth: 0, escapedWithCore: 0, avgProgress: 0.42 }, wisp: { sent: 4, killed: 1, reachedHearth: 3, escapedWithCore: 2, avgProgress: 0.96 } },
    lanePressure: { A: 0.42, air1: 0.96 }, killZones: [{ x: 9, z: 9, kills: 20 }], cores: { total: 8, home: 6, loose: 0, carried: 0, lost: 2 },
    scripted: { index: 6, source: 'script', stratagems: [], groups: [
      { kind: 'thrall', count: 14, interval: 1.2, delay: 0, entrance: 'A' }, { kind: 'husk', count: 3, interval: 3, delay: 8, entrance: 'A' },
    ] },
  }),
  nightmare: () => makeContext({
    waveIndex: 17, waveCount: 20, difficulty: 'nightmare', mapName: 'Caldera Forge', biome: 'caldera',
    towers: [
      ...[0, 1, 2, 3].map((i) => tower('rail', 2, 4 + i, 3 + i, 12, 8800)), tower('javelin', 2, 14, 13, 14, 7600), tower('javelin', 1, 16, 13, 9, 4100),
      tower('stasis', 2, 6, 5, 0, 0), tower('arc', 2, 7, 6, 21, 5200), tower('quake', 1, 9, 8, 15, 6100), tower('dronebay', 0, 15, 14, 3, 900), tower('scorch', 2, 24, 6, 18, 4300),
    ],
    damageByType: { kinetic: 0.5, explosive: 0.17, electric: 0.1, seismic: 0.12, thermal: 0.08, energy: 0.03 }, killsByTower: { rail: 48, javelin: 23, arc: 21, quake: 15, scorch: 18 },
    enemyPerformance: {
      crusher: { sent: 2, killed: 2, reachedHearth: 0, escapedWithCore: 0, avgProgress: 0.5 }, manta: { sent: 5, killed: 5, reachedHearth: 0, escapedWithCore: 0, avgProgress: 0.6 },
      shade: { sent: 9, killed: 6, reachedHearth: 4, escapedWithCore: 2, avgProgress: 0.9 }, burrower: { sent: 3, killed: 3, reachedHearth: 0, escapedWithCore: 0, avgProgress: 0.4 },
    },
    lanePressure: { A: 0.45, B: 0.85 }, killZones: [{ x: 7, z: 6, kills: 52 }, { x: 14, z: 12, kills: 20 }],
    cores: { total: 8, home: 3, loose: 0, carried: 0, lost: 5 }, playerFlux: 1250,
    memory: ['The Warden builds walls of Rails at the first gate it sees.'],
  }),
};

/** Mid-mission: two gates, a Lance that carries, an idle Scorch, flyers next. */
export function makeDigest(over: Partial<GameDigest> = {}): GameDigest {
  const t = (id: number, kind: TowerKind, level: number, x: number, z: number, kills: number, damage: number): GameDigest['towers'][number] =>
    ({ id, kind, level, x, z, kills, damage, builtAt: 20, upgradeCost: level < 2 ? TOWERS[kind].levels[level + 1].cost : null, sellValue: Math.round(TOWERS[kind].levels[0].cost * 0.75) });
  return {
    missionId: 'c1m2', missionName: 'The Long Grass', biome: 'verdant', difficulty: 'warden', timeSec: 300, speed: 1, paused: false,
    wave: { index: 6, total: 12, inProgress: false, countdown: 18, enemiesAlive: 0 },
    flux: 340, cores: { total: 10, home: 9, loose: 0, carried: 0, lost: 1 },
    towers: [
      t(1, 'sentry', 1, 15, 4, 19, 2300), t(2, 'sentry', 0, 14, 5, 8, 900), t(3, 'lance', 0, 14, 12, 12, 3800), t(4, 'scorch', 0, 26, 14, 0, 40), t(5, 'scorch', 1, 15, 6, 21, 2100),
    ],
    entrances: [{ id: 'A', x: 15, z: 0 }, { id: 'B', x: 29, z: 16 }], airLanes: ['air1'], hearth: { x: 15, z: 16 },
    lanePressure: { A: 0.35, B: 0.78 },
    allowedTowers: (['sentry', 'scorch', 'lance', 'stasis', 'rail', 'javelin'] as const).map((kind) => ({ kind, cost: TOWERS[kind].levels[0].cost })),
    abilities: [{ kind: 'recall_pulse', ready: true, cooldown: 0 }, { kind: 'orbital_lance', ready: false, cooldown: 22 }],
    enemies: {}, preview: [{ kind: 'wisp', count: 8 }, { kind: 'husk', count: 4 }], selectedTowerId: null, ...over,
  };
}

export const makeSummary = (over: Partial<BattleSummary> = {}): BattleSummary => ({
  missionId: 'c2m1', mapName: 'Glacier Line', biome: 'glacier', difficulty: 'warden', victory: true, coresKept: 6, coresTotal: 10, wavesCleared: 12, waveCount: 12,
  towers: [{ kind: 'lance', built: 4, kills: 88, damage: 41000 }, { kind: 'sentry', built: 5, kills: 61, damage: 12000 }, { kind: 'stasis', built: 1, kills: 0, damage: 0 }],
  favouredArea: 'at the Hearth', leakers: [{ kind: 'dart', escapedWithCore: 3, reachedHearth: 9 }, { kind: 'wisp', escapedWithCore: 1, reachedHearth: 5 }],
  averageBank: 620, ...over,
});
