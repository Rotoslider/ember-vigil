import { describe, expect, it } from 'vitest';
import { SKY_LOOKS, cloneLook, lerpLook, makeAtmoFrame, resolveAtmosphere, type AtmoFrame, type SkyLook } from './atmosphere';

const resolve = (look: SkyLook, timeOfDay: number): AtmoFrame =>
  resolveAtmosphere({ look, timeOfDay, sunAzimuthDeg: 120, fogDensity: 0.004, fogColor: [0.3, 0.35, 0.4], exposure: 1 }, makeAtmoFrame());

const flat = (o: object): number[] => Object.values(o).flatMap((v) => (Array.isArray(v) ? v : [v])) as number[];

describe('atmosphere', () => {
  it('resolves every preset to finite values with the key light above the horizon at any hour', () => {
    for (const look of Object.values(SKY_LOOKS)) {
      for (let h = 0; h < 24; h += 0.5) {
        const f = resolve(look, h);
        expect(flat(f).every(Number.isFinite)).toBe(true);
        expect(f.keyDir[1]).toBeGreaterThan(0.2);
        expect(f.keyIntensity).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('fades the key light out before handing over between sun and moon', () => {
    let prev = resolve(SKY_LOOKS.clear, 12);
    for (let h = 12; h < 24; h += 0.01) {
      const f = resolve(SKY_LOOKS.clear, h);
      if (f.keyIsMoon !== prev.keyIsMoon) expect(Math.max(f.keyIntensity, prev.keyIntensity)).toBeLessThan(0.3);
      prev = f;
    }
  });

  it('blends looks linearly and hits both ends', () => {
    const out = cloneLook(SKY_LOOKS.clear);
    lerpLook(out, SKY_LOOKS.clear, SKY_LOOKS.storm, 1);
    const want = [...flat(SKY_LOOKS.storm.n), ...flat(SKY_LOOKS.storm.c)];
    [...flat(out.n), ...flat(out.c)].forEach((v, i) => expect(v).toBeCloseTo(want[i], 9));
    lerpLook(out, SKY_LOOKS.clear, SKY_LOOKS.storm, 0.5);
    expect(out.n.shafts).toBeCloseTo((SKY_LOOKS.clear.n.shafts + SKY_LOOKS.storm.n.shafts) / 2);
  });
});
