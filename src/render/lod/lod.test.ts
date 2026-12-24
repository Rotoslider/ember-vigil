import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { simplify } from './simplify';
import { LodSet, lodView } from './index';

function job(geo: THREE.BufferGeometry, group: Float32Array | null = null) {
  return {
    position: geo.getAttribute('position').array as Float32Array, normal: geo.getAttribute('normal').array as Float32Array,
    detail: null, detailSize: 3, detailWeight: 0, group, index: Uint32Array.from(geo.index!.array), errors: [0.01, 0.05, 0.2],
  };
}

describe('lod', () => {
  it('drops triangles as the allowed error grows and only references original vertices', async () => {
    const geo = new THREE.SphereGeometry(1, 64, 48);
    const levels = await simplify(job(geo));
    const full = geo.index!.count;
    expect(levels.map((l) => l.length % 3)).toEqual([0, 0, 0]);
    expect(levels[0].length).toBeLessThan(full);
    expect(levels[1].length).toBeLessThan(levels[0].length);
    expect(levels[2].length).toBeLessThan(levels[1].length);
    const n = geo.getAttribute('position').count;
    for (const l of levels) for (const i of l) expect(i).toBeLessThan(n);
  });

  it('never joins vertices of different bones', async () => {
    const geo = new THREE.SphereGeometry(1, 32, 24);
    const pos = geo.getAttribute('position');
    // two copies of the same sphere on two bones
    const n = pos.count, idx = geo.index!.count;
    const both = new THREE.BufferGeometry();
    for (const a of ['position', 'normal']) {
      const src = geo.getAttribute(a).array as Float32Array, out = new Float32Array(src.length * 2);
      out.set(src); out.set(src, src.length);
      both.setAttribute(a, new THREE.BufferAttribute(out, 3));
    }
    both.setIndex([...Array(idx).keys()].map((i) => geo.index!.getX(i)).concat([...Array(idx).keys()].map((i) => geo.index!.getX(i) + n)));
    const bones = new Float32Array(n * 2).fill(1, n);
    for (const l of await simplify(job(both, bones))) {
      for (let i = 0; i < l.length; i += 3) expect(new Set([bones[l[i]], bones[l[i + 1]], bones[l[i + 2]]]).size).toBe(1);
    }
  });

  it('picks the coarsest level that stays under a pixel, and the full mesh until levels exist', async () => {
    const base = new THREE.BufferAttribute(new Uint16Array(300), 1);
    const work = Promise.resolve([new Uint32Array(150), new Uint32Array(60), new Uint32Array(0)]);
    const set = new LodSet(base, work, [0.01, 0.05, 0.2], 100, false);
    lodView.metresPerPixel = 0.001;
    expect(set.pick(1000)).toBe(base);
    await set.ready;
    expect(set.levels.length).toBe(3); // the empty level is dropped unless the mesh may vanish
    expect(set.pick(5)).toBe(base);
    expect(set.pick(20).count).toBe(150);
    expect(set.pick(80).count).toBe(60);
    expect(set.forError(0.02).count).toBe(150);
  });
});
