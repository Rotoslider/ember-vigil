import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript without types
import { frameTo, insetBox } from './picture.mjs';

const cropOf = (f: string): number[] => /crop=(\d+):(\d+):(\d+):(\d+)/.exec(f)!.slice(1).map(Number);

describe('cut-outs keep their proportions', () => {
  it('shrinks the box of an inset to the shape of its cut-out', () => {
    for (const box of [[0.05, 0.6, 0.9, 0.3], [0.3, 0.05, 0.4, 0.4]]) for (const crop of [{ x: 0.8, y: 0.3, w: 0.2, h: 0.5 }, { x: 0.5, y: 0.9, w: 0.6, h: 0.1 }]) {
      const [x, y, w, h] = insetBox({ box, crop }, [2560, 1440], [1080, 1920], 0) as [number, number, number, number];
      expect(Math.abs(w - (h * crop.w * 2560) / (crop.h * 1440))).toBeLessThan(2 + (2 * crop.w * 2560) / (crop.h * 1440));
      expect(x).toBeGreaterThanOrEqual(box[0]! * 1080 - 2);
      expect(x + w).toBeLessThanOrEqual((box[0]! + box[2]!) * 1080 + 3);
      expect(y + h).toBeLessThanOrEqual((box[1]! + box[3]!) * 1920 + 3);
    }
  });
  it('grows a cut-out to the shape of the picture and never stretches it', () => {
    const [w, h] = cropOf(frameTo({ x: 0.1, y: 0.15, w: 0.2, h: 0.5 }, undefined, [2560, 1440], [2560, 1440], 0)) as [number, number];
    expect(h).toBe(720);
    expect(w / h).toBeCloseTo(16 / 9, 2);
  });
  it('refuses what cannot be shown without stretching', () => {
    expect(() => frameTo({ w: 0.9, h: 0.9 }, undefined, [2560, 1440], [1080, 1920], 0)).toThrow(/inset/);
    expect(() => frameTo([{ t: 0, w: 0.2 }, { t: 1 }], undefined, [2560, 1440], [1080, 1920], 0)).toThrow(/zoom/);
  });
});
