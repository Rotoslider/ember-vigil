import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { WorldBuildContext } from '../../core/engine';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { buildPlatform } from './platform';

/** Headless context; `glb` simulates every art file being present. */
function fakeCtx(glb: boolean): WorldBuildContext {
  const mats = new Map<string, THREE.Material>();
  const get = (n: string): THREE.Material => {
    let m = mats.get(n);
    if (!m) { m = new THREE.MeshStandardMaterial({ name: n }); mats.set(n, m); }
    return m;
  };
  const load = async (name: string): Promise<THREE.Object3D> => {
    const o = new THREE.Group();
    const size = name === 'kit_pad_build' ? 0.3 : 0.1;
    const body = new THREE.Mesh(new THREE.BoxGeometry(4, size, 4).translate(0, size / 2, 0), get('metal_dark'));
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1, 0.01, 1), get('light_strip'));
    o.add(body, strip);
    if (name === 'hearth') for (let i = 0; i < 12; i++) {
      const e = new THREE.Object3D();
      e.name = `core_slot_${i}`;
      e.position.set(i * 0.1, 1, 0);
      o.add(e);
    }
    return o;
  };
  return {
    engine: { cameraRig: { target: new THREE.Vector3(40, 0, 40) } },
    assets: { load, preload: async () => {}, has: () => glb },
    materials: { get, variant: get, apply: () => {}, uniforms: { time: { value: 0 }, powerLevel: { value: 1 } }, update: () => {} },
    quality: 'high',
  } as unknown as WorldBuildContext;
}

describe.each([['procedural', false], ['GLB', true]] as const)('buildPlatform with the %s kit', (_n, glb) => {
  it('builds, anchors, powers down, seats towers and disposes', async () => {
    const ctx = fakeCtx(glb);
    const p = await buildPlatform(SAMPLE_MAP_A, ctx);
    expect(p.stats.glbPieces.length > 0).toBe(glb);
    expect(p.stats.hearthFromGlb).toBe(glb);
    expect(p.stats.drawCalls).toBeLessThan(90);
    expect(p.anchors.coreSlots.length).toBeGreaterThanOrEqual(SAMPLE_MAP_A.coreCount);
    expect(Object.keys(p.anchors.entrances)).toEqual(['A', 'B']);
    expect(Object.keys(p.anchors.exits)).toEqual(['X']);
    expect(p.footprint.cells.reduce((a, b) => a + b, 0)).toBe(SAMPLE_MAP_A.cells.join('').replace(/\./g, '').length);
    if (glb) expect(p.cellToWorld(1, 2).y).toBeCloseTo(0.3, 3);
    p.root.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh) for (const v of im.instanceMatrix.array) if (!Number.isFinite(v)) throw new Error(`NaN in ${im.name}`);
    });
    p.showBuildGrid(true, { hover: { cx: 1, cz: 2, ok: true } });
    p.setCellOccupied(1, 2, true);
    p.setPower(0);
    for (let t = 0; t < 6; t += 0.1) p.update(0.1, t);
    expect(ctx.materials.uniforms.powerLevel.value).toBeLessThan(0.01);
    p.setCellOccupied(1, 2, false);
    let rifts = 0, freed = 0;
    p.root.traverse((o) => { if (o.name === 'rift') { rifts++; (o as THREE.Mesh).geometry.addEventListener('dispose', () => { freed++; }); } });
    expect(rifts).toBeGreaterThan(0);
    p.dispose();
    p.dispose();
    expect(freed).toBeGreaterThanOrEqual(rifts);
  });
});
