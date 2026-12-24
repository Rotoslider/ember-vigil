import { describe, expect, it } from 'vitest';
import { Budget, Cooldowns, impactScale } from './budget';
import { refusalText } from './marks';
import { smoothRoute } from './routes';

describe('feedback budgets', () => {
  it('never exceeds rate × time + burst', () => {
    const b = new Budget(10, 5);
    let n = 0;
    for (let i = 0; i < 600; i++) { b.update(1 / 60); for (let k = 0; k < 20; k++) if (b.take()) n++; }
    expect(n).toBeGreaterThan(95);
    expect(n).toBeLessThanOrEqual(105);
  });
  it('spaces repeats per key', () => {
    const c = new Cooldowns();
    expect(c.take(1, 0.5)).toBe(true);
    expect(c.take(1, 0.5)).toBe(false);
    expect(c.take(2, 0.5)).toBe(true);
    c.update(0.6);
    expect(c.take(1, 0.5)).toBe(true);
  });
  it('scales impacts gently', () => {
    expect(impactScale(0)).toBeCloseTo(0.55);
    expect(impactScale(1000)).toBeGreaterThan(impactScale(10));
    expect(impactScale(1e9)).toBeLessThanOrEqual(1.9);
  });
});

describe('route smoothing', () => {
  const cells = [{ x: 2, z: 2 }, { x: 6, z: 2 }, { x: 10, z: 2 }, { x: 10, z: 6 }, { x: 10, z: 10 }];
  it('is evenly sampled, keeps the ends and rounds corners inside the cells', () => {
    const p = smoothRoute(cells);
    expect([p[0], p[1]]).toEqual([2, 2]);
    expect(p[p.length - 2]).toBeCloseTo(10);
    expect(p[p.length - 1]).toBeCloseTo(10);
    for (let i = 2; i < p.length - 2; i += 2) {
      expect(Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])).toBeLessThan(0.51);
      expect(Math.min(Math.abs(p[i + 1] - 2), Math.abs(p[i] - 10))).toBeLessThan(1);
    }
  });
  it('survives degenerate routes', () => {
    expect(smoothRoute([])).toEqual([]);
    expect(smoothRoute([{ x: 1, z: 1 }])).toEqual([1, 1]);
  });
  it('has a readable text for refusals', () => {
    expect(refusalText('would block the path')).toBe('WOULD SEAL THE ROUTE');
    expect(refusalText('something new')).toBe('SOMETHING NEW');
  });
});
