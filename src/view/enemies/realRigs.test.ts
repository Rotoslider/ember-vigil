/** Gait audit of the shipped enemy models (skipped for kinds whose GLB is missing). Run with --silent=false to see the numbers. */
import { describe, expect, it } from 'vitest';
import { ENEMY_KINDS, type EnemyKind } from '../../core/types';
import { ENEMIES } from '../../data';
import type { EnemyState } from '../../sim';
import { animate, type PoseEnv } from './pose';
import { loadRigTree } from './realRig.testkit';
import { beginDeath, updateCorpse } from './life';
import { parseRig } from './rig';
import { LEG, Unit } from './unit';

const env: PoseEnv = { heightAt: () => 0, hearthX: 100, hearthZ: 0, footfall: () => undefined };
const enemy = (kind: EnemyKind): EnemyState => ({
  id: 1, kind, x: 0, y: ENEMIES[kind].flying ? 6 : 0, z: 0, heading: 0.4, hp: 1, maxHp: 1, shield: 0, slow: 0, shock: 0, burn: 0, carrying: 0,
  radius: ENEMIES[kind].radius, mode: 'advance', visible: true,
} as unknown as EnemyState);
function walk(u: Unit, speed: number): void {
  const dt = 1 / 60;
  u.vx = Math.sin(u.yaw) * speed; u.vz = Math.cos(u.yaw) * speed; u.speed = speed;
  u.x += u.vx * dt; u.z += u.vz * dt;
  animate(u, dt, env);
}
const p = (u: Unit, node: number, k: number): number => u.world[node * 16 + 12 + k];

describe('shipped enemy models', () => {
  for (const kind of ENEMY_KINDS) {
    const tree = loadRigTree(ENEMIES[kind].model);
    it.skipIf(!tree)(`${kind}: rig contract and gait`, () => {
      const rig = parseRig(kind, tree!, false);
      expect(rig.nodes[rig.body].name).toMatch(/^body/);
      expect(rig.hitCenter).toBeGreaterThanOrEqual(0);
      expect(rig.coreAnchors.length).toBeGreaterThanOrEqual(1);
      const u = new Unit(enemy(kind), rig, false);
      const speed = ENEMIES[kind].speed;
      for (let i = 0; i < 180; i++) walk(u, speed);
      for (const v of u.world) expect(Number.isFinite(v)).toBe(true);
      if (ENEMIES[kind].locomotion !== 'walk') return;
      expect(rig.legs.length).toBeGreaterThan(1);
      const n = rig.legs.length;
      const last = new Float64Array(n * 2), was = new Uint8Array(n);
      let slip = 0, miss = 0, ext = 0, extSum = 0, low = 9, gap = 9, across = 9, steps = 0, lift = 0, kneeLow = 9;
      const N = 480;
      for (let i = 0; i < N; i++) {
        walk(u, speed);
        const s = Math.sin(u.yaw), c = Math.cos(u.yaw);
        for (let k = 0; k < n; k++) {
          const L = rig.legs[k], o = k * LEG, planted = u.legs[o + 6] === 0;
          const x = p(u, L.tip, 0), y = p(u, L.tip, 1), z = p(u, L.tip, 2);
          const e = Math.hypot(x - p(u, L.a, 0), y - p(u, L.a, 1), z - p(u, L.a, 2)) / (L.l1 + L.l2);
          ext = Math.max(ext, e); extSum += e;
          low = Math.min(low, y); lift = Math.max(lift, y); kneeLow = Math.min(kneeLow, p(u, L.b, 1));
          if (planted && was[k]) slip = Math.max(slip, Math.hypot(x - last[k * 2], z - last[k * 2 + 1]));
          if (!planted && was[k]) steps++;
          if (planted) miss = Math.max(miss, Math.hypot(x - u.legs[o], y - u.legs[o + 1], z - u.legs[o + 2]));
          across = Math.min(across, ((x - u.x) * c - (z - u.z) * s) * L.side); // foot on its own side of the body
          for (let q = 0; q < n; q++) { // room between neighbours of one side
            const M = rig.legs[q];
            if (M.side !== L.side || M.pair !== L.pair + 1) continue;
            const f = (x - p(u, M.tip, 0)) * s + (z - p(u, M.tip, 2)) * c, w = Math.abs((x - p(u, M.tip, 0)) * c - (z - p(u, M.tip, 2)) * s);
            gap = Math.min(gap, f + w);
          }
          last[k * 2] = x; last[k * 2 + 1] = z; was[k] = planted ? 1 : 0;
        }
      }
      const f = (v: number): string => v.toFixed(2);
      console.log(`${kind.padEnd(8)} slip ${slip.toFixed(3)} miss ${miss.toFixed(3)} ext max ${f(ext)} mean ${f(extSum / N / n)} low ${f(low)} lift ${f(lift)} gap ${f(gap)} across ${f(across)} knee ${f(kneeLow)} cadence ${f(steps / n / (N / 60))} travel ${f(Math.min(rig.travel * u.tune.stride, rig.footGap * 1.15))} leg ${f(rig.legLen)} hip ${f(rig.legs[0].hipH)} len ${f(rig.length)} h ${f(rig.height)}`);
      expect(slip).toBeLessThan(0.05 * rig.legLen);
      expect(miss).toBeLessThan(0.06 * rig.legLen);
      expect(low).toBeGreaterThan(-0.05 * rig.legLen);
      expect(across).toBeGreaterThan(0);
      expect(gap).toBeGreaterThan(0.05 * rig.legLen);
    });
  }

  for (const kind of ENEMY_KINDS) {
    const tree = loadRigTree(ENEMIES[kind].model);
    it.skipIf(!tree)(`${kind}: the corpse comes to rest on the ground and stays in sight`, () => {
      const rig = parseRig(kind, tree!, false);
      const u = new Unit(enemy(kind), rig, false);
      for (let i = 0; i < 60; i++) walk(u, ENEMIES[kind].speed);
      beginDeath(u, 'thermal', 0);
      let landed = 0, t = 0, lowest = 9;
      while (!updateCorpse(u, 1 / 60, 1 / 60, 0) && t < 10) {
        animate(u, 1 / 60, env);
        t += 1 / 60;
        if (u.landed && !landed) landed = t;
        lowest = Math.min(lowest, p(u, rig.body, 1));
      }
      console.log(`${kind.padEnd(8)} lands ${landed.toFixed(2)} s, body centre rests at ${p(u, rig.body, 1).toFixed(2)} m, gone after ${t.toFixed(2)} s`);
      expect(landed).toBeGreaterThan(0);
      expect(landed).toBeLessThan(u.deathDur * 0.75);
      expect(lowest).toBeGreaterThan(0);
    });
  }
});
