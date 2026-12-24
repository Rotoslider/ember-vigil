import { describe, expect, it } from 'vitest';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { generateMap } from '../../mapgen';
import { cellAt } from '../../core/types';
import { mkSim } from '../testkit';
import { createSim } from '../sim';
import type { Sim } from '../sim';
import { BOT_SKILLS, createBot } from './index';
import type { Bot, BotSkill } from './index';
import { PathSketch, planMaze } from './routes';

function playOut(skill: BotSkill, seed = 3, waveCount = 8): { sim: Sim; bot: Bot; hash: number } {
  const sim = mkSim({ waveCount, seed, interWaveTime: 20 });
  const bot = createBot(sim, { skill, seed });
  for (let i = 0; i < 40 * 60 * 30 && sim.state.outcome === 'playing'; i++) {
    bot.act();
    sim.step();
    sim.drainEvents();
  }
  return { sim, bot, hash: sim.hash() };
}

describe('bot', () => {
  for (const skill of BOT_SKILLS) {
    it(`${skill} plays the sample map to an outcome, deterministically`, () => {
      const a = playOut(skill);
      const b = playOut(skill);
      expect(a.sim.state.outcome).not.toBe('playing');
      expect(a.sim.state.towers.length).toBeGreaterThan(4);
      expect(a.sim.state.stats.fluxSpent).toBeGreaterThan(0);
      expect(b.hash).toBe(a.hash);
      expect(b.bot.stats).toEqual(a.bot.stats);
    }, 60_000);
  }

  it('different seeds play different games', () => {
    expect(playOut('competent', 4).hash).not.toBe(playOut('competent', 5).hash);
  }, 60_000);

  it('uses only what the mission allows and respects the tower limit', () => {
    const sim = mkSim({ waveCount: 5, allowedTowers: ['sentry', 'scorch'], allowedAbilities: [], mutators: ['skeleton_crew'], startFlux: 3000 });
    const bot = createBot(sim, { skill: 'expert', seed: 1 });
    let most = 0;
    for (let i = 0; i < 20 * 60 * 30 && sim.state.outcome === 'playing'; i++) {
      bot.act();
      sim.step();
      sim.drainEvents();
      most = Math.max(most, sim.state.towers.length);
    }
    expect(sim.state.outcome).not.toBe('playing');
    expect(sim.state.towers.every((t) => t.kind === 'sentry' || t.kind === 'scorch')).toBe(true);
    expect(most).toBeLessThanOrEqual(12);
    expect(bot.stats.upgrades).toBeGreaterThan(0);
  }, 60_000);

  it('survives fog of war (no preview) and a map without towers to buy', () => {
    const fog = mkSim({ waveCount: 3, mutators: ['fog_of_war'] });
    const none = createSim({ ...mkSim().options, waveCount: 2, allowedTowers: [] });
    for (const sim of [fog, none]) {
      const bot = createBot(sim, { skill: 'competent', seed: 2 });
      for (let i = 0; i < 6 * 60 * 30 && sim.state.outcome === 'playing'; i++) { bot.act(); sim.step(); sim.drainEvents(); }
    }
    expect(fog.state.towers.length).toBeGreaterThan(2);
    expect(none.state.towers.length).toBe(0);
  }, 60_000);
});

describe('path sketch', () => {
  it('agrees with the sim about route lengths', () => {
    const sim = mkSim();
    const sketch = new PathSketch(SAMPLE_MAP_A);
    const none = new Uint8Array(SAMPLE_MAP_A.width * SAMPLE_MAP_A.height);
    expect(sketch.length(none)).toBeLessThan(Infinity);
    const routes = sketch.routes(none);
    const steps = SAMPLE_MAP_A.entrances.reduce((n, e) => n + sim.pathPreview(e.id).length, 0) + sim.exitPreview().length * SAMPLE_MAP_A.entrances.length;
    const ground = [...routes.lane].filter((l) => !routes.lanes[l].air).length;
    expect(ground).toBe(steps);
  });

  it('plans mazes the sim accepts and that really lengthen the walk', () => {
    let planned = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const map = generateMap({ seed, biome: 'dunes', size: 'medium', archetype: 'open_field' });
      const plan = planMaze(map, new PathSketch(map), new Uint8Array(map.width * map.height), 14);
      if (!plan) continue;
      planned++;
      const sim = createSim({ ...mkSim().options, map, startFlux: 1e6, interWaveTime: 1e6 });
      const walk = (): number => map.entrances.reduce((n, e) => n + sim.pathPreview(e.id).length, 0);
      const before = walk();
      for (const c of plan.cells) {
        const x = c % map.width;
        const z = Math.floor(c / map.width);
        expect(cellAt(map, x, z)).toBe('o');
        expect(sim.build('sentry', x, z), `${map.name} ${x},${z}: ${sim.canBuild('sentry', x, z).reason}`).not.toBeNull();
      }
      expect(walk()).toBeGreaterThan(before);
    }
    expect(planned).toBeGreaterThan(0);
  });
});
