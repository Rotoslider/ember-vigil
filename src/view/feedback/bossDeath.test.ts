import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { SimEvent } from '../../sim';
import type { FrameInfo, ViewContext } from '../types';
import { createFeedbackSystem } from '.';

vi.mock('./interaction', () => ({ Interaction: class { update() {} } })); // pointer visuals need a canvas

/** Any property is a function that returns another one of these: enough for the parts this test does not look at. */
const anything = (over: Record<string, unknown> = {}): never => new Proxy(function stub() {} as object, {
  get: (_t, k) => (k in over ? over[k as string] : k === Symbol.toPrimitive ? () => 0 : anything()), apply: () => anything(),
}) as never;

describe('the death of a boss', () => {
  it.each([['1x', 1], ['4x', 4], ['the slow motion of a victory', 0.3]])('is heard with the rupture of its effect at %s', (_n, rate) => {
    const heard: string[] = [];
    const none = { stop() {}, setPosition() {}, setGain() {} };
    const ctx = {
      root: new THREE.Group(), settings: anything(), assets: anything(), materials: anything(), query: anything({ enemies: { anchor: () => false } }),
      engine: anything({ camera: new THREE.PerspectiveCamera(), cameraRig: { target: new THREE.Vector3(), shake() {} }, scene: new THREE.Scene(), getEnvironment: () => ({ windDir: { x: 1, z: 0 }, windStrength: 0, weather: 'none' }) }),
      vfx: anything(), audio: anything({ sfx: (id: string) => { heard.push(id); }, loop: () => none }), world: anything({ map: { width: 4, height: 4, cells: [], entrances: [], exits: [] }, anchors: { hearth: new THREE.Vector3(), coreSlots: [], entrances: {}, exits: {} } }),
      sim: { options: { map: { biome: 'verdant' } }, state: { enemies: [], towers: [], cores: [], coreCounts: { total: 1, home: 1, lost: 0, carried: 0, loose: 0 }, drones: [], hexes: [], outcome: 'playing', abilities: [], zones: [], wave: { index: 0 }, hearth: { x: 0, y: 0, z: 0 } } },
    } as unknown as ViewContext;
    const sys = createFeedbackSystem(ctx);
    const death = { type: 'enemyDeath', id: 9, kind: 'cantor', x: 0, y: 0, z: 0, damageType: 'energy', elite: false, flying: false } as unknown as SimEvent;
    const f: FrameInfo = { dt: 0.01, gameDt: 0.01 * rate, alpha: 1, time: 0, speed: 1, paused: false };
    sys.onEvents([death], f);
    let game = 0;
    for (let i = 0; i < 2000 && !heard.includes('explosion_large'); i++) { sys.update(f); game += f.gameDt; }
    expect(heard).toContain('death_boss');
    expect(game).toBeGreaterThan(1.1);
    expect(game).toBeLessThan(1.2);
  });
});
