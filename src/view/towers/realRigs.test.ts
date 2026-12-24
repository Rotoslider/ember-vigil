/** Rig contract of the shipped tower models, as the view parses them. */
import { describe, expect, it } from 'vitest';
import { TOWER_KINDS } from '../../core/types';
import { TOWERS } from '../../data';
import { loadRigTree } from '../enemies/realRig.testkit';
import { parseRig } from './rig';

describe('shipped tower models', () => {
  for (const kind of TOWER_KINDS) for (let mark = 0; mark < 3; mark++) {
    const tree = loadRigTree(`${TOWERS[kind].model}_mk${mark + 1}`);
    it.skipIf(!tree)(`${kind} mk${mark + 1}`, () => {
      const M = parseRig(tree!.children[0], kind, mark, false);
      expect(M.fxMain).toBeGreaterThanOrEqual(0);
      expect(M.glows.length).toBeGreaterThan(0);
      if (TOWERS[kind].turnRate > 0) {
        expect(M.yaw).toBeGreaterThanOrEqual(0);
        expect(M.pitch).toBeGreaterThanOrEqual(0);
        expect(M.muzzles.length).toBeGreaterThan(0);
      }
      // each barrel ends at the muzzle with the same firing index, ahead of its own pivot
      if (M.barrels.length > 1) M.barrels.forEach((b, i) => {
        const B = M.bones[b].pos, T = M.bones[M.muzzles[i]].pos;
        expect(Math.hypot(B.x - T.x, B.y - T.y)).toBeLessThan(0.02);
        expect(T.z).toBeGreaterThan(B.z);
      });
      // twin pods alternate sides shot by shot
      if (M.barrels.length === 4) expect(M.muzzles.map((m) => Math.sign(M.bones[m].pos.x))).toEqual([-1, 1, -1, 1]);
      for (const a of M.anims) expect(Math.abs(a.amount)).toBeGreaterThan(0);
      for (const s of M.spins) { expect(s.speed).not.toBe(0); expect(s.axis.length()).toBe(1); }
      const drones = TOWERS[kind].levels[mark].params?.drones ?? 0;
      for (let d = 0; d < drones; d++) expect(M.byName.has(`fx_pad${d}`)).toBe(true);
    });
  }
});
