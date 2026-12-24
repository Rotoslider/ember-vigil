import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { CELL, LEVEL_H } from '../../core/types';
import { PAD_HEIGHT, PlatformGrid, ROUTE_IN, ROUTE_OUT, SIDE_DX, SIDE_DZ } from './grid';

const g = new PlatformGrid(SAMPLE_MAP_A);

describe('PlatformGrid', () => {
  it('ramps rise from their own level to the uphill neighbour at the shared edge', () => {
    let ramps = 0;
    for (let i = 0; i < g.count; i++) {
      const s = g.rampSide[i];
      if (s < 0) continue;
      ramps++;
      const cx = i % g.width, cz = Math.floor(i / g.width);
      const x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL, e = CELL / 2 - 1e-6;
      const base = g.level[i] * LEVEL_H;
      expect(g.heightAt(x + SIDE_DX[s] * e, z + SIDE_DZ[s] * e)).toBeCloseTo(base + LEVEL_H, 4);
      expect(g.heightAt(x - SIDE_DX[s] * e, z - SIDE_DZ[s] * e)).toBeCloseTo(base, 4);
      expect(g.cellToWorld(cx, cz).y).toBeCloseTo(base + LEVEL_H / 2, 6);
      expect(g.level[i + SIDE_DX[s] + SIDE_DZ[s] * g.width]).toBe(g.level[i] + 1);
    }
    expect(ramps).toBeGreaterThanOrEqual(2);
  });

  it('build pads are raised', () => {
    const i = g.chars.indexOf('B');
    const cx = i % g.width, cz = Math.floor(i / g.width);
    expect(g.cellToWorld(cx, cz).y).toBeCloseTo(g.level[i] * LEVEL_H + PAD_HEIGHT, 6);
  });

  it('picks every cell from above, exactly on the surface', () => {
    const dir = new THREE.Vector3(0.12, -1, -0.09).normalize();
    for (let i = 0; i < g.count; i++) {
      if (!g.solid[i]) continue;
      const cx = i % g.width, cz = Math.floor(i / g.width);
      const target = g.cellToWorld(cx, cz);
      const hit = g.pickCell(new THREE.Ray(target.clone().addScaledVector(dir, -80), dir));
      expect(hit).toMatchObject({ cx, cz });
      expect(hit!.point.distanceTo(target)).toBeLessThan(1e-4);
    }
  });

  it('agrees with a brute-force ray march at gameplay angles', () => {
    const cam = new THREE.Vector3(50, 70, 110);
    for (let k = 0; k < 400; k++) {
      const aim = new THREE.Vector3(((k * 37) % 104) + 0.13, 0, ((k * 53) % 72) + 0.17);
      const ray = new THREE.Ray(cam, aim.sub(cam).normalize());
      let marched: { cx: number; cz: number } | null = null;
      for (let t = 0; t < 220 && !marched; t += 0.01) {
        const x = cam.x + ray.direction.x * t, y = cam.y + ray.direction.y * t, z = cam.z + ray.direction.z * t;
        const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
        if (g.isSolid(cx, cz) && y <= g.surfaceY(cx, cz, x, z)) {
          // below the lowest deck's rim: passed under/outside the platform
          if (g.surfaceY(cx, cz, x, z) - y > 0.8 && y < -0.8) break;
          marched = { cx, cz };
        }
      }
      const hit = g.pickCell(ray);
      expect(hit ? { cx: hit.cx, cz: hit.cz } : null, `ray ${k}`).toEqual(marched);
    }
  });

  it('misses outside the platform', () => {
    expect(g.pickCell(new THREE.Ray(new THREE.Vector3(2, 50, 2), new THREE.Vector3(0, -1, 0)))).toBeNull();
    expect(g.pickCell(new THREE.Ray(new THREE.Vector3(50, 50, 50), new THREE.Vector3(0, 1, 0)))).toBeNull();
  });

  it('routes run from every entrance to the Hearth and on to the exit', () => {
    for (const e of SAMPLE_MAP_A.entrances) expect(g.route[g.index(e.x, e.z)]).toBe(ROUTE_IN);
    for (const x of SAMPLE_MAP_A.exits) expect(g.route[g.index(x.x, x.z)]).toBe(ROUTE_OUT);
  });
});
