/** The tower system on stand-in models: what a paused battle shows of the sites the player places and the towers he sells. */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { FrameInfo, ViewContext } from '../types';
import { createTowerSystem } from '.';

vi.mock('../../render', async (original) => ({ ...(await original<typeof import('../../render')>()), compileForScene: async () => undefined }));

async function boot() {
  const towers: unknown[] = [];
  const bursts: string[] = [];
  const mat = new THREE.MeshStandardMaterial();
  const ctx = {
    root: new THREE.Group(), engine: { elapsed: 0, cameraRig: { shake() {} } },
    assets: { load: async () => new THREE.Group(), has: () => false },
    materials: { apply() {}, get: () => mat, variant: () => mat, uniforms: { powerLevel: { value: 1 } } },
    world: { setCellOccupied() {}, cellToWorld: (cx: number, cz: number) => ({ x: cx * 4 + 2, y: 0, z: cz * 4 + 2 }), impulse() {} },
    vfx: { burst: (id: string) => { bursts.push(id); }, loop: () => ({ stop() {} }), beam: () => ({ stop() {} }) }, audio: { sfx() {}, loop: () => ({ stop() {} }) },
    sim: { state: { towers, enemies: [] } }, query: { enemies: { anchor: () => false } },
  } as unknown as ViewContext;
  const sys = createTowerSystem(ctx);
  await sys.init();
  const frame = (paused: boolean, n = 1): void => {
    const f: FrameInfo = { dt: 1 / 60, gameDt: paused ? 0 : 1 / 60, alpha: 1, time: 0, speed: 1, paused };
    for (let i = 0; i < n; i++) { sys.onEvents([], f); sys.update(f); }
  };
  /** Scan height of the only hologram drawn: nothing above it is visible. */
  const scan = (): number => {
    let y = -1;
    ctx.root.traverse((o) => {
      const m = o as THREE.InstancedMesh, a = m.geometry?.getAttribute('aHolo');
      if (a && m.visible && m.count === 1) y = a.getX(0);
    });
    return y;
  };
  return { sys, towers, bursts, frame, scan };
}
const site = { id: 1, kind: 'sentry', level: 0, state: 'building', progress: 0, cx: 1, cz: 1, x: 6, y: 0, z: 6, yaw: 0, pitch: 0, targetId: 0, firing: false, charge: 0, cooldown: 0, range: 10, overclocked: false, fogged: false };

describe('towers in a paused battle', () => {
  it('a site placed during the pause stands there as a whole hologram, and is built from the ground up afterwards', async () => {
    const { towers, frame, scan } = await boot();
    towers.push(site);
    frame(true, 60);
    expect(scan()).toBeGreaterThan(1.5);
    frame(false, 60);
    expect(scan()).toBeLessThan(0.1);
  });
  it('a sale or a new site during the pause leaves no frozen sparks', async () => {
    const { sys, bursts } = await boot();
    const f: FrameInfo = { dt: 1 / 60, gameDt: 0, alpha: 1, time: 0, speed: 1, paused: true };
    const sold = { type: 'towerSold', id: 1, kind: 'sentry', cx: 1, cz: 1, x: 6, z: 6, refund: 70 } as unknown as Parameters<typeof sys.onEvents>[0][number];
    sys.onEvents([sold], f);
    expect(bursts).toEqual([]);
    sys.onEvents([sold], { ...f, paused: false });
    expect(bursts).toEqual(['sell_poof']);
  });
});
