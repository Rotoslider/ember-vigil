/** The report per seed: what is counted, and which run stands first. */
import { describe, expect, it } from 'vitest';
import { play } from './play';
import type { RunRecord } from './play';
import { coresLost, seedTable, winRateTable, worstFirst } from './report';

const run = (over: Partial<RunRecord>): RunRecord => ({
  mission: 'm1', difficulty: 'veteran', skill: 'competent', seed: 1, victory: true, finished: true, coresKept: 8, coresTotal: 8, wavesCleared: 16, waveCount: 16,
  firstLossWave: null, lastLossWave: null, ...over,
} as RunRecord);

describe('the report per seed', () => {
  const wall = run({ seed: 4, victory: false, coresKept: 0, wavesCleared: 4, firstLossWave: 3, lastLossWave: 5 });
  const late = run({ seed: 2, victory: false, coresKept: 0, wavesCleared: 13, firstLossWave: 9, lastLossWave: 14 });
  const scraped = run({ seed: 7, coresKept: 1, firstLossWave: 6, lastLossWave: 16 });
  const nicked = run({ seed: 3, coresKept: 7, firstLossWave: 2, lastLossWave: 2 });
  const clean = run({ seed: 5 });

  it('puts the worst run first whether it was won or lost', () => {
    const sorted = [clean, nicked, late, scraped, wall].sort(worstFirst);
    expect(sorted.map((r) => r.seed)).toEqual([4, 2, 7, 3, 5]);
    expect(coresLost(scraped)).toBe(7);
  });

  it('writes one row a run with the wave of the first loss and the cores lost', () => {
    const lines = seedTable([clean, wall, scraped]).split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[2]).toBe('| veteran | competent | 4 | lost | 3 | 8 of 8 | fell on wave 5 of 16 |');
    expect(lines[3]).toBe('| veteran | competent | 7 | won | 6 | 7 of 8 | held all 16 |');
    expect(lines[4]).toBe('| veteran | competent | 5 | won | - | 0 of 8 | held all 16 |');
  });

  it('keeps the pairings in the order of the targets', () => {
    const table = seedTable([run({ difficulty: 'nightmare', skill: 'expert' }), run({ difficulty: 'recruit', skill: 'novice' }), wall]);
    expect(table.split('\n').slice(2).map((l) => l.split(' | ')[0])).toEqual(['| recruit', '| veteran', '| nightmare']);
  });

  it('counts wins by mission and pairing, and over all of them', () => {
    const table = winRateTable([clean, wall, late, scraped, run({ mission: 'm2', seed: 1 })]).split('\n');
    expect(table[0]).toBe('| mission | Veteran, competent |');
    expect(table.slice(2)).toEqual(['| m1 | 2/4 (50%) |', '| m2 | 1/1 (100%) |', '| all | 3/5 (60%) |']);
  });
});

describe('what a run records about its losses', () => {
  it('names the waves of the first and the last core lost', async () => {
    const r = await play({ mission: 'c1m1', difficulty: 'nightmare', skill: 'novice', seed: 2 });
    const withLoss = r.waves.filter((w) => w.lost > 0);
    expect(coresLost(r)).toBeGreaterThan(0);
    expect(r.firstLossWave).toBe(withLoss[0].wave + 1);
    expect(r.lastLossWave).toBe(withLoss[withLoss.length - 1].wave + 1);
    expect(withLoss.reduce((n, w) => n + w.lost, 0)).toBe(coresLost(r));
    if (!r.victory) expect(r.lastLossWave).toBe(r.wavesCleared + 1);
  }, 120_000);
});
