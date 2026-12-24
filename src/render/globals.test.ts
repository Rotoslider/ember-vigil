import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { drawRank, opaqueOrder, type OpaqueItem } from './drawOrder';
import { binPointLights, LIGHT_TILES_X, LIGHT_TILES_Y, lightsOfTile, MAX_POINT_LIGHTS, pointLightData, pointLightTiles } from './globals';
import { finePixels, QUALITY_TIERS } from './quality';

const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 2400);
const p = cam.projectionMatrix.elements;
const put = (i: number, x: number, y: number, z: number, r: number): void => { pointLightData.set([x, y, z, r, 1, 1, 1, 2], i * 8); };
const bin = (n: number): void => binPointLights(n, p[0], p[5], cam.near);

describe('point light tiles', () => {
  beforeEach(() => pointLightData.fill(0));

  it('finds every light that reaches a point, for points all over the view', () => {
    let s = 1;
    const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < MAX_POINT_LIGHTS; i++) put(i, (rnd() - 0.5) * 140, (rnd() - 0.5) * 80, -rnd() * 150 + 5, 4 + rnd() * 30);
    bin(MAX_POINT_LIGHTS);
    let reached = 0, listed = 0;
    for (let k = 0; k < 4000; k++) {
      const nx = rnd() * 2 - 1, ny = rnd() * 2 - 1, d = 1 + rnd() * 160, x = (nx * d) / p[0], y = (ny * d) / p[5];
      const tile = lightsOfTile(Math.floor((nx * 0.5 + 0.5) * LIGHT_TILES_X), Math.floor((ny * 0.5 + 0.5) * LIGHT_TILES_Y));
      listed += tile.length;
      for (let i = 0; i < MAX_POINT_LIGHTS; i++) {
        const o = i * 8;
        if (Math.hypot(pointLightData[o] - x, pointLightData[o + 1] - y, pointLightData[o + 2] + d) >= pointLightData[o + 3]) continue;
        reached++;
        expect(tile).toContain(i);
      }
    }
    expect(reached).toBeGreaterThan(500);
    expect(listed / 4000).toBeLessThan(MAX_POINT_LIGHTS / 2);
  });

  it('keeps a small lamp to a few tiles, one around the lens everywhere, one behind the camera nowhere', () => {
    put(0, 0, 0, -100, 5);
    put(1, 0, 0, -2, 10);
    put(2, 0, 0, 50, 10);
    bin(3);
    const lists = Array.from({ length: LIGHT_TILES_X * LIGHT_TILES_Y }, (_, i) => lightsOfTile(i % LIGHT_TILES_X, Math.floor(i / LIGHT_TILES_X)));
    expect(lists.filter((l) => l.includes(0)).length).toBeLessThan(40);
    expect(lists.every((l) => l.includes(1))).toBe(true);
    expect(lists.some((l) => l.includes(2))).toBe(false);
    bin(0);
    expect(lightsOfTile(20, 11)).toEqual([]);
  });

  it('is one texture for every material: three clones the uniforms of its shaders', () => {
    const u = THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms) as Record<string, THREE.IUniform>;
    expect(u.evTiles.value).toBe(pointLightTiles);
  });
});

describe('draw order', () => {
  const under = (...names: string[]): THREE.Mesh => {
    const mesh = new THREE.Mesh();
    let top: THREE.Object3D = mesh;
    for (const n of names) { const g = new THREE.Group(); g.name = n; g.add(top); top = g; }
    return mesh;
  };
  const item = (object: THREE.Object3D, material: number, z = 1, renderOrder = 0): OpaqueItem => ({ groupOrder: 0, renderOrder, object, material: { id: material } as THREE.Material, z, id: object.id });

  it('draws units, then the platform, then plants and props, then the ground, and obeys renderOrder first', () => {
    const unit = under('enemies', 'missionView'), deck = under('kit', 'platform:c1', 'world:c1');
    const plant = under('terrain_cover', 'terrain_verdant', 'world:c1'), ground = under('terrain_surface', 'terrain_verdant', 'world:c1');
    expect([unit, deck, plant, ground].map(drawRank)).toEqual([0, 1, 2, 3]);
    const sorted = [item(ground, 1), item(plant, 2), item(unit, 9, 5), item(deck, 3), item(unit, 9, 2), item(unit, 1, 1, 50)].sort(opaqueOrder);
    expect(sorted.map((i) => i.object)).toEqual([unit, unit, deck, plant, ground, unit]);
    expect(sorted[0].z).toBe(2);
  });
});

describe('fine pixels', () => {
  it('only ever takes samples away, and only the dithered ones', () => {
    for (const t of Object.values(QUALITY_TIERS)) {
      const f = finePixels(t);
      expect({ ...f, shadowPcfTaps: t.shadowPcfTaps }).toEqual(t);
      expect(f.shadowPcfTaps).toBeLessThanOrEqual(t.shadowPcfTaps);
    }
  });
});
