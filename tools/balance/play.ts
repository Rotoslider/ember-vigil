/** One mission, one difficulty, one skill, one seed → one record. Pure and deterministic. */
import type { DifficultyId, EnemyKind, MapDef, TowerKind, WavePlan } from '../../src/core/types';
import { ELITE, ENEMIES, TOWERS } from '../../src/data';
import * as DATA from '../../src/data';
import { createAiClient } from '../../src/ai';
import { HeuristicDirector } from '../../src/director';
import { WavePlanner } from '../../src/game/comms/planner';
import { SIM_RULES, createSim } from '../../src/sim';
import { createBot } from '../../src/sim/bot';
import type { BotSkill, SkillProfile } from '../../src/sim/bot';
import { loadMission, missionIndex, plausibleTech } from './mission';
import type { DirectorChoice } from './mission';

export interface Job {
  mission: string;
  difficulty: DifficultyId;
  skill: BotSkill;
  seed: number;
  waves?: number;
  standIn?: boolean;
  /** Restrict / remove tower kinds. */
  only?: TowerKind[];
  ban?: TowerKind[];
  /** Default 'mission'. */
  director?: DirectorChoice;
  /** Ask the live LLM director for every wave, as the game does with the setting on. */
  llm?: boolean;
  tech?: 'none' | 'plausible';
  mutators?: string[];
  /** Data-table overrides for what-if runs: "TOWERS.rail.levels.0.cost" → 280. */
  set?: Record<string, number>;
  trace?: boolean;
  /** Return the plan of every wave that ran. */
  keepPlans?: boolean;
  /** Overrides on the bot's skill profile. */
  tune?: Partial<SkillProfile>;
  randomKinds?: boolean;
  favour?: { kind: TowerKind; share: number };
  /** Re-spend this share of every wave's threat (from wave 6 on) on one enemy kind; waves then run as scripted. */
  push?: { kind: EnemyKind; share: number };
}

export interface WaveRow { wave: number; units: number; reached: number; lost: number; seconds: number; flux: number; towers: number }

/** One boss: how it left the field, and what it had left (hull and shield, 0 to 1) when it touched the Hearth and at the end. */
export interface BossRow {
  kind: EnemyKind;
  wave: number;
  /** Null: it never got there. */
  hearthHull: number | null;
  endHull: number;
  cores: number;
  /** Seconds from leaving the Hearth to the end. */
  exitSec: number;
  end: 'killed' | 'escaped' | 'alive';
}

export interface RunRecord {
  mission: string;
  source: string;
  difficulty: DifficultyId;
  skill: BotSkill;
  seed: number;
  favour?: TowerKind;
  push?: EnemyKind;
  /** What planned the waves: 'adaptive', 'script', 'unbound', 'heuristic', with '+llm' when the LLM was asked. */
  director: string;
  /** Waves that ran, by WavePlan.source. */
  plans: Partial<Record<WavePlan['source'], number>>;
  /** Why the LLM's plan was not used, when it was not. */
  llmMisses?: string[];
  victory: boolean;
  /** False when the run hit the time cap without an outcome. */
  finished: boolean;
  coresKept: number;
  coresTotal: number;
  wavesCleared: number;
  waveCount: number;
  /** The wave in play (counted from 1) when the first core left the map for good. Null: none did. */
  firstLossWave: number | null;
  /** The same for the last core lost: in a defeat, the wave that ended the battle. */
  lastLossWave: number | null;
  timeSec: number;
  score: number;
  banked: number;
  earned: number;
  spent: number;
  towers: number;
  upgrades: number;
  sells: number;
  earlyCalls: number;
  abilities: number;
  mazeGain: number;
  kills: number;
  spentBy: Partial<Record<TowerKind, number>>;
  builtBy: Partial<Record<TowerKind, number>>;
  /** Flux invested × waves it stood for: the fair denominator for damage (early towers work longer). */
  fluxWaves: Partial<Record<TowerKind, number>>;
  killsBy: Partial<Record<TowerKind, number>>;
  damageBy: Partial<Record<TowerKind, number>>;
  enemies: Partial<Record<EnemyKind, { spawned: number; reached: number; escapedWithCore: number }>>;
  waves: WaveRow[];
  bosses: BossRow[];
  ms: number;
  trace?: string[];
  ran?: WavePlan[];
}

