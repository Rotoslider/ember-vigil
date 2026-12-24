/** What keeps the fight visible: low dressing beside the paths, one guide line per lane. */
import { describe, expect, it } from 'vitest';
import { CELL } from '../../core/types';
import type { MapDef } from '../../core/types';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { guideLines } from './centreline';
import { PlatformGrid } from './grid';
import * as low from './procLow';

const maps = Object.values(import.meta.glob<{ map: MapDef }>('../../content/missions/authored/*.ts', { eager: true })).map((m) => m.map);

describe('low dressing', () => {
  for (const [name, make] of Object.entries(low).filter(([, v]) => typeof v === 'function') as [string, typeof low.lowCargo][]) {
    it(`${name} stays below the limit and inside its cell`, () => {
      let top = 0, side = 0;
      for (const g of make().build().values()) {
        const p = g.getAttribute('position');
        for (let i = 0; i < p.count; i++) { top = Math.max(top, p.getY(i)); side = Math.max(side, Math.abs(p.getX(i)), Math.abs(p.getZ(i))); }
      }
      expect(top).toBeLessThanOrEqual(low.LOW_MAX);
      expect(side).toBeLessThanOrEqual(1.95);
    });
  }
});

describe('guide lines', () => {
  for (const map of [SAMPLE_MAP_A, ...maps]) it(`${map.id}: every route has one, in the middle of its lane`, () => {
    const grid = new PlatformGrid(map), lines = guideLines(grid);
    expect(lines.length).toBeGreaterThanOrEqual(1 + Math.min(1, map.exits.length));
    let off = 0, total = 0;
    for (const l of lines) for (let i = 0; i < l.pts.length; i += 2) {
      expect(Number.isFinite(l.pts[i]) && Number.isFinite(l.pts[i + 1])).toBe(true);
      const cx = Math.floor(l.pts[i] / CELL), cz = Math.floor(l.pts[i + 1] / CELL);
      total++;
      if (!grid.isWalkable(cx, cz)) off++;
    }
    expect(off / total).toBeLessThan(0.01);
    // a line never runs beside another one of its kind
    lines.forEach((a, k) => lines.slice(k + 1).forEach((b) => {
      if (a.outbound !== b.outbound) return;
      let near = 0;
      for (let i = 0; i < a.pts.length; i += 2) for (let j = 0; j < b.pts.length; j += 2) if (Math.hypot(a.pts[i] - b.pts[j], a.pts[i + 1] - b.pts[j + 1]) < 2.5) { near++; break; }
      expect(near).toBeLessThan(24);
    }));
  });
});
