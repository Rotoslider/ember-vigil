import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CELL, LEVEL_H, levelAt } from '../../core/types';
import type { MapDef } from '../../core/types';
import { gameplayFraming } from './camera';

const maps = Object.entries(import.meta.glob<{ map: MapDef }>('../../content/missions/authored/*.ts', { eager: true }));

/** HUD panels at the start of a mission as fractions of a 16:9 screen (measured in the app at 1080p and 1440p). */
const PANELS = { waves: [0, 0, 0.188, 0.309], top: [0.275, 0, 0.725, 0.074], controls: [0.796, 0, 1, 0.098], comms: [0, 0.681, 0.225, 1], build: [0.239, 0.887, 0.774, 1] };

describe('opening shot', () => {
  it('has the campaign maps', () => { expect(maps.length).toBeGreaterThanOrEqual(13); });
  for (const [file, { map }] of maps) it(`${file.split('/').pop()}: gates and Hearth are clear of the HUD`, () => {
    const f = gameplayFraming(map, 40, 16 / 9), cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 5000);
    const y = THREE.MathUtils.degToRad(f.yawDeg), p = THREE.MathUtils.degToRad(f.pitchDeg);
    cam.position.set(f.pos.x + Math.sin(y) * Math.cos(p) * f.distance, f.pos.y + Math.sin(p) * f.distance, f.pos.z + Math.cos(y) * Math.cos(p) * f.distance);
    cam.lookAt(f.pos.x, f.pos.y, f.pos.z);
    cam.updateMatrixWorld();
    for (const g of [...map.entrances, ...map.exits, { ...map.hearth, id: 'hearth', dir: { x: 0, z: 0 } }]) for (const up of [0.5, 4]) {
      const v = new THREE.Vector3((g.x + 0.5 + g.dir.x * 0.5) * CELL, levelAt(map, g.x, g.z) * LEVEL_H + up, (g.z + 0.5 + g.dir.z * 0.5) * CELL).project(cam);
      const sx = (v.x + 1) / 2, sy = (1 - v.y) / 2;
      expect(sx > 0.005 && sx < 0.995 && sy > 0.005 && sy < 0.995, `${g.id} on screen`).toBe(true);
      for (const [name, q] of Object.entries(PANELS)) expect(sx > q[0] && sx < q[2] && sy > q[1] && sy < q[3], `${g.id} under ${name}`).toBe(false);
    }
  });
});