/** The real game server; it is only contacted with Job.llm. */
const LLM_SERVER = 'http://127.0.0.1:8787/api';

/** 90 minutes of mission time: nothing sane takes longer. */
const MAX_TICKS = 90 * 60 * 30;

export function applyOverrides(set: Record<string, number>): void {
  for (const [path, value] of Object.entries(set)) {
    const keys = path.split('.');
    let node = { ...DATA, SIM_RULES } as unknown as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) {
      node = node?.[k] as Record<string, unknown>;
      if (node === undefined || node === null) throw new Error(`--set ${path}: no such field (${k})`);
    }
    const last = keys[keys.length - 1];
    if (typeof node[last] !== 'number') throw new Error(`--set ${path}: not a number field`);
    node[last] = value;
  }
}

/** Same threat, different mix: shrink every non-boss group and spend what that frees on `kind`. */
function pushKind(plan: WavePlan, push: { kind: EnemyKind; share: number }, map: MapDef): WavePlan {
  if (plan.index < 5) return plan;
  let freed = 0;
  const groups = plan.groups.map((g) => {
    if (ENEMIES[g.kind].size === 'boss') return { ...g };
    const cut = Math.min(g.count - 1, Math.round(g.count * push.share));
    freed += cut * ENEMIES[g.kind].threat * (g.elite ? ELITE.threatMult : 1);
    return { ...g, count: g.count - cut };
  });
  const def = ENEMIES[push.kind];
  const lanes = def.flying ? (map.airLanes ?? []) : map.entrances;
  const count = Math.round(freed / def.threat);
  if (!lanes.length || count < 1) return plan;
  const interval = Math.min(1.5, Math.max(0.35, 1.9 - def.speed * 0.2), 40 / count);
  for (let i = 0; i < Math.min(lanes.length, count); i++) {
    const n = Math.floor(count / lanes.length) + (i < count % lanes.length ? 1 : 0);
    if (n > 0) groups.push({ kind: push.kind, count: n, interval, delay: 4 + i * 2, entrance: lanes[i].id, elite: false });
  }
  return { ...plan, groups };
}

