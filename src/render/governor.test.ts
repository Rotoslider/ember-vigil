import { describe, expect, it } from 'vitest';
import { FrameGovernor, GOVERNOR } from './governor';

/** Runs `seconds` of frames; `cost(scale)` gives interval and GPU time at that scale. Returns every scale seen. */
function run(g: FrameGovernor, seconds: number, cost: (scale: number) => { ms: number; gpu: number }, frozen = false): number[] {
  const seen: number[] = [];
  for (let t = 0; t < seconds;) {
    const c = cost(g.scale);
    seen.push(g.frame(c.ms, c.gpu, frozen));
    t += c.ms / 1000;
  }
  return seen;
}
const gpuBound = (full: number) => (s: number): { ms: number; gpu: number } => { const gpu = full * s * s; return { ms: Math.max(16.7, gpu + 3), gpu }; };
const settled = (): FrameGovernor => { const g = new FrameGovernor(); run(g, GOVERNOR.settle + 0.1, gpuBound(8)); return g; };

describe('frame governor', () => {
  it('leaves the resolution alone while frames arrive in time', () => {
    const g = settled();
    expect(new Set(run(g, 60, gpuBound(10)))).toEqual(new Set([1]));
  });

  it('comes down in small steps, about one a second, until the frame rate holds', () => {
    const g = settled(), seen = run(g, 20, gpuBound(18));
    for (let i = 1; i < seen.length; i++) expect(seen[i - 1] - seen[i]).toBeLessThan(0.045);
    expect(g.scale).toBeLessThan(0.95);
    expect(gpuBound(18)(g.scale).ms).toBeLessThan(GOVERNOR.slowFrame);
    expect(run(settled(), 0.9, gpuBound(18)).every((s) => s === 1)).toBe(true); // a short spike is not a reason
  });

  it('never goes below the floor', () => {
    const g = settled();
    run(g, 120, gpuBound(80));
    expect(g.scale).toBe(GOVERNOR.floor);
  });

  it('gives the resolution back, all of it, when the load is over', () => {
    const g = settled();
    run(g, 20, gpuBound(20));
    const low = g.scale, seen = run(g, 240, gpuBound(8));
    expect(low).toBeLessThan(0.9);
    expect(g.scale).toBe(1);
    for (let i = 1; i < seen.length; i++) expect(seen[i] - seen[i - 1]).toBeLessThan(0.045);
  });

  it('comes back although the driver keeps the GPU time high by lowering the clock', () => {
    const g = settled();
    run(g, 20, gpuBound(26));
    expect(g.scale).toBeLessThan(0.8);
    run(g, 60, () => ({ ms: 16.7, gpu: 13.1 })); // measured on an RTX PRO 6000 in adaptive power mode, at 72% and at 100%
    expect(g.scale).toBe(1);
  });

  it('settles on the edge at any load, and does not try a larger picture often', () => {
    for (let full = 14; full < 30; full += 0.5) {
      const g = settled();
      run(g, 120, gpuBound(full));
      const seen = run(g, 300, gpuBound(full));
      let changes = 0;
      for (let i = 1; i < seen.length; i++) if (seen[i] !== seen[i - 1]) changes++;
      expect(changes, `${full} ms at full size`).toBeLessThanOrEqual(12);
      if (gpuBound(full)(GOVERNOR.floor).ms > GOVERNOR.slowFrame) continue; // more than the smallest picture can save
      expect(seen.filter((s) => gpuBound(full)(s).ms > GOVERNOR.slowFrame).length / seen.length, `${full} ms at full size`).toBeLessThan(0.05);
    }
  });

  it('does not pump: a load on the edge settles', () => {
    const g = settled();
    run(g, 60, gpuBound(15));
    const seen = run(g, 120, gpuBound(15));
    let changes = 0;
    for (let i = 1; i < seen.length; i++) if (seen[i] !== seen[i - 1]) changes++;
    expect(changes).toBeLessThanOrEqual(4);
  });

  it('does nothing about a slow processor', () => {
    const g = settled();
    expect(new Set(run(g, 60, () => ({ ms: 30, gpu: 6 })))).toEqual(new Set([1]));
  });

  it('without a GPU timer: helps when it can, undoes itself when it cannot', () => {
    const helped = settled();
    run(helped, 20, (s) => ({ ...gpuBound(18)(s), gpu: -1 }));
    expect(helped.scale).toBeLessThan(0.96);
    const fixed = settled(); // a 30 Hz display, or a slow processor
    const seen = run(fixed, 50, () => ({ ms: 33.3, gpu: -1 }));
    expect(Math.min(...seen)).toBeGreaterThan(0.8);
    expect(fixed.scale).toBe(1);
  });

  it('gives the resolution back when a smaller picture buys no frames, and tries again later and later', () => {
    const g = settled(); // the driver lowers the clock with the load: always about 45 frames a second
    const seen = run(g, 300, (s) => ({ ms: 22 + s, gpu: 14 }));
    const lowered = seen.filter((s) => s < 1).length / seen.length;
    expect(Math.min(...seen)).toBeGreaterThan(0.8);
    expect(lowered).toBeLessThan(0.15);
    for (let i = 1; i < seen.length; i++) expect(Math.abs(seen[i] - seen[i - 1])).toBeLessThan(0.045);
  });

  it('holds still while paused, after a start and across a hidden tab', () => {
    const g = settled();
    expect(new Set(run(g, 30, gpuBound(30), true))).toEqual(new Set([1]));
    g.settle();
    expect(new Set(run(g, GOVERNOR.settle - 0.2, gpuBound(30)))).toEqual(new Set([1]));
    const h = settled();
    for (let i = 0; i < 50; i++) h.frame(1000, 5);
    expect(h.scale).toBe(1);
  });

  it('keeps a lowered scale through a pause', () => {
    const g = settled();
    run(g, 10, gpuBound(20));
    const at = g.scale;
    expect(new Set(run(g, 20, gpuBound(5), true))).toEqual(new Set([at]));
  });
});
