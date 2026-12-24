/** The effect system on a stand-in engine: what it does while the game is paused, the wind, decals that must stay. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { EngineApi } from '../core/engine';
import { PERMANENT_DECALS } from './ground';
import { FLOATS } from './particles';
import { VfxSystem } from './Vfx';

vi.mock('./atlas', async (original) => ({
  ...(await original<typeof import('./atlas')>()),
  createVfxTextures: () => ({ atlas: new THREE.Texture(), noise: new THREE.Texture(), curl: new THREE.Texture(), dispose() {} }),
}));
vi.mock('./text', () => ({ FloatingText: class { mesh = new THREE.Mesh(); spawn() {} flush() {} clear() {} dispose() {} } }));

const made: VfxSystem[] = [];
afterEach(() => { for (const v of made.splice(0)) v.dispose(); });

function boot() {
  const env = { windDir: { x: 0, z: 1 }, windStrength: 0.5 };
  const engine = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), sun: new THREE.DirectionalLight(), elapsed: 0,
    renderer: { getDrawingBufferSize: (v: THREE.Vector2) => v.set(1600, 900) }, depthParams: new THREE.Vector4(), getDepthTexture: () => null,
    cameraRig: { target: new THREE.Vector3(), shake() {} }, postfx: { pulse() {}, flash() {} }, getEnvironment: () => env,
  };
  const vfx = new VfxSystem(engine as unknown as EngineApi, { particleCapacity: 4096 });
  made.push(vfx);
  /** n frames at 60 fps of a game running at `speed` (0 = paused). */
  const run = (n: number, speed = 1): void => { for (let i = 0; i < n; i++) { engine.elapsed += 1 / 60; vfx.update(speed / 60); } };
  const inside = vfx as unknown as {
    back: { data: Float32Array }; front: { data: Float32Array }; decals: { data: Float32Array; geometry: THREE.InstancedBufferGeometry };
    lights: { state: Uint8Array }; beams: { state: Uint8Array }; boltSys: { segs: { data: Float32Array } }; shared: { uRealTime: { value: number }; uWind: { value: THREE.Vector3 } };
  };
  /** Particles somebody can see: alive in game time and not faded out by a release during a pause. */
  const visible = (): number => {
    let n = 0;
    for (const { data: d } of [inside.back, inside.front]) for (let o = 0; o < d.length; o += FLOATS) {
      const age = vfx.time - d[o + 3];
      if (d[o + 7] > 0 && age >= 0 && age < d[o + 7] && !(d[o + 19] > 0 && inside.shared.uRealTime.value - d[o + 19] >= 0.35)) n++;
    }
    return n;
  };
  const bolts = (): number => { const d = inside.boltSys.segs.data; let n = 0; for (let o = 0; o < d.length; o += 28) if (d[o + 23] > vfx.time) n++; return n; };
  const lit = (): number => inside.lights.state.filter((s) => s !== 0).length;
  return { vfx, env, run, visible, bolts, lit, inside };
}

describe('effects during a pause', () => {
  it('a loop that is stopped while the game stands still leaves the battlefield; the others stay as they are', () => {
    const { vfx, run, visible, bolts, lit } = boot();
    const stays = vfx.loop('stasis_field', { x: 0, y: 0, z: 0 });
    run(120);
    const before = visible();
    const field = vfx.loop('stasis_field', { x: 20, y: 0, z: 0 }), arc = vfx.loop('arc_charge', { x: 30, y: 3, z: 0 });
    run(60);
    run(30, 0);
    const during = visible();
    expect(during).toBeGreaterThan(before);
    expect(bolts()).toBeGreaterThan(0);
    expect(lit()).toBe(3);
    field.stop();
    arc.stop();
    run(30, 0);
    expect(vfx.stats().instances).toBe(1);
    expect(stays.alive).toBe(true);
    expect(lit()).toBe(1);
    expect(bolts()).toBe(0);
    expect(visible()).toBeGreaterThan(0);
    expect(visible()).toBeLessThan(during);
    stays.stop();
    run(30, 0);
    expect(visible()).toBe(0);
    run(5);
    expect(visible()).toBe(0);
  });
  it('a beam that is let go fades, a flash of the battle stays frozen', () => {
    const { vfx, run, lit, inside } = boot();
    const beam = vfx.beam('lance', { x: 0, y: 1, z: 0 }, { x: 5, y: 1, z: 0 });
    run(30);
    vfx.lightning({ x: 0, y: 5, z: 0 }, { x: 4, y: 0, z: 0 });
    run(1);
    const lights = lit();
    beam.stop();
    run(30, 0);
    expect(inside.beams.state.every((s) => s === 0)).toBe(true);
    expect(lit()).toBe(lights - 1);
    expect(lights).toBeGreaterThan(1);
  });
});

describe('wind', () => {
  it('is the direction times the strength of the environment, and changes without a jump', () => {
    const { vfx, env, run, inside } = boot();
    const wind = inside.shared.uWind.value;
    vfx.setWeather('snow', 1);
    run(60);
    expect(wind.toArray()).toEqual([0, 0, 2]);
    env.windStrength = 0;
    let last = wind.z, step = 0;
    for (let i = 0; i < 600; i++) { run(1); step = Math.max(step, last - wind.z); last = wind.z; }
    expect(step).toBeLessThan(0.05);
    expect(wind.z).toBeLessThan(0.01);
  });
});

describe('decals', () => {
  it('that never fade survive any number of scorch marks, and are gone after clear()', () => {
    const { vfx, run, inside } = boot();
    const at = { x: 1, y: 0, z: 1 };
    const sizes = (kind: number): number[] => {
      const d = inside.decals.data, out: number[] = [];
      for (let i = 0; i < inside.decals.geometry.instanceCount; i++) if (d[i * 12 + 4] > 0 && d[i * 12 + 7] === kind) out.push(d[i * 12 + 4]);
      return out;
    };
    for (let k = 1; k <= 4; k++) vfx.decal('creep', at, k, { life: 0 });
    for (let i = 0; i < 2000; i++) vfx.decal('scorch', at, 2, { life: 90 });
    run(1);
    expect(sizes(2)).toEqual([1, 2, 3, 4]);
    expect(sizes(0)).toHaveLength(768 - PERMANENT_DECALS);
    vfx.clear();
    vfx.decal('scorch', at, 2, { life: 90 });
    run(1);
    expect(sizes(2)).toEqual([]);
    expect(sizes(0)).toEqual([2]);
  });
});
