import { describe, expect, it } from 'vitest';
import { ENEMY_KINDS, type EnemyKind } from '../../core/types';
import { ENEMIES } from '../../data';
import type { EnemyState } from '../../sim';
import { animate, type PoseEnv } from './pose';
import { buildProxy } from './proxy';
import { parseRig } from './rig';
import { LEG, Unit } from './unit';

const env: PoseEnv = { heightAt: () => 0, hearthX: 100, hearthZ: 0, footfall: () => undefined };
function enemy(kind: EnemyKind): EnemyState {
  const d = ENEMIES[kind];
  return {
    id: 1, kind, x: 0, y: d.flying ? 6 : 0, z: 0, heading: 0.4, hp: 1, maxHp: 1, shield: 0, maxShield: 0, speedFactor: 1, slow: 0, burn: 0, shock: 0,
    marked: 0, carrying: 0, cloaked: false, revealed: false, burrowed: false, elite: false, mode: 'advance', visible: true, radius: d.radius,
    hasted: false, enraged: false, escort: 0,
  } as unknown as EnemyState;
}
function walk(u: Unit, speed: number, turn: number, dt: number): void {
  u.yaw += turn * dt;
  u.vx = Math.sin(u.yaw) * speed; u.vz = Math.cos(u.yaw) * speed; u.speed = speed;
  u.x += u.vx * dt; u.z += u.vz * dt;
  animate(u, dt, env);
}

describe('enemy rigs and animation', () => {
  for (const kind of ENEMY_KINDS) {
    it(`${kind}: poses stay finite and anchored`, () => {
      const rig = parseRig(kind, buildProxy(kind), true);
      expect(rig.hitCenter).toBeGreaterThanOrEqual(0);
      expect(rig.coreAnchors.length).toBeGreaterThanOrEqual(1);
      const u = new Unit(enemy(kind), rig, false);
      for (let i = 0; i < 240; i++) walk(u, ENEMIES[kind].speed, i > 120 ? 0.8 : 0, 1 / 60);
      for (const v of u.world) expect(Number.isFinite(v)).toBe(true);
      const o = rig.hitCenter * 16;
      expect(Math.hypot(u.world[o + 12] - u.x, u.world[o + 14] - u.z)).toBeLessThan(rig.length);
    });
  }

  for (const kind of ENEMY_KINDS.filter((k) => ENEMIES[k].locomotion === 'walk')) {
    it(`${kind}: planted feet do not slide and the legs reach them`, () => {
      const rig = parseRig(kind, buildProxy(kind), true);
      const u = new Unit(enemy(kind), rig, false);
      for (let i = 0; i < 120; i++) walk(u, ENEMIES[kind].speed, 0, 1 / 60);
      const n = rig.legs.length, last = new Float64Array(n * 2), was = new Uint8Array(n);
      let slip = 0, miss = 0, steps = 0, stance = 0;
      for (let i = 0; i < 400; i++) {
        walk(u, ENEMIES[kind].speed, 0, 1 / 60);
        for (let k = 0; k < n; k++) {
          const o = k * LEG, planted = u.legs[o + 6] === 0, t = rig.legs[k].tip * 16;
          const x = u.world[t + 12], z = u.world[t + 14];
          if (planted && was[k]) { slip = Math.max(slip, Math.hypot(x - last[k * 2], z - last[k * 2 + 1])); stance++; }
          if (!planted && was[k]) steps++;
          if (planted) miss = Math.max(miss, Math.hypot(x - u.legs[o], u.world[t + 13] - u.legs[o + 1], z - u.legs[o + 2]));
          last[k * 2] = x; last[k * 2 + 1] = z; was[k] = planted ? 1 : 0;
        }
      }
      const cadence = steps / n / (400 / 60);
      console.log(kind, 'slip', slip.toFixed(3), 'miss', miss.toFixed(3), 'cadence/s', cadence.toFixed(2), 'travel', rig.travel.toFixed(2), 'leg', rig.legLen.toFixed(2));
      expect(stance).toBeGreaterThan(0);
      expect(cadence).toBeGreaterThan(0.2);
      expect(slip).toBeLessThan(0.05 * rig.legLen);
      expect(miss).toBeLessThan(0.06 * rig.legLen);
    });
  }
});
