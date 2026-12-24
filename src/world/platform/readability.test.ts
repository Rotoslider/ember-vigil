/** What keeps the fight visible: low dressing beside the paths, one guide line per lane. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CELL } from '../../core/types';
import type { MapDef } from '../../core/types';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { assemblePlatform } from './assemble';
import { guideLines } from './centreline';
import { PlatformGrid } from './grid';
import { BLOCK_PIECES, LOW_PIECES, type Kit, type KitPiece } from './kit';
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

describe('what stands beside a path', () => {
  /** A kit of nothing but tagged boxes: only the tall pieces, or only the low ones. */
  const kitOf = (names: readonly string[]): Kit => {
    const pieces = new Map<string, KitPiece>();
    for (const name of names) {
      const geometry = new THREE.BoxGeometry(0.5, 0.5, 0.5), material = new THREE.MeshBasicMaterial();
      pieces.set(name, { name, parts: [{ geometry, material, castShadow: false }], fromGlb: false, bounds: new THREE.Box3(), triangles: 12 });
    }
    return { pieces, padTop: 0.25, lampOffset: new THREE.Vector3(0, 4, 1), glbPieces: [], dispose: () => undefined };
  };
  const cellsOf = (map: MapDef, names: readonly string[]): string[] => {
    const grid = new PlatformGrid(map), out = new Set<string>(), m = new THREE.Matrix4();
    const layout = assemblePlatform(grid, kitOf(names), new THREE.MeshBasicMaterial(), { seed: 7, pillarDepth: 10, portalCells: new Set() });
    for (const o of layout.group.children as THREE.Mesh[]) {
      if (o.name === 'deck_slab') continue;
      const im = o as THREE.InstancedMesh, p = o.geometry.getAttribute('position');
      if (im.isInstancedMesh) for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); out.add(`${m.elements[12]},${m.elements[14]}`); }
      else for (let i = 0; i < p.count; i += 24) { // merged boxes of 24 vertices
        let x = 0, z = 0;
        for (let k = 0; k < 24; k++) { x += p.getX(i + k) / 24; z += p.getZ(i + k) / 24; }
        out.add(`${Math.round(x * 100) / 100},${Math.round(z * 100) / 100}`);
      }
    }
    layout.dispose();
    return [...out];
  };
  for (const map of [SAMPLE_MAP_A, ...maps]) it(`${map.id}: no tall block or lamp post next to a walkable cell`, () => {
    const grid = new PlatformGrid(map);
    const nearPath = (k: string): boolean => {
      const [x, z] = k.split(',').map(Number), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (grid.isWalkable(cx + dx, cz + dz)) return true;
      return false;
    };
    const tall = cellsOf(map, BLOCK_PIECES), lows = cellsOf(map, LOW_PIECES);
    expect(tall.filter(nearPath)).toEqual([]);
    expect(lows.every(nearPath)).toBe(true);
    expect(tall.length + lows.length).toBe(map.cells.join('').split('#').length - 1);
    // a post stands on the rim: no walkable cell within a metre of its foot
    for (const k of cellsOf(map, ['light_post'])) {
      const [x, z] = k.split(',').map(Number);
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) expect(grid.isWalkable(Math.floor((x + dx) / CELL), Math.floor((z + dz) / CELL))).toBe(false);
    }
    expect(cellsOf(map, BLOCK_PIECES)).toEqual(tall); // same seed, same platform
  });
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
    // one line per lane: nothing is drawn over another line, whichever way it runs
    lines.forEach((a, k) => lines.slice(k + 1).forEach((b) => {
      for (let i = 0; i < a.pts.length; i += 2) for (let j = 0; j < b.pts.length; j += 2) if (Math.hypot(a.pts[i] - b.pts[j], a.pts[i + 1] - b.pts[j + 1]) < 1.1) throw new Error(`overlap at ${a.pts[i]}, ${a.pts[i + 1]}`);
    }));
    // every lane of a route is marked: some line passes within the lane's width of each path cell on it
    const far = [...grid.route.keys()].filter((i) => grid.route[i] && grid.isPath(i % grid.width, Math.floor(i / grid.width)) && !lines.some((l) => {
      const x = ((i % grid.width) + 0.5) * CELL, z = (Math.floor(i / grid.width) + 0.5) * CELL;
      for (let k = 0; k < l.pts.length; k += 2) if (Math.hypot(l.pts[k] - x, l.pts[k + 1] - z) < CELL * 1.6) return true;
      return false;
    }));
    expect(far.length / grid.route.filter((r) => r).length).toBeLessThan(0.12);
    // lines may cross in a yard, but never run beside each other down a lane
    lines.forEach((a, k) => lines.slice(k + 1).forEach((b) => {
      if (a.outbound !== b.outbound) return;
      let near = 0;
      for (let i = 0; i < a.pts.length; i += 2) for (let j = 0; j < b.pts.length; j += 2) if (Math.hypot(a.pts[i] - b.pts[j], a.pts[i + 1] - b.pts[j + 1]) < 2.5) { near++; break; }
      expect(near).toBeLessThan(40);
    }));
  });
});
