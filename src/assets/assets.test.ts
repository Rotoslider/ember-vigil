import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MaterialLibraryApi } from '../core/engine';
import { ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import { createInstancedFx, attachObjectFx, packTint, TINT } from '../materials/instancing';
import { AssetStore, cloneModel } from './AssetStore';
import { expectedModels, scanModels } from './manifest';

const apply = vi.fn();
const materials = { apply } as unknown as MaterialLibraryApi;
const html = (): Response => new Response('<!doctype html><p>fallback page</p>', { headers: { 'content-type': 'text/html' } });
afterEach(() => { vi.unstubAllGlobals(); apply.mockClear(); });

/** Smallest useful GLB: root → yaw (extras) → muzzle1 empty, plus a triangle mesh with vec3 colours. */
function tinyGlb(): ArrayBuffer {
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const col = new Float32Array([1, 0.5, 0, 1, 0.5, 0, 1, 0.5, 0]);
  const bin = new Uint8Array(72);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(col.buffer), 36);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'tower_x_mk1', children: [1, 3], extras: { tier: 1 } },
      { name: 'spin_radar', children: [2], extras: { axis: 'Z', speed: 2.4 } },
      { name: 'muzzle1', translation: [0, 0, 1] },
      { name: 'base', mesh: 0 },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, material: 0 }] }],
    materials: [{ name: 'hull_primary.001' }],
    buffers: [{ byteLength: 72 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 36 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
    ],
  };
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const total = 12 + 8 + text.length + 8 + 72;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  [0x46546c67, 2, total, text.length, 0x4e4f534a].forEach((v, i) => dv.setUint32(i * 4, v, true));
  new Uint8Array(out).set(new TextEncoder().encode(text), 20);
  dv.setUint32(20 + text.length, 72, true);
  dv.setUint32(24 + text.length, 0x004e4942, true);
  new Uint8Array(out).set(bin, 28 + text.length);
  return out;
}

describe('asset store', () => {
  it('loads once, keeps rig extras and empties, shares geometry between clones', async () => {
    const f = vi.fn(async () => new Response(tinyGlb()));
    vi.stubGlobal('fetch', f);
    const store = new AssetStore(materials);
    const [a, b] = await Promise.all([store.load('tower_x_mk1'), store.load('tower_x_mk1')]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(a).not.toBe(b);
    expect(store.has('tower_x_mk1')).toBe(true);
    expect(a.userData).toMatchObject({ tier: 1, evSpace: 'object' });
    expect(a.getObjectByName('spin_radar')?.userData).toMatchObject({ axis: 'Z', speed: 2.4 });
    expect(a.getObjectByName('muzzle1')?.position.z).toBe(1);
    const ma = a.getObjectByName('base') as THREE.Mesh;
    const mb = b.getObjectByName('base') as THREE.Mesh;
    expect(ma.geometry).toBe(mb.geometry);
    expect(ma.geometry.getAttribute('color').itemSize).toBe(4);
    expect(ma.geometry.getAttribute('color').getY(0)).toBeCloseTo(0.5);
  });

  it('falls back to a rigged placeholder for missing and corrupt files, never rejecting', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (u.includes('bad') ? new Response(new Uint8Array(64)) : html())));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = new AssetStore(materials);
    const o = await store.load('tower_nope_mk1');
    expect(o.userData.placeholder).toBe(true);
    for (const n of ['yaw', 'pitch', 'muzzle1', 'fx_main']) expect(o.getObjectByName(n)).toBeTruthy();
    expect((await store.load('enemy_bad')).getObjectByName('hit_center')).toBeTruthy();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(store.has('tower_nope_mk1')).toBe(false);
    warn.mockRestore();
  });

  it('preloads many models with monotonic progress', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html()));
    const seen: number[] = [];
    const names = Array.from({ length: 30 }, (_, i) => `kit_${i}`);
    await new AssetStore(materials).preload([...names, 'kit_0'], (d, t) => { expect(t).toBe(30); seen.push(d); });
    expect(seen).toEqual(names.map((_, i) => i + 1));
  });

  it('manifest covers every tower tier and enemy, and splits present / missing', async () => {
    const all = expectedModels();
    expect(new Set(all).size).toBe(all.length);
    for (const k of TOWER_KINDS) expect(all).toContain(`tower_${k}_mk3`);
    for (const k of ENEMY_KINDS) expect(all).toContain(`enemy_${k}`);
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (u.includes('hearth') ? new Response(null) : html())));
    expect(await scanModels(['hearth', 'kit_ramp'])).toEqual({ present: ['hearth'], missing: ['kit_ramp'] });
  });

  const real = 'public/models/tower_sentry_mk3.glb';
  it.runIf(existsSync(real))('parses the real sentry exemplar', async () => {
    const buf = readFileSync(real);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(buf))));
    const o = await new AssetStore(materials).load('tower_sentry_mk3');
    for (const n of ['base', 'yaw', 'pitch', 'muzzle1', 'fx_main']) expect(o.getObjectByName(n), n).toBeTruthy();
    expect(o.getObjectByName('spin_radar')?.userData.speed).toBe(2.4);
  });
});

describe('fx helpers', () => {
  it('packs tints and never spills into the next palette slot', () => {
    expect(Math.floor(packTint('marked', 1))).toBe(TINT.marked);
    expect(packTint('elite', -1)).toBe(0);
  });
  it('gives each object its own values over shared vertex buffers', () => {
    const geo = new THREE.BoxGeometry();
    const mat = new THREE.MeshStandardMaterial();
    const a = new THREE.Mesh(geo, mat);
    const b = new THREE.Mesh(geo, mat);
    const fa = attachObjectFx(a);
    const fb = attachObjectFx(b);
    fa.glow = 2;
    expect(fb.glow).toBe(1);
    expect(a.geometry.getAttribute('position')).toBe(b.geometry.getAttribute('position'));
    expect(geo.getAttribute('aEvGlow')).toBeUndefined();
  });
  it('sizes instanced attributes to capacity', () => {
    const fx = createInstancedFx(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 5));
    fx.set(4, { dissolve: 0.5, glow: 0 });
    expect(fx.fx[17]).toBe(0.5);
    fx.reset(4);
    expect([fx.fx[17], fx.glow[4]]).toEqual([0, 1]);
  });
  it('cloneModel keeps custom shadow materials', () => {
    const m = new THREE.Mesh(new THREE.BoxGeometry());
    m.customDepthMaterial = new THREE.MeshDepthMaterial();
    expect(cloneModel(new THREE.Group().add(m)).children[0].customDepthMaterial).toBe(m.customDepthMaterial);
  });
});
