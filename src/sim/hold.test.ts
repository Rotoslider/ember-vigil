/** Holding the next wave back: the countdown stands, the world runs, and waiting earns nothing. */
import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../core/types';
import { mkSim } from './testkit';

const run = (sim: ReturnType<typeof mkSim>, seconds: number): void => { for (let i = 0; i < Math.round(seconds / SIM_DT); i++) sim.step(); };

describe('the next wave held back', () => {
  it('stops the countdown and the bonus for calling early, not the clock, and pays no interest meanwhile', () => {
    const sim = mkSim({ interWaveTime: 6, startFlux: 1000 });
    run(sim, 1);
    sim.drainEvents();
    const { countdown, earlyBonus } = sim.state.wave;
    const flux = sim.state.flux;
    const t0 = sim.state.time;
    sim.holdNextWave(true);
    run(sim, 40);
    expect(sim.state.wave).toMatchObject({ inProgress: false, held: true, countdown, earlyBonus, canCallEarly: true });
    expect(sim.state.time - t0).toBeCloseTo(40, 1); // towers, effects and cores are on this clock: it runs
    expect(sim.state.flux).toBe(flux);
    expect(sim.drainEvents().filter((e) => e.type === 'waveStart' || (e.type === 'interest' && e.amount > 0))).toEqual([]);
    // Let go: the countdown goes on from where it stood, and the wave comes.
    sim.holdNextWave(false);
    run(sim, countdown - 0.5);
    expect(sim.state.wave.inProgress).toBe(false);
    run(sim, 1);
    expect(sim.state.wave).toMatchObject({ inProgress: true, index: 0 });
  });

  it('ends when the wave is called in, and means nothing while a wave runs', () => {
    const sim = mkSim({ interWaveTime: 6 });
    sim.holdNextWave(true);
    run(sim, 2);
    expect(sim.callNextWave()).toBe(true);
    run(sim, 0.1);
    expect(sim.state.wave).toMatchObject({ inProgress: true, held: false });
    sim.holdNextWave(true);
    expect(sim.state.wave.held).toBe(false);
  });
});