export async function play(job: Job): Promise<RunRecord> {
  const t0 = performance.now();
  if (job.set) applyOverrides(job.set);
  const m = await loadMission(job.mission, { waves: job.waves, standIn: job.standIn });
  let towers = job.only?.length ? m.allowedTowers.filter((k) => job.only!.includes(k)) : m.allowedTowers;
  if (job.ban?.length) towers = towers.filter((k) => !job.ban!.includes(k));
  const sim = createSim({
    map: m.map, difficulty: job.difficulty, seed: job.seed, startFlux: m.startFlux, waveCount: m.waveCount, interWaveTime: m.interWaveTime,
    allowedTowers: towers, allowedAbilities: m.allowedAbilities, allowedEnemies: m.allowedEnemies, mutators: job.mutators ?? m.mutators,
    tech: job.tech === 'plausible' && m.source !== 'skirmish' ? plausibleTech(missionIndex(m.id)) : [],
    effects: m.effects,
    scriptedWaves: m.waves.slice(0, m.waveCount).map((w) => (job.push ? pushKind(w, job.push, m.map) : w)), missionId: m.id,
  });
  const bot = createBot(sim, { skill: job.skill, seed: job.seed * 7919 + 13, tune: job.tune, randomKinds: job.randomKinds, favour: job.favour });
  const choice = job.push ? 'script' : job.director ?? 'mission';
  const mode = choice === 'mission' || choice === 'heuristic' ? m.directorMode : choice;
  const llm = !!job.llm && choice !== 'heuristic' && mode !== 'script';
  const heuristic = choice === 'heuristic' ? new HeuristicDirector() : null;
  // The game's own planner: same contexts, same contract, same moment (one wave ahead, when the wave before it starts).
  let settled: (() => void) | null = null;
  const misses: string[] = [];
  const planner = new WavePlanner({
    sim, ai: createAiClient(LLM_SERVER), mission: { directorMode: mode, map: m.map, waves: m.waves, bannedStratagems: m.bannedStratagems },
    useLlm: () => llm,
    onPlan: (plan) => {
      if (llm && plan.source !== 'llm') misses.push(`w${plan.index + 1} ${planner.trace?.waveIndex === plan.index ? planner.trace.reason : 'deadline'}`);
      settled?.();
    },
    onLast: () => settled?.(),
  });
  const s = sim.state;
  const trace: string[] = [];
  const say = (line: string): void => { if (job.trace) trace.push(`${s.time.toFixed(1).padStart(7)}  ${line}`); };
  const plans: RunRecord['plans'] = {};
  const ran: WavePlan[] = [];
  const planNext = async (): Promise<void> => {
    const next = s.wave.index + 1;
    if (next >= m.waveCount) return;
    if (heuristic) { sim.setWavePlan(heuristic.plan(sim.getWaveContext(next))); return; }
    // The mission stands still while the LLM thinks: in the game it does so during the wave before.
    const done = llm ? new Promise<void>((resolve) => { settled = resolve; }) : null;
    planner.next();
    await done;
  };
  await planNext();

  const spentBy: Partial<Record<TowerKind, number>> = {};
  const fluxWaves: Partial<Record<TowerKind, number>> = {};
  const rows: WaveRow[] = [];
  let reached = 0;
  let lost = 0;
  let firstLossWave: number | null = null;
  let lastLossWave: number | null = null;
  let waveStart = 0;
  let units = 0;
  const close = (): void => {
    for (const t of s.towers) if (t.state !== 'building') fluxWaves[t.kind] = (fluxWaves[t.kind] ?? 0) + t.spent;
    rows.push({ wave: s.wave.index, units, reached, lost, seconds: Math.round(s.time - waveStart), flux: Math.round(s.flux), towers: s.towers.length });
    reached = 0;
    lost = 0;
    units = 0;
  };
  let reachedTotal = 0;
  const reachedNow = (): number => {
    let n = 0;
    for (const k of Object.keys(s.stats.byEnemy) as EnemyKind[]) n += s.stats.byEnemy[k].reachedHearth;
    return n;
  };

  const bosses = new Map<number, BossRow & { left: number }>();
  const watchBosses = (): void => {
    for (const e of s.enemies) {
      if (ENEMIES[e.kind].size !== 'boss') continue;
      let b = bosses.get(e.id);
      if (!b) bosses.set(e.id, (b = { kind: e.kind, wave: e.wave, hearthHull: null, endHull: 1, cores: 0, exitSec: 0, end: 'alive', left: -1 }));
      b.endHull = Math.max(0, e.hp / e.maxHp);
      if (e.mode === 'advance') continue;
      if (b.hearthHull === null) b.hearthHull = b.endHull;
      if (e.mode === 'flee' && b.left < 0) b.left = s.time;
      b.cores = e.carrying;
      if (b.left >= 0) b.exitSec = s.time - b.left;
    }
  };

  for (let i = 0; i < MAX_TICKS && s.outcome === 'playing'; i++) {
    bot.act();
    sim.step();
    watchBosses();
    for (const e of sim.drainEvents()) {
      switch (e.type) {
        case 'towerBuilt': spentBy[e.kind] = (spentBy[e.kind] ?? 0) + e.cost; say(`build ${TOWERS[e.kind].name} at ${e.cx},${e.cz} (${e.cost}), ${Math.round(s.flux)} left`); break;
        case 'towerUpgraded': spentBy[e.kind] = (spentBy[e.kind] ?? 0) + e.cost; say(`upgrade ${TOWERS[e.kind].name} #${e.id} to Mk ${e.level + 1} (${e.cost})`); break;
        case 'towerSold': say(`sell ${TOWERS[e.kind].name}`); break;
        case 'abilityUsed': say(`ability ${e.kind}`); break;
        case 'coreGrabbed': say(`core ${e.coreId} grabbed from ${e.from}`); break;
        case 'enemyDeath': { const b = bosses.get(e.id); if (b) { b.end = 'killed'; b.endHull = 0; say(`BOSS DOWN: ${e.kind}`); } break; }
        case 'enemyExit': { const b = bosses.get(e.id); if (b) { b.end = 'escaped'; say(`boss ${e.kind} left with ${e.carrying} cores, ${Math.round(100 * b.endHull)}% hull`); } break; }
        case 'coreLost':
          lost++;
          lastLossWave = s.wave.index + 1;
          firstLossWave ??= lastLossWave;
          say(`CORE LOST, ${e.remaining} left`);
          break;
        case 'waveStart':
          plans[e.source] = (plans[e.source] ?? 0) + 1;
          if (job.keepPlans) ran.push(structuredClone(sim.getWavePlan(e.wave)!));
          waveStart = s.time; units = e.units; say(`== wave ${e.wave + 1}: ${e.units} units${e.early ? ' (called early)' : ''}: ${(sim.getWavePlan(e.wave)?.groups ?? []).map((g) => `${g.count}${g.elite ? '*' : ''} ${g.kind}`).join(', ')}${(sim.getWavePlan(e.wave)?.stratagems ?? []).map((u) => ` +${u.kind}`).join('')} [${e.source}]`);
          await planNext();
          break;
        case 'waveClear': {
          const now = reachedNow();
          reached = now - reachedTotal;
          reachedTotal = now;
          say(`-- wave ${e.wave + 1} clear, ${reached} reached the Hearth, ${s.coreCounts.lost} cores lost so far, ${Math.round(s.flux)} flux, ${s.towers.length} towers`);
          close();
          break;
        }
        default:
      }
    }
  }
  planner.dispose();
  if (s.outcome !== 'victory' && s.wave.inProgress) { reached = reachedNow() - reachedTotal; close(); }

  const builtBy: Partial<Record<TowerKind, number>> = {};
  const killsBy: Partial<Record<TowerKind, number>> = {};
  const damageBy: Partial<Record<TowerKind, number>> = {};
  for (const k of Object.keys(s.stats.byTower) as TowerKind[]) {
    const b = s.stats.byTower[k];
    if (!b.built) continue;
    builtBy[k] = b.built;
    killsBy[k] = b.kills;
    damageBy[k] = Math.round(b.damage);
  }
  const enemies: RunRecord['enemies'] = {};
  for (const k of Object.keys(s.stats.byEnemy) as EnemyKind[]) {
    const b = s.stats.byEnemy[k];
    if (b.spawned) enemies[k] = { spawned: b.spawned, reached: b.reachedHearth, escapedWithCore: b.escapedWithCore };
  }
  const sum = sim.summary();
  return {
    mission: m.id, source: m.source, difficulty: job.difficulty, skill: job.skill, seed: job.seed, favour: job.favour?.kind, push: job.push?.kind,
    director: `${heuristic ? 'heuristic' : mode}${llm ? '+llm' : ''}`, plans, llmMisses: llm ? misses : undefined,
    victory: sum.victory, finished: s.outcome !== 'playing', coresKept: sum.coresKept, coresTotal: sum.coresTotal, wavesCleared: sum.wavesCleared, waveCount: m.waveCount, firstLossWave, lastLossWave,
    timeSec: Math.round(sum.timeSec), score: sum.score, banked: Math.round(s.flux), earned: Math.round(s.stats.fluxEarned), spent: Math.round(s.stats.fluxSpent),
    towers: s.towers.length, upgrades: bot.stats.upgrades, sells: bot.stats.sells, earlyCalls: bot.stats.earlyCalls,
    abilities: bot.stats.abilities.orbital_lance + bot.stats.abilities.overclock + bot.stats.abilities.recall_pulse,
    mazeGain: Math.round(bot.stats.mazeGain), kills: sum.kills, spentBy, builtBy, fluxWaves, killsBy, damageBy, enemies, waves: rows,
    bosses: [...bosses.values()].map(({ left: _left, ...b }) => ({ ...b, exitSec: Math.round(10 * b.exitSec) / 10 })),
    ms: Math.round(performance.now() - t0), trace: job.trace ? trace : undefined, ran: job.keepPlans ? ran : undefined,
  };
}
